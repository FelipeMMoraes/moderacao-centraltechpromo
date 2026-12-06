/**
 * Regressao do bug de producao: reacao com emoji tratada como postagem.
 *
 * Alguem reagiu com ❤️ a uma oferta num grupo monitorado e o webhook tentou
 * apagar a "mensagem" e remover a pessoa do grupo. Este teste exercita a rota
 * inteira (POST /api/webhook/uazapi) com o `fetch` global espionado, entao ele
 * enxerga TODAS as saidas: uazapi (/message/delete, /group/updateParticipants) e
 * banco (o insert do PostgREST em wa_moderacao_log).
 *
 * O payload de reacao segue o schema `Message` do OpenAPI da uazapiGO v2.1.1 com os
 * campos do incidente: `messageType: "reaction"` e `reaction` com o ID da mensagem
 * reagida (que NAO e um id apagavel - dai os erros de timeout e Error 404 no log).
 */

import assert from "node:assert/strict";
import nodeModule from "node:module";
import { after, before, beforeEach, test } from "node:test";

const raiz = new URL("../", import.meta.url);

/*
 * `node --test` nao le os `paths` do tsconfig (`@/*`) nem resolve "next/server" sem
 * extensao - duas coisas que o bundler do Next faz e a rota usa. Este hook reproduz
 * essa resolucao para que o teste importe a rota de producao, sem copia.
 */
type ResolveHook = (
  especificador: string,
  contexto: unknown,
  proximo: (especificador: string, contexto: unknown) => unknown,
) => unknown;

// `module.registerHooks` existe desde o Node 22.15, mas ainda nao esta no @types/node 20.
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { resolve: ResolveHook }) => void;
};

registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador === "next/server") return proximo("next/server.js", contexto);
    if (especificador.startsWith("@/")) {
      return proximo(new URL(`${especificador.slice(2)}.ts`, raiz).href, contexto);
    }
    return proximo(especificador, contexto);
  },
});

const SUPABASE_URL = "http://supabase.invalido";
const UAZAPI_URL = "http://uazapi.invalido";
const GRUPO = "120363308883996631@g.us";
const NUMERO = "5521987654321";

type Chamada = { url: string; body: unknown };

let chamadas: Chamada[] = [];
/** Grupos que a consulta wa_grupos_monitorados devolve; por padrao o grupo do teste. */
let gruposMonitorados: Array<{ group_jid: string }> = [];
let route: typeof import("../app/api/webhook/uazapi/route.ts");
let gruposRepo: typeof import("../lib/grupos-repo.ts");

const fetchOriginal = globalThis.fetch;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Substitui o `fetch` global: registra a chamada e devolve a resposta minima que
 * cada destino precisa. Destino desconhecido falha o teste em vez de sair na rede.
 */
async function fetchFalso(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const corpoCru = typeof init?.body === "string" ? init.body : null;

  let body: unknown = corpoCru;
  try {
    body = corpoCru ? JSON.parse(corpoCru) : null;
  } catch {
    /* mantem o texto cru */
  }
  chamadas.push({ url, body });

  // PostgREST devolve sempre um array; `maybeSingle()` pega o primeiro (ou null).
  if (url.includes("/rest/v1/wa_grupos_monitorados")) return json(gruposMonitorados);
  if (url.includes("/rest/v1/wa_numeros_permitidos")) return json([]); // ninguem autorizado
  if (url.includes("/rest/v1/wa_moderacao_log")) return json([], 201);
  if (url.includes("/message/delete")) return json({ id: "ok" });
  if (url.includes("/group/updateParticipants")) {
    return json({ groupUpdated: [{ JID: `${NUMERO}@s.whatsapp.net`, Error: 0 }] });
  }

  throw new Error(`fetch inesperado no teste: ${url}`);
}

