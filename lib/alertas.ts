/**
 * Alerta por WhatsApp das moderacoes registradas, com agrupamento por janela.
 *
 * Contexto: os grupos monitorados sao admin-only (`IsLocked` + `IsAnnounce`), entao
 * toda moderacao registrada e evidencia de exploracao da falha da Meta que deixa
 * nao-admin postar mesmo assim. Varias moderacoes em segundos, em grupos diferentes,
 * indicam um script rodando em lote - e isso que o formato "ataque coordenado" tenta
 * reconhecer.
 *
 * O estado do agrupamento vive na coluna `wa_moderacao_log.alertado`, nao em memoria:
 * uma funcao serverless pode reiniciar entre dois eventos da mesma rajada, e ai um
 * contador em memoria zeraria no meio do ataque.
 *
 * Duas portas de entrada, mesma funcao:
 *   - o webhook chama depois de gravar o log => alerta chega em segundos;
 *   - o cron (app/api/cron/alertas) varre o que ficou pendente => a cauda da rajada
 *     vira um unico alerta de ataque coordenado, em vez de se perder.
 */

import { env } from "./env.ts";
import { JANELA_MS } from "./rajadas.ts";
import { supabase } from "./supabase.ts";
import { sendText } from "./uazapi.ts";

/**
 * Ate onde olhar para tras atras de pendentes. Cobre a rajada e o que tenha ficado
 * para tras num deploy, sem arrastar o historico inteiro.
 */
const LOOKBACK_MS = 15 * 60_000;

/** Teto de linhas por alerta - uma rajada absurda nao pode virar uma query gigante. */
const LIMITE_PENDENTES = 500;

/** Acima disso a lista de numeros vira "ver /log". */
const MAX_NUMEROS_LISTADOS = 5;

const MAX_TEXTO = 200;

/** Payload cru do log nao interessa como alerta - e ruido de depuracao. */
const ACAO_IGNORADA = "debug_payload";

export type Incidente = {
  groupJid: string;
  /** Nome do grupo quando conhecido; cai para o JID. */
  grupo: string;
  numero: string;
  texto: string | null;
  em: number;
};

export type ResultadoAlerta = {
  enviado: boolean;
  incidentes: number;
  motivo: string;
};

function truncar(texto: string): string {
  const limpo = texto.trim().replace(/\s+/g, " ");
  return limpo.length <= MAX_TEXTO ? limpo : `${limpo.slice(0, MAX_TEXTO - 1)}…`;
}

/**
 * Monta o texto do alerta.
 *
 * Pura de proposito: e a parte que o teste consegue fixar sem banco nem rede.
 */
export function formatarAlerta(incidentes: Incidente[], painelBaseUrl: string): string {
  if (incidentes.length === 1) {
    const [incidente] = incidentes;
    const linhas = [
      "⚠️ Bypass Meta detectado",
      "",
      `Grupo: ${incidente.grupo}`,
      `Número removido: ${incidente.numero}`,
    ];
    if (incidente.texto) linhas.push(`Mensagem: "${truncar(incidente.texto)}"`);
    return linhas.join("\n");
  }

  const grupos = new Set(incidentes.map((i) => i.groupJid));
  const numeros = Array.from(new Set(incidentes.map((i) => i.numero)));

  const instantes = incidentes.map((i) => i.em);
  // Rajada instantanea tem span 0; "nos ultimos 0s" nao diz nada, entao piso de 1s.
  const span = Math.max(1, Math.round((Math.max(...instantes) - Math.min(...instantes)) / 1000));

  const textos = new Set(incidentes.map((i) => (i.texto ? truncar(i.texto) : "")));
  const mesmoTexto = textos.size === 1 ? Array.from(textos)[0] : "";

  const linhas = [
    "🚨 Possível ataque coordenado",
    "",
    `${grupos.size} grupos atingidos nos últimos ${span}s`,
    `Números envolvidos: ${
      numeros.length > MAX_NUMEROS_LISTADOS
        ? `${numeros.length} números — ver /log`
        : numeros.join(", ")
    }`,
    `Mensagem padrão: ${mesmoTexto ? `"${mesmoTexto}"` : "mensagens variadas"}`,
  ];

  if (painelBaseUrl) linhas.push("", `Ver detalhes: ${painelBaseUrl}/log`);
  return linhas.join("\n");
}

/**
 * Manda o texto para ALERT_PHONE_NUMBER.
 *
 * Devolve false em vez de lancar: quem chama esta no meio da moderacao, e apagar a
 * mensagem + remover o participante tem prioridade sobre avisar que isso aconteceu.
 */
export async function enviarAlerta(texto: string): Promise<boolean> {
  const destino = env.alertPhoneNumber;
  if (!destino) {
    console.warn("[wa-guard] ALERT_PHONE_NUMBER nao configurado; alerta nao enviado.");
    return false;
  }

  try {
    const resultado = await sendText(destino, texto);
    if (!resultado.ok) {
      console.error("[wa-guard] falha ao enviar alerta:", resultado.detalhe);
      return false;
    }
    return true;
  } catch (error) {
    console.error(
      "[wa-guard] falha ao enviar alerta:",
      error instanceof Error ? error.message : String(error),
    );
    return false;
  }
}

/**
 * Uma moderacao gera duas linhas no log (mensagem apagada + participante removido).
 * Contar linhas diria "2 grupos atingidos" para um unico evento, entao o incidente e
 * a dupla grupo+numero, nao a linha.
 */
