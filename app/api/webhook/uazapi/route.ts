/**
 * Webhook da uazapi (evento `messages`).
 *
 * Regra: mensagem de grupo monitorado vinda de numero que NAO esta na lista de
 * permitidos => apaga a mensagem para todos, remove o participante e registra tudo.
 *
 * Mas so entra nessa regra o evento que passa por `recusarModeracao`: mensagem de
 * texto comum, decifrada, com telefone real (`sender_pn`) no payload. O criterio e
 * positivo e restritivo porque o erro caro aqui e o falso positivo - ja se removeu
 * gente por reagir com emoji e por evento `[Undecryptable]` de protocolo.
 *
 * A rota SEMPRE responde 200 (exceto segredo invalido). Se respondesse erro, a uazapi
 * reenviaria o evento e a moderacao seria tentada de novo em loop.
 */

import { NextResponse } from "next/server";

import { dispararAlertas } from "@/lib/alertas";
import { env } from "@/lib/env";
import { jidsMonitorados } from "@/lib/grupos-repo";
import { variantesNumero } from "@/lib/phone";
import { comRetry } from "@/lib/retry";
import { supabase, type AcaoModeracao } from "@/lib/supabase";
import { deleteMessage, removeParticipant } from "@/lib/uazapi";
import {
  parseWebhookBody,
  recusarModeracao,
  type ParsedWebhookMessage,
} from "@/lib/webhook-parse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * 10s e uma escolha deliberada para ESTA rota, nao um teto do plano Hobby - o
 * Hobby com Fluid Compute (ligado por padrao hoje) permite ate 300s, confirmado
 * via API da Vercel (`GET /v9/projects/{id}`: `defaultResourceConfig.functionDefaultTimeout:
 * 300`, tambem o maximo do plano). O numero baixo aqui e proposital: o webhook
 * precisa responder rapido para a uazapi nao reenviar o evento, e o timeout de 8s
 * nas chamadas a uazapi (lib/uazapi.ts) ja foi dimensionado para caber dentro disto.
 */
export const maxDuration = 10;

type LogEntry = {
  group_jid: string;
  numero: string;
  mensagem_texto: string | null;
  acao: AcaoModeracao;
  detalhe: string | null;
  /**
   * Marcar como ja alertado tira a linha da fila de alertas (`processarAlertas` so
   * olha `alertado = false`). Usado nas recusas: elas viram `erro` para aparecer no
   * painel, mas nao podem disparar "⚠️ Bypass Meta detectado / Numero removido",
   * porque justamente ninguem foi removido.
   */
  alertado?: boolean;
};

/**
 * Grava no log e, se houver algo que valha alerta, dispara o aviso por WhatsApp.
 *
 * O alerta sai daqui e nao de cada ponto de chamada para nao passar batido quando
 * alguem adicionar um caminho novo de moderacao. `dispararAlertas` e best-effort:
 * nao lanca e nao impede a resposta 200.
 *
 * Custo: uma ida ao banco (+ um POST /send/text quando de fato alerta) dentro da
 * requisicao do webhook. So acontece quando houve moderacao de verdade - evento
 * ignorado nem chega aqui.
 */
async function gravarLog(entries: LogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const { error } = await supabase().from("wa_moderacao_log").insert(entries);
  if (error) {
    // Ultimo recurso: o log da plataforma (Vercel). Nao derruba a resposta 200.
    console.error("[wa-guard] falha ao gravar wa_moderacao_log:", error.message);
    return;
  }

  if (entries.some((entry) => entry.acao !== "debug_payload")) {
    await dispararAlertas();
  }
}

/** 200 com no-op: o evento nao interessa (nao e grupo monitorado, remetente ok, etc). */
function ignorar(motivo: string) {
  return NextResponse.json({ ok: true, ignorado: motivo });
}

/**
 * A uazapi nao assina o payload. Se WEBHOOK_SECRET estiver definido, exigimos o
 * segredo em ?secret= ou no header x-webhook-secret. Sem segredo configurado, a
 * rota fica aberta (aceitavel apenas se a URL for tratada como segredo).
 */
function segredoValido(request: Request): boolean {
  const esperado = env.webhookSecret;
  if (!esperado) return true;

  const url = new URL(request.url);
  const recebido =
    url.searchParams.get("secret") ?? request.headers.get("x-webhook-secret") ?? "";
  return recebido === esperado;
}