before(async () => {
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
  process.env.UAZAPI_BASE_URL = UAZAPI_URL;
  process.env.UAZAPI_ADMIN_TOKEN = "token-de-teste";
  process.env.ADMIN_PANEL_PASSWORD = "senha-de-teste";
  delete process.env.WEBHOOK_SECRET;
  delete process.env.MODERACAO_DRY_RUN;
  // Sem numero de alerta, `dispararAlertas` sai na hora e nao polui as chamadas.
  delete process.env.ALERT_PHONE_NUMBER;

  globalThis.fetch = fetchFalso as typeof fetch;
  route = await import("../app/api/webhook/uazapi/route.ts");
  // Mesmo caminho resolvido que o `@/lib/grupos-repo` de dentro da rota (o hook de
  // resolve acima aponta o alias para este mesmo arquivo) - e por isso o modulo e
  // um so, e resetar o cache aqui realmente afeta o que a rota enxerga.
  gruposRepo = await import("../lib/grupos-repo.ts");
});

after(() => {
  globalThis.fetch = fetchOriginal;
});

beforeEach(() => {
  chamadas = [];
  gruposMonitorados = [{ group_jid: GRUPO }];
  delete process.env.WEBHOOK_DEBUG_LOG;
  // Sem isto, o cache de 60s de `jidsMonitorados` (lib/grupos-repo.ts) vazaria de um
  // teste para o outro - varios testes mudam `gruposMonitorados` e esperam que a
  // proxima chamada reflita isso na hora, nao so depois do cache expirar.
  gruposRepo._resetCacheJidsParaTeste();
});

function post(data: Record<string, unknown>) {
  return route.POST(
    new Request("http://localhost/api/webhook/uazapi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "messages", instance: "inst-1", data }),
    }),
  );
}

function chamou(trecho: string): boolean {
  return chamadas.some((c) => c.url.includes(trecho));
}

/** O evento que causou a remocao indevida em producao. */
const reacaoEmGrupo = {
  id: "r7c1e2f",
  chatid: GRUPO,
  chatName: "Grupo de Teste",
  sender: `${NUMERO}@s.whatsapp.net`,
  sender_pn: `${NUMERO}@s.whatsapp.net`,
  senderName: "Cliente Fulano",
  isGroup: true,
  fromMe: false,
  wasSentByApi: false,
  messageType: "reaction",
  reaction: "3EB0C8B9A1D2E3F4A5B6",
  text: "❤️",
};

test("reacao ❤️ em grupo monitorado nao apaga, nao remove e nao registra nada", async () => {
  const resposta = await post(reacaoEmGrupo);

  assert.equal(resposta.status, 200);
  assert.equal((await resposta.json()).ok, true);

  assert.equal(chamou("/message/delete"), false, "nao pode tentar apagar uma reacao");
  assert.equal(chamou("/group/updateParticipants"), false, "nao pode remover quem reagiu");
  assert.equal(chamou("wa_moderacao_log"), false, "reacao nao gera linha de log");
  // Nem sequer consultou o banco: o corte acontece antes de qualquer I/O.
  assert.deepEqual(chamadas, []);
});

test("reacao nao registra nada nem com WEBHOOK_DEBUG_LOG ligado", async () => {
  process.env.WEBHOOK_DEBUG_LOG = "true";

  await post(reacaoEmGrupo);

  assert.equal(chamou("wa_moderacao_log"), false);
  assert.deepEqual(chamadas, []);
});

test("reacao sem `messageType`, so com `reaction`, tambem e ignorada", async () => {
  await post({ ...reacaoEmGrupo, messageType: undefined });

  assert.deepEqual(chamadas, []);
});

test("mensagem de texto de numero nao autorizado continua sendo moderada", async () => {
  const resposta = await post({
    id: "r1a2b3c",
    chatid: GRUPO,
    sender: `${NUMERO}@s.whatsapp.net`,
    sender_pn: `${NUMERO}@s.whatsapp.net`,
    senderName: "Spammer",
    isGroup: true,
    fromMe: false,
    wasSentByApi: false,
    messageType: "conversation",
    text: "compre cripto agora",
  });

  const corpo = (await resposta.json()) as { moderado?: string; acoes?: string[] };
  assert.equal(corpo.moderado, NUMERO);
  assert.deepEqual(corpo.acoes, ["mensagem_apagada", "participante_removido"]);

  const del = chamadas.find((c) => c.url.includes("/message/delete"));
  assert.deepEqual(del?.body, { id: "r1a2b3c" });

  const remocao = chamadas.find((c) => c.url.includes("/group/updateParticipants"));
  assert.deepEqual(remocao?.body, {
    groupjid: GRUPO,
    action: "remove",
    participants: [NUMERO],
  });

  const log = chamadas.find((c) => c.url.includes("wa_moderacao_log"));
  assert.ok(Array.isArray(log?.body) && log.body.length === 2, "grava as duas linhas do log");
});