export function agruparIncidentes(
  linhas: { group_jid: string; numero: string; mensagem_texto: string | null; criado_em: string }[],
  nomePorJid: Map<string, string>,
): Incidente[] {
  const porChave = new Map<string, Incidente>();

  for (const linha of linhas) {
    const chave = `${linha.group_jid}|${linha.numero}`;
    const existente = porChave.get(chave);
    const em = new Date(linha.criado_em).getTime();

    if (!existente) {
      porChave.set(chave, {
        groupJid: linha.group_jid,
        grupo: nomePorJid.get(linha.group_jid) ?? linha.group_jid,
        numero: linha.numero,
        texto: linha.mensagem_texto,
        em,
      });
      continue;
    }

    // Entre as linhas do mesmo incidente, fica a que tem texto e o instante mais cedo.
    if (!existente.texto && linha.mensagem_texto) existente.texto = linha.mensagem_texto;
    if (em < existente.em) existente.em = em;
  }

  return Array.from(porChave.values()).sort((a, b) => a.em - b.em);
}

/**
 * Varre o log, agrupa o que estiver pendente e manda um alerta so.
 *
 * `respeitarJanela = true` (o webhook): se um alerta ja saiu ha menos de JANELA_MS,
 * nao manda outro - as linhas ficam pendentes e entram no proximo alerta, que ja vai
 * sair no formato de ataque coordenado. E o que evita uma mensagem por evento numa
 * rajada de dezenas.
 *
 * `respeitarJanela = false` (o cron): e justamente a varredura dessa cauda.
 */
export async function processarAlertas(respeitarJanela = true): Promise<ResultadoAlerta> {
  if (!env.alertPhoneNumber) {
    return { enviado: false, incidentes: 0, motivo: "ALERT_PHONE_NUMBER nao configurado" };
  }

  const db = supabase();
  const agora = Date.now();

  const { data: pendentesData, error: erroPendentes } = await db
    .from("wa_moderacao_log")
    .select("id, group_jid, numero, mensagem_texto, criado_em")
    .eq("alertado", false)
    .neq("acao", ACAO_IGNORADA)
    .gte("criado_em", new Date(agora - LOOKBACK_MS).toISOString())
    .order("criado_em", { ascending: true })
    .limit(LIMITE_PENDENTES);

  if (erroPendentes) {
    return { enviado: false, incidentes: 0, motivo: `consulta falhou: ${erroPendentes.message}` };
  }

  const pendentes = pendentesData ?? [];
  if (pendentes.length === 0) {
    return { enviado: false, incidentes: 0, motivo: "nada pendente" };
  }

  if (respeitarJanela) {
    const { data: recentes } = await db
      .from("wa_moderacao_log")
      .select("id")
      .eq("alertado", true)
      .gte("criado_em", new Date(agora - JANELA_MS).toISOString())
      .limit(1);

    if (recentes && recentes.length > 0) {
      return {
        enviado: false,
        incidentes: pendentes.length,
        motivo: "janela ja alertada; adiado para o proximo alerta",
      };
    }
  }

  /*
   * Marca antes de enviar. Duas execucoes simultaneas (dois eventos do mesmo ataque
   * caindo em instancias diferentes) disputam o mesmo update com `alertado = false`
   * no filtro: quem perder recebe zero linhas de volta e nao manda nada. Sem isso, o
   * agrupamento nao adiantaria - as duas mandariam o alerta.
   */
  const ids = pendentes.map((linha) => linha.id as number);
  const { data: marcadas, error: erroMarcar } = await db
    .from("wa_moderacao_log")
    .update({ alertado: true })
    .in("id", ids)
    .eq("alertado", false)
    .select("id");

  if (erroMarcar) {
    return { enviado: false, incidentes: 0, motivo: `marcacao falhou: ${erroMarcar.message}` };
  }

  const idsMarcados = new Set((marcadas ?? []).map((linha) => linha.id as number));
  const linhas = pendentes.filter((linha) => idsMarcados.has(linha.id as number));

  if (linhas.length === 0) {
    return { enviado: false, incidentes: 0, motivo: "outra execucao ja alertou estas linhas" };
  }

  const jids = Array.from(new Set(linhas.map((linha) => linha.group_jid as string)));
  const { data: gruposData } = await db
    .from("wa_grupos_monitorados")
    .select("group_jid, nome")
    .in("group_jid", jids);

  const nomePorJid = new Map<string, string>();
  for (const grupo of gruposData ?? []) {
    const jid = grupo.group_jid as string;
    const nome = grupo.nome as string | null;
    if (nome) nomePorJid.set(jid, nome);
  }

  const incidentes = agruparIncidentes(
    linhas as unknown as Parameters<typeof agruparIncidentes>[0],
    nomePorJid,
  );

  const enviado = await enviarAlerta(formatarAlerta(incidentes, env.painelBaseUrl));

  if (!enviado) {
    // Devolve as linhas para a fila: melhor alertar atrasado do que nao alertar.
    const { error } = await db
      .from("wa_moderacao_log")
      .update({ alertado: false })
      .in("id", Array.from(idsMarcados));

    if (error) {
      console.error("[wa-guard] alerta falhou e nao deu para reenfileirar:", error.message);
    }
    return { enviado: false, incidentes: incidentes.length, motivo: "envio falhou" };
  }

  return { enviado: true, incidentes: incidentes.length, motivo: "alerta enviado" };
}

/**
 * Versao para o caminho do webhook: nunca lanca, nunca atrasa a resposta com um erro.
 * O fluxo de moderacao nao pode quebrar porque o alerta falhou.
 */
export async function dispararAlertas(): Promise<void> {
  try {
    const resultado = await processarAlertas(true);
    if (!resultado.enviado && resultado.incidentes > 0) {
      console.info(`[wa-guard] alerta nao enviado: ${resultado.motivo}`);
    }
  } catch (error) {
    console.error(
      "[wa-guard] erro inesperado ao processar alertas:",
      error instanceof Error ? error.message : String(error),
    );
  }
}