export async function POST(request: Request) {
  if (!segredoValido(request)) {
    return NextResponse.json({ ok: false, error: "segredo invalido" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return ignorar("body nao e JSON valido");
  }

  const msg = parseWebhookBody(body);

  /*
   * Reagir com emoji nao e postar: quem reage a uma oferta esta engajando, e ja houve
   * remocao indevida por causa disso. O corte vem antes de tudo - inclusive do log de
   * debug - para que uma reacao nao gere nenhuma linha em wa_moderacao_log nem
   * qualquer chamada a uazapi. De quebra, o `id` de uma reacao nao e um id de mensagem
   * apagavel: as tentativas antigas falhavam em /message/delete e /group/updateParticipants.
   */
  if (msg.isReaction) return ignorar("reacao com emoji, nao e postagem");

  if (env.webhookDebugLog) {
    await gravarLog([
      {
        group_jid: msg.groupJid ?? "(sem chatid)",
        numero: msg.senderNumber ?? "(sem sender)",
        mensagem_texto: msg.text,
        acao: "debug_payload",
        detalhe: JSON.stringify({ parsed: msg, raw: body }).slice(0, 8000),
      },
    ]);
  }

  try {
    return await moderar(msg);
  } catch (error) {
    // Qualquer falha inesperada vira log de erro; a resposta continua 200.
    const detalhe = error instanceof Error ? error.message : String(error);
    await gravarLog([
      {
        group_jid: msg.groupJid ?? "(desconhecido)",
        numero: msg.senderNumber ?? "(desconhecido)",
        mensagem_texto: msg.text,
        acao: "erro",
        detalhe: `erro inesperado no webhook: ${detalhe}`,
      },
    ]);
    return NextResponse.json({ ok: true, erro: detalhe });
  }
}

async function moderar(msg: ParsedWebhookMessage) {
  // 1. Filtros baratos, antes de tocar no banco.
  if (msg.event && !msg.event.toLowerCase().startsWith("message")) {
    return ignorar(`evento ${msg.event}`);
  }
  // Reacao ja foi cortada no POST, antes do log de debug.
  if (!msg.isGroup || !msg.groupJid) return ignorar("nao e mensagem de grupo");
  if (msg.fromMe) return ignorar("mensagem do proprio numero admin");
  if (msg.wasSentByApi) return ignorar("mensagem enviada pela propria API");
  if (!msg.senderNumber) return ignorar("remetente nao identificado no payload");

  /*
   * O evento tem o perfil que autoriza moderar? (ver `recusarModeracao`: so mensagem
   * de texto comum, decifrada, com `sender_pn` presente).
   *
   * A recusa e calculada aqui, antes de qualquer ida ao banco, mas a que merece log
   * so e gravada depois de confirmar que o grupo e monitorado - senao o ruido de
   * protocolo de TODO grupo do numero admin viraria linha de log.
   */
  const recusa = recusarModeracao(msg);
  if (recusa && !recusa.registrar) return ignorar(recusa.motivo);

  // 2. O grupo esta sendo monitorado? `jidsMonitorados` cacheia a lista por 60s e
  //    ja tenta de novo sozinha em falha passageira - ver lib/grupos-repo.ts.
  const grupos = await jidsMonitorados();
  if (!grupos.ok) throw new Error(`consulta de grupos falhou: ${grupos.erro}`);
  if (!grupos.jids.has(msg.groupJid)) return ignorar("grupo nao monitorado");

  // 3. Recusa que vale registro: o grupo e monitorado, mas o evento nao tem o perfil
  //    que autoriza moderar. Vira `erro` para ficar visivel em /log - e assim, se um
  //    tipo legitimo estiver sendo barrado, o proprio log diz qual `messageType` foi.
  if (recusa) {
    await gravarLog([
      {
        group_jid: msg.groupJid,
        numero: msg.senderNumber,
        mensagem_texto: msg.text,
        acao: "erro",
        detalhe: recusa.detalhe,
        alertado: true,
      },
    ]);
    return ignorar(recusa.motivo);
  }

  // 4. O remetente esta autorizado? Sem cache aqui de proposito - autorizacao e mais
  //    sensivel a atraso que a lista de grupos (remover alguem tem de valer na hora),
  //    mas ainda vale tentar de novo numa falha passageira de rede.
  //
  //    `senderNumber` capturado antes do closure: `msg.senderNumber` narrowed para
  //    `string` pela guarda la em cima nao sobrevive dentro da funcao passada a
  //    `comRetry` (o TypeScript nao propaga narrowing de propriedade para closures).
  const senderNumber = msg.senderNumber;
  const { data: permitido, error: permitidoError } = await comRetry(() =>
    supabase()
      .from("wa_numeros_permitidos")
      .select("numero")
      .in("numero", variantesNumero(senderNumber))
      .maybeSingle(),
  );

  if (permitidoError) {
    throw new Error(`consulta de numeros permitidos falhou: ${permitidoError.message}`);
  }
  if (permitido) return ignorar("remetente autorizado");

  // 5. Nao autorizado: apagar a mensagem e remover do grupo.
  const logs: LogEntry[] = [];
  const base = {
    group_jid: msg.groupJid,
    numero: msg.senderNumber,
    mensagem_texto: msg.text,
  };

  if (env.moderacaoDryRun) {
    logs.push({
      ...base,
      acao: "dry_run",
      detalhe:
        "MODERACAO_DRY_RUN=true: nada foi enviado a uazapi. " +
        `Teria apagado a mensagem ${msg.internalId ?? "(sem id)"} e removido ${msg.senderNumber}.`,
    });
    await gravarLog(logs);
    return NextResponse.json({ ok: true, dryRun: true });
  }

  // 5a. Apagar a mensagem para todos.
  if (msg.internalId) {
    const resultado = await deleteMessage(msg.internalId);
    logs.push({
      ...base,
      acao: resultado.ok ? "mensagem_apagada" : "erro",
      detalhe: resultado.ok
        ? `id ${msg.internalId} apagado para todos`
        : `falha ao apagar a mensagem ${msg.internalId}: ${resultado.detalhe}`,
    });
  } else {
    logs.push({
      ...base,
      acao: "erro",
      detalhe: "payload sem id interno da mensagem; nao foi possivel apagar",
    });
  }

  // 5b. Remover o participante (independente do resultado do delete).
  const remocao = await removeParticipant(msg.groupJid, msg.senderNumber);
  logs.push({
    ...base,
    acao: remocao.ok ? "participante_removido" : "erro",
    detalhe: remocao.ok
      ? `${msg.senderNumber} removido do grupo`
      : `falha ao remover ${msg.senderNumber}: ${remocao.detalhe}`,
  });

  await gravarLog(logs);

  return NextResponse.json({
    ok: true,
    moderado: msg.senderNumber,
    acoes: logs.map((l) => l.acao),
  });
}

/** GET so para conferir no browser se a rota esta no ar. */
export async function GET() {
  return NextResponse.json({
    ok: true,
    servico: "wa-group-guard",
    aviso: "Configure esta URL como webhook do evento `messages` na instancia uazapi (POST).",
  });
}