test("mensagem de texto em grupo NAO monitorado nao e moderada", async () => {
  gruposMonitorados = [];

  await post({
    id: "r1a2b3c",
    chatid: GRUPO,
    sender: `${NUMERO}@s.whatsapp.net`,
    sender_pn: `${NUMERO}@s.whatsapp.net`,
    isGroup: true,
    messageType: "text",
    text: "oi",
  });

  assert.equal(chamou("/message/delete"), false);
  assert.equal(chamou("/group/updateParticipants"), false);
});

/*
 * Segundo incidente de producao: eventos `[Undecryptable]`.
 *
 * Ocorrencias reais em producao apagaram a
 * "mensagem" e tentaram remover usando um LID cru como se fosse telefone
 * (LIDs de 14/15 digitos). A remocao falhou com HTTP 500 do
 * proprio servidor da uazapi.
 *
 * O usuario conferiu os grupos depois: nao havia mensagem nenhuma correspondendo a
 * esses eventos - inclusive num dos casos o delete falhou por timeout, entao a
 * mensagem ainda estaria la se fosse real. Sao mensagens de protocolo do WhatsApp
 * (sincronizacao de chave), nao posts de usuario.
 *
 * O payload abaixo e reconstruido (valores anonimizados, com o mesmo formato
 * dos gravados no log); os campos de remetente seguem a inferencia de como o LID chegou
 * (sem `sender_pn`, com o LID em `sender` sob dominio `s.whatsapp.net` - se viesse
 * `@lid`, a protecao antiga teria funcionado; se viesse `sender_pn`, seria telefone).
 */
const LID_CRU = "61500000000001";

const undecryptableReal = {
  id: "5511900000001:AC2258BDE5C1EF0F187CC4AF74A10D30",
  chatid: GRUPO,
  sender: `${LID_CRU}@s.whatsapp.net`, // LID cru, mas o dominio nao denuncia
  senderName: "",
  isGroup: true,
  fromMe: false,
  wasSentByApi: false,
  messageType: "text", // o `[text]` embutido no texto e o proprio messageType
  text:
    "[Undecryptable] [text] Não foi possível descriptografar a mensagem. " +
    "Abra o WhatsApp no seu celular para visualizá-la.",
};

/** Extrai as linhas do insert em wa_moderacao_log. */
function linhasDeLog(): Array<Record<string, unknown>> {
  const chamada = chamadas.find((c) => c.url.includes("wa_moderacao_log"));
  return Array.isArray(chamada?.body) ? (chamada.body as Array<Record<string, unknown>>) : [];
}

test("[Undecryptable] nao apaga, nao remove e registra a recusa", async () => {
  await post(undecryptableReal);

  assert.equal(chamou("/message/delete"), false, "nao pode apagar um evento nao decifrado");
  assert.equal(chamou("/group/updateParticipants"), false, "nao pode remover por um LID cru");

  const [linha, ...resto] = linhasDeLog();
  assert.equal(resto.length, 0, "uma unica linha de recusa");
  assert.equal(linha.acao, "erro");
  assert.equal(linha.numero, LID_CRU);
  assert.match(String(linha.detalhe), /Undecryptable/);
  assert.match(String(linha.detalhe), /Nada foi apagado nem removido/);
  // Recusa nao pode virar alerta "Bypass Meta detectado": ninguem foi removido.
  assert.equal(linha.alertado, true);
});

test("[Undecryptable] e recusado mesmo com telefone real resolvido", async () => {
  await post({
    ...undecryptableReal,
    sender: `${NUMERO}@s.whatsapp.net`,
    sender_pn: `${NUMERO}@s.whatsapp.net`,
  });

  assert.equal(chamou("/message/delete"), false);
  assert.equal(chamou("/group/updateParticipants"), false);
  assert.match(String(linhasDeLog()[0]?.detalhe), /Undecryptable/);
});

test("texto normal sem `sender_pn` e recusado: LID cru nao e telefone", async () => {
  await post({
    id: "r1a2b3c",
    chatid: GRUPO,
    sender: `${LID_CRU}@s.whatsapp.net`, // 14 digitos, dominio de telefone
    isGroup: true,
    messageType: "text",
    text: "compre cripto agora",
  });

  assert.equal(chamou("/message/delete"), false);
  assert.equal(chamou("/group/updateParticipants"), false);

  const [linha] = linhasDeLog();
  assert.equal(linha.acao, "erro");
  assert.match(String(linha.detalhe), /sender_pn/);
});

test("remetente @lid continua recusado, agora pelo mesmo caminho", async () => {
  await post({
    id: "r1a2b3c",
    chatid: GRUPO,
    sender: "263100000000003@lid",
    isGroup: true,
    messageType: "text",
    text: "oi",
  });

  assert.equal(chamou("/message/delete"), false);
  assert.equal(chamou("/group/updateParticipants"), false);
  assert.match(String(linhasDeLog()[0]?.detalhe), /@lid/);
});

test("tipo nao textual e recusado por padrao, com o tipo no log", async () => {
  for (const messageType of ["image", "sticker", "poll", "PinInChatMessage", undefined]) {
    chamadas = [];

    await post({
      id: "r1a2b3c",
      chatid: GRUPO,
      sender: `${NUMERO}@s.whatsapp.net`,
      sender_pn: `${NUMERO}@s.whatsapp.net`,
      isGroup: true,
      messageType,
      text: "compre cripto agora",
    });

    assert.equal(chamou("/message/delete"), false, `nao pode moderar ${messageType}`);
    assert.equal(chamou("/group/updateParticipants"), false, `nao pode remover por ${messageType}`);
    // O log precisa dizer QUAL tipo foi barrado, senao nao da para ajustar a lista.
    assert.match(String(linhasDeLog()[0]?.detalhe), /messageType=/);
  }
});

test("recusa nao acontece em grupo nao monitorado (nao polui o log)", async () => {
  gruposMonitorados = [];

  await post(undecryptableReal);

  assert.deepEqual(chamadas.filter((c) => c.url.includes("wa_moderacao_log")), []);
});

/*
 * Cache de 60s da lista de grupos monitorados (lib/grupos-repo.ts, `jidsMonitorados`).
 * Sem `beforeEach` resetando o cache (como os outros testes deste arquivo precisam
 * para nao vazar estado um para o outro), as DUAS chamadas abaixo caem dentro da
 * mesma janela de 60s - e e exatamente isso que o teste quer exercitar.
 */
test("cache de grupos: segunda chamada ao handler nao consulta wa_grupos_monitorados de novo", async () => {
  function mensagem(id: string, texto: string) {
    return {
      id,
      chatid: GRUPO,
      sender: `${NUMERO}@s.whatsapp.net`,
      sender_pn: `${NUMERO}@s.whatsapp.net`,
      isGroup: true,
      messageType: "conversation",
      text: texto,
    };
  }

  await post(mensagem("r1a2b3c", "primeira mensagem"));

  const consultasApos1a = chamadas.filter((c) => c.url.includes("wa_grupos_monitorados")).length;
  assert.equal(consultasApos1a, 1, "a primeira chamada busca a lista de grupos no banco");

  // Segundo evento do mesmo grupo, ainda dentro da janela de 60s (nenhum tempo real
  // passa entre as duas chamadas neste teste) - deve reaproveitar o cache.
  await post(mensagem("r4d5e6f", "segunda mensagem"));

  const consultasApos2a = chamadas.filter((c) => c.url.includes("wa_grupos_monitorados")).length;
  assert.equal(
    consultasApos2a,
    consultasApos1a,
    "a segunda chamada nao pode gerar nova consulta a wa_grupos_monitorados - o cache ainda vale",
  );

  // O cache so poupa a consulta de grupos: a moderacao de verdade aconteceu as duas
  // vezes (senao o teste passaria trivialmente por a rota ter parado de funcionar).
  assert.equal(chamadas.filter((c) => c.url.includes("/message/delete")).length, 2);
  assert.equal(chamadas.filter((c) => c.url.includes("/group/updateParticipants")).length, 2);
});
