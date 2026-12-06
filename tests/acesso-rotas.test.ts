/**
 * Ponta a ponta com as ROTAS REAIS (nada copiado): login, middleware, a API de
 * grupos da uazapi (area "grupos": 403/401 antes de chamar a uazapi) e as APIs de
 * Configuracoes (so admin, efeito imediato).
 *
 * Nada sai pra rede nem toca banco de verdade:
 * - Supabase = um PostgREST FALSO em memoria (servidor http local), que entende o
 *   que o supabase-js envia (select, eq, insert, update, delete, Prefer, Accept);
 * - uazapi = `fetch` interceptado para o host falso UAZAPI_BASE_URL (conta as chamadas).
 */

import assert from "node:assert/strict";
import http from "node:http";
import nodeModule from "node:module";
import { after, before, beforeEach, test } from "node:test";

const raiz = new URL("../", import.meta.url);

// Mesma resolucao do tests/webhook-route.test.ts: `@/` e "next/server" como o bundler do Next.
type ResolveHook = (
  especificador: string,
  contexto: unknown,
  proximo: (especificador: string, contexto: unknown) => unknown,
) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador === "next/server") return proximo("next/server.js", contexto);
    if (especificador.startsWith("@/")) return proximo(new URL(`${especificador.slice(2)}.ts`, raiz).href, contexto);
    return proximo(especificador, contexto);
  },
});

const SENHA_ADMIN = "senha-do-admin-de-teste";
const BASE = "http://painel.teste";

/* ------------------------------------------------------- PostgREST falso */

type Linha = Record<string, unknown>;
let tabela: Linha[] = [];
let proximoId = 1;

function filtrar(linhas: Linha[], query: URLSearchParams): Linha[] {
  let saida = linhas;
  for (const [coluna, valor] of Array.from(query.entries())) {
    if (["select", "order", "limit", "offset", "columns", "on_conflict"].includes(coluna)) continue;
    if (!valor.startsWith("eq.")) throw new Error(`filtro nao suportado no fake: ${coluna}=${valor}`);
    saida = saida.filter((l) => String(l[coluna]) === valor.slice(3));
  }
  return saida;
}

function projetar(linhas: Linha[], select: string | null): Linha[] {
  if (!select || select === "*") return linhas.map((l) => ({ ...l }));
  const colunas = select.split(",").map((c) => c.trim());
  return linhas.map((l) => Object.fromEntries(colunas.map((c) => [c, l[c]])));
}

function responder(res: http.ServerResponse, status: number, corpo?: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(corpo === undefined ? "" : JSON.stringify(corpo));
}

let servidor: http.Server;

function iniciarPostgrestFalso(): Promise<string> {
  servidor = http.createServer((req, res) => {
    let bruto = "";
    req.on("data", (p) => (bruto += p));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname !== "/rest/v1/painel_usuarios") return responder(res, 404, { message: `tabela inesperada: ${url.pathname}` });

      const select = url.searchParams.get("select");
      const representacao = String(req.headers.prefer ?? "").includes("return=representation");
      const objeto = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
      const corpo = bruto ? JSON.parse(bruto) : null;

      const devolver = (linhas: Linha[], status = 200) => {
        if (!representacao && req.method !== "GET") return responder(res, 204);
        const projetadas = projetar(linhas, select);
        if (objeto) {
          if (projetadas.length !== 1) return responder(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" });
          return responder(res, status, projetadas[0]);
        }
        return responder(res, status, projetadas);
      };

      if (req.method === "GET") return devolver(filtrar(tabela, url.searchParams));

      if (req.method === "POST") {
        const novas = (Array.isArray(corpo) ? corpo : [corpo]) as Linha[];
        for (const nova of novas) {
          if (tabela.some((l) => l.usuario === nova.usuario)) {
            return responder(res, 409, { code: "23505", message: 'duplicate key value violates unique constraint "painel_usuarios_usuario_key"' });
          }
        }
        const criadas = novas.map((nova) => ({
          id: proximoId++,
          ativo: true,
          sessao_versao: 1,
          ultimo_login: null,
          criado_em: new Date().toISOString(),
          atualizado_em: new Date().toISOString(),
          ...nova,
        }));
        tabela.push(...criadas);
        return devolver(criadas, 201);
      }

      if (req.method === "PATCH") {
        const alvo = filtrar(tabela, url.searchParams);
        for (const linha of alvo) Object.assign(linha, corpo);
        return devolver(alvo);
      }

      if (req.method === "DELETE") {
        const alvo = filtrar(tabela, url.searchParams);
        tabela = tabela.filter((l) => !alvo.includes(l));
        return devolver(alvo);
      }

      responder(res, 405, { message: "metodo" });
    });
  });
  return new Promise((resolve) => servidor.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(servidor.address() as { port: number }).port}`)));
}

/* ------------------------------------------------------------ uazapi falsa */

const UAZAPI_FALSA = "http://uazapi.teste";
let chamadasUazapi = 0;
const fetchOriginal = globalThis.fetch;

function instalarUazapiFalsa() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(`${UAZAPI_FALSA}/`)) {
      chamadasUazapi++;
      const corpo = { groups: [{ JID: "111@g.us", Name: "Grupo 1" }, { JID: "222@g.us", Name: "Grupo 2" }] };
      return new Response(JSON.stringify(corpo), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return fetchOriginal(input, init);
  }) as typeof fetch;
}

/* ------------------------------------------------------------------ setup */

let login: typeof import("../app/api/auth/login/route.ts");
let rotaGruposUazapi: typeof import("../app/api/uazapi/groups/route.ts");
let rotaContas: typeof import("../app/api/configuracoes/contas/route.ts");
let rotaConta: typeof import("../app/api/configuracoes/contas/[id]/route.ts");
let middleware: typeof import("../middleware.ts");
let NextRequest: typeof import("next/server.js").NextRequest;

before(async () => {
  process.env.SUPABASE_URL = await iniciarPostgrestFalso();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
  process.env.SESSION_SECRET = "segredo-de-sessao-de-teste-com-mais-de-32-chars";
  process.env.ADMIN_PANEL_PASSWORD = SENHA_ADMIN;
  process.env.UAZAPI_BASE_URL = UAZAPI_FALSA;
  process.env.UAZAPI_ADMIN_TOKEN = "token-de-teste";
  instalarUazapiFalsa();

  login = await import("../app/api/auth/login/route.ts");
  rotaGruposUazapi = await import("../app/api/uazapi/groups/route.ts");
  rotaContas = await import("../app/api/configuracoes/contas/route.ts");
  rotaConta = await import("../app/api/configuracoes/contas/[id]/route.ts");
  middleware = await import("../middleware.ts");
  ({ NextRequest } = await import("next/server.js"));
});

after(() => {
  globalThis.fetch = fetchOriginal;
  servidor.close();
});

beforeEach(() => {
  tabela = [];
  proximoId = 1;
  chamadasUazapi = 0;
});

/* ---------------------------------------------------------------- helpers */

async function entrar(usuario: string, senha: string, next = ""): Promise<{ status: number; destino: string; cookie: string | null }> {
  const corpo = new URLSearchParams({ usuario, senha, next });
  const resposta = await login.POST(
    new Request(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: corpo.toString(),
    }),
  );
  const setCookie = resposta.headers.get("set-cookie") ?? "";
  const cookie = /painel_sessao=([^;]+)/.exec(setCookie)?.[1] ?? null;
  return { status: resposta.status, destino: resposta.headers.get("location") ?? "", cookie };
}

function req(caminho: string, cookie: string | null, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", `painel_sessao=${cookie}`);
  if (init.body) headers.set("Content-Type", "application/json");
  return new Request(`${BASE}${caminho}`, { ...init, headers });
}

async function json(resposta: Response): Promise<{ status: number; corpo: Record<string, unknown> }> {
  return { status: resposta.status, corpo: (await resposta.json()) as Record<string, unknown> };
}

async function entrarAdmin(): Promise<string> {
  const r = await entrar("admin", SENHA_ADMIN);
  assert.ok(r.cookie);
  return r.cookie;
}

/** GET /api/uazapi/groups?force=true (force: ignora o cache da rota e sempre chama a uazapi). */
function listarGruposUazapi(cookie: string | null) {
  return rotaGruposUazapi.GET(req("/api/uazapi/groups?force=true", cookie));
}

async function criarContaViaApi(admin: string, dados: { nome: string; usuario: string; senha: string; areas: string[] }) {
  return json(await rotaContas.POST(req("/api/configuracoes/contas", admin, { method: "POST", body: JSON.stringify(dados) })));
}

/* ------------------------------------------------------------------ login */

test("login admin: cookie httpOnly/sameSite=lax e vai pro next (ou /log)", async () => {
  const resposta = await login.POST(
    new Request(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ usuario: "admin", senha: SENHA_ADMIN, next: "/grupos" }).toString(),
    }),
  );
  assert.equal(resposta.status, 303);
  assert.equal(new URL(resposta.headers.get("location")!).pathname, "/grupos");
  const setCookie = resposta.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /painel_sessao=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=lax/i);
  assert.ok(!setCookie.includes(SENHA_ADMIN), "senha nunca no cookie");

  assert.equal(new URL((await entrar("admin", SENHA_ADMIN)).destino).pathname, "/log");
  assert.equal(new URL((await entrar("admin", SENHA_ADMIN, "//evil.com")).destino).pathname, "/log", "sem redirect aberto");
});

test("login de conta: hash gravado (nunca a senha), uma area -> direto nela, ultimo_login registrado", async () => {
  const admin = await entrarAdmin();
  const criada = await criarContaViaApi(admin, { nome: "Carla", usuario: "Carla", senha: "senha-da-carla", areas: ["numeros"] });
  assert.equal(criada.status, 201);
  assert.equal((criada.corpo.conta as { usuario: string }).usuario, "carla");
  assert.ok(!("senha_hash" in (criada.corpo.conta as object)), "resposta nao devolve hash");
  assert.match(String(tabela[0].senha_hash), /^scrypt\$15\$8\$1\$/);
  assert.ok(!JSON.stringify(tabela).includes("senha-da-carla"));

  const r = await entrar("carla", "senha-da-carla", "/log");
  assert.equal(new URL(r.destino).pathname, "/numeros", "conta comum vai pra primeira area permitida, ignora next");
  assert.ok(r.cookie);
  assert.ok(tabela[0].ultimo_login, "ultimo_login registrado");
});

test("senha errada, usuario inexistente e conta desativada -> mesma mensagem generica, sem cookie", async () => {
  const admin = await entrarAdmin();
  await criarContaViaApi(admin, { nome: "Davi", usuario: "davi", senha: "senha-do-davi", areas: ["log"] });
  tabela[0].ativo = false;

  const respostas = await Promise.all([
    entrar("davi", "senha-do-davi"), // desativada, senha certa
    entrar("davi", "errada-errada"),
    entrar("ninguem", "senha-do-davi"),
    entrar("admin", "errada-errada"),
  ]);
  for (const r of respostas) {
    assert.equal(r.cookie, null);
    const url = new URL(r.destino);
    assert.equal(url.pathname, "/login");
    assert.equal(url.searchParams.get("erro"), "Usuário ou senha inválidos.");
  }
});

/* ------------------------------------------------------------- middleware */

test("middleware (edge): sem sessao -> /login ou 401; conta nao-admin em /configuracoes -> barrada", async () => {
  const semSessao = await middleware.middleware(new NextRequest(`${BASE}/grupos`));
  assert.equal(semSessao.status, 307);
  assert.equal(semSessao.headers.get("location"), `${BASE}/login?next=%2Fgrupos`);

  const apiSemSessao = await middleware.middleware(new NextRequest(`${BASE}/api/uazapi/groups`));
  assert.equal(apiSemSessao.status, 401);

  const admin = await entrarAdmin();
  await criarContaViaApi(admin, { nome: "Eva", usuario: "eva", senha: "senha-da-eva", areas: ["log"] });
  const eva = (await entrar("eva", "senha-da-eva")).cookie!;

  const cfg = await middleware.middleware(new NextRequest(`${BASE}/configuracoes`, { headers: { cookie: `painel_sessao=${eva}` } }));
  assert.equal(new URL(cfg.headers.get("location")!).pathname, "/");
  const cfgApi = await middleware.middleware(new NextRequest(`${BASE}/api/configuracoes/contas`, { headers: { cookie: `painel_sessao=${eva}` } }));
  assert.equal(cfgApi.status, 403);

  const liberado = await middleware.middleware(new NextRequest(`${BASE}/configuracoes`, { headers: { cookie: `painel_sessao=${admin}` } }));
  assert.equal(liberado.headers.get("x-middleware-next"), "1");
});

/* ------------------------------------------------------------ bloqueio 403 */

test("API sem permissao -> 403 JSON (antes de executar qualquer coisa da rota)", async () => {
  const admin = await entrarAdmin();
  await criarContaViaApi(admin, { nome: "Fabio", usuario: "fabio", senha: "senha-do-fabio", areas: ["log"] });
  const fabio = (await entrar("fabio", "senha-do-fabio")).cookie;

  const grupos = await json(await listarGruposUazapi(fabio));
  assert.equal(grupos.status, 403);
  assert.equal(grupos.corpo.ok, false);
  assert.equal(chamadasUazapi, 0, "a uazapi nem foi chamada");

  const semCookie = await json(await listarGruposUazapi(null));
  assert.equal(semCookie.status, 401);
  assert.equal(chamadasUazapi, 0);

  // Conta com a area "grupos" passa; o admin tambem.
  await criarContaViaApi(admin, { nome: "Gabi", usuario: "gabi", senha: "senha-da-gabi", areas: ["grupos"] });
  const gabi = (await entrar("gabi", "senha-da-gabi")).cookie;
  const liberada = await json(await listarGruposUazapi(gabi));
  assert.equal(liberada.status, 200);
  assert.deepEqual((liberada.corpo.grupos as { jid: string }[]).map((g) => g.jid), ["111@g.us", "222@g.us"]);
  assert.equal((await listarGruposUazapi(admin)).status, 200);
  assert.equal(chamadasUazapi, 2);
});

test("Configuracoes: qualquer conta do banco recebe 403 em todas as APIs; nada e gravado", async () => {
  const admin = await entrarAdmin();
  await criarContaViaApi(admin, { nome: "Gil", usuario: "gil", senha: "senha-do-gil", areas: ["log", "numeros"] });
  const gil = (await entrar("gil", "senha-do-gil")).cookie;

  assert.equal((await rotaContas.GET(req("/api/configuracoes/contas", gil))).status, 403);
  const criar = await rotaContas.POST(
    req("/api/configuracoes/contas", gil, { method: "POST", body: JSON.stringify({ nome: "X", usuario: "xxx", senha: "12345678", areas: [] }) }),
  );
  assert.equal(criar.status, 403);
  const promover = await rotaConta.PATCH(
    req("/api/configuracoes/contas/1", gil, { method: "PATCH", body: JSON.stringify({ acao: "areas", areas: ["grupos"] }) }),
    { params: Promise.resolve({ id: "1" }) },
  );
  assert.equal(promover.status, 403);
  assert.equal((await rotaConta.DELETE(req("/api/configuracoes/contas/1", gil, { method: "DELETE" }), { params: Promise.resolve({ id: "1" }) })).status, 403);

  assert.equal(tabela.length, 1);
  assert.deepEqual(tabela[0].areas, ["numeros", "log"]);
});

/* -------------------------------------------------------- efeito imediato */

test("desativar via API derruba a sessao na proxima requisicao; reativar nao ressuscita", async () => {
  const admin = await entrarAdmin();
  const criada = await criarContaViaApi(admin, { nome: "Joana", usuario: "joana", senha: "senha-da-joana", areas: ["grupos"] });
  const id = String((criada.corpo.conta as { id: number }).id);
  const joana = (await entrar("joana", "senha-da-joana")).cookie;
  assert.equal((await listarGruposUazapi(joana)).status, 200);

  const desativar = await rotaConta.PATCH(
    req(`/api/configuracoes/contas/${id}`, admin, { method: "PATCH", body: JSON.stringify({ acao: "ativo", ativo: false }) }),
    { params: Promise.resolve({ id }) },
  );
  assert.equal(desativar.status, 200);
  assert.equal(tabela[0].sessao_versao, 2);
  assert.equal((await listarGruposUazapi(joana)).status, 401);
  assert.equal((await entrar("joana", "senha-da-joana")).cookie, null, "desativada nao loga");

  await rotaConta.PATCH(
    req(`/api/configuracoes/contas/${id}`, admin, { method: "PATCH", body: JSON.stringify({ acao: "ativo", ativo: true }) }),
    { params: Promise.resolve({ id }) },
  );
  assert.equal((await listarGruposUazapi(joana)).status, 401, "cookie antigo continua morto");
  assert.ok((await entrar("joana", "senha-da-joana")).cookie, "reativada loga de novo");
});

test("mudar areas via API vale na proxima requisicao (tirar 'grupos' -> 403 na hora)", async () => {
  const admin = await entrarAdmin();
  const criada = await criarContaViaApi(admin, { nome: "Lia", usuario: "lia", senha: "senha-da-lia", areas: ["grupos", "log"] });
  const id = String((criada.corpo.conta as { id: number }).id);
  const lia = (await entrar("lia", "senha-da-lia")).cookie;
  assert.equal((await listarGruposUazapi(lia)).status, 200);

  const mudar = await json(
    await rotaConta.PATCH(
      req(`/api/configuracoes/contas/${id}`, admin, { method: "PATCH", body: JSON.stringify({ acao: "areas", areas: ["log"] }) }),
      { params: Promise.resolve({ id }) },
    ),
  );
  assert.equal(mudar.status, 200);
  assert.deepEqual(tabela[0].areas, ["log"]);
  assert.equal(tabela[0].sessao_versao, 1, "mudar areas nao precisa derrubar a sessao");

  // Mesmo cookie, proxima requisicao: a API de grupos ja da 403.
  assert.equal((await listarGruposUazapi(lia)).status, 403);
});

test("trocar senha e apagar via API derrubam a sessao na hora", async () => {
  const admin = await entrarAdmin();
  const criada = await criarContaViaApi(admin, { nome: "Mia", usuario: "mia", senha: "senha-da-mia", areas: ["grupos"] });
  const id = String((criada.corpo.conta as { id: number }).id);
  const mia = (await entrar("mia", "senha-da-mia")).cookie;

  const curta = await rotaConta.PATCH(
    req(`/api/configuracoes/contas/${id}`, admin, { method: "PATCH", body: JSON.stringify({ acao: "senha", senha: "curta" }) }),
    { params: Promise.resolve({ id }) },
  );
  assert.equal(curta.status, 400, "minimo de 8 validado no servidor");

  await rotaConta.PATCH(
    req(`/api/configuracoes/contas/${id}`, admin, { method: "PATCH", body: JSON.stringify({ acao: "senha", senha: "nova-senha-mia" }) }),
    { params: Promise.resolve({ id }) },
  );
  assert.equal((await listarGruposUazapi(mia)).status, 401);
  assert.equal((await entrar("mia", "senha-da-mia")).cookie, null);
  const nova = (await entrar("mia", "nova-senha-mia")).cookie;
  assert.equal((await listarGruposUazapi(nova)).status, 200);

  assert.equal((await rotaConta.DELETE(req(`/api/configuracoes/contas/${id}`, admin, { method: "DELETE" }), { params: Promise.resolve({ id }) })).status, 200);
  assert.equal(tabela.length, 0);
  assert.equal((await listarGruposUazapi(nova)).status, 401);
});

test("Configuracoes valida no servidor: usuario duplicado, 'admin', area desconhecida", async () => {
  const admin = await entrarAdmin();
  assert.equal((await criarContaViaApi(admin, { nome: "Nina", usuario: "nina", senha: "senha-da-nina", areas: [] })).status, 201);

  const duplicado = await criarContaViaApi(admin, { nome: "Outra", usuario: "NINA", senha: "senha-da-nina", areas: [] });
  assert.equal(duplicado.status, 409);
  assert.equal(duplicado.corpo.erro, "Esse usuário já existe.");

  assert.equal((await criarContaViaApi(admin, { nome: "Adm", usuario: "admin", senha: "12345678", areas: [] })).status, 400);
  assert.equal((await criarContaViaApi(admin, { nome: "X", usuario: "xis", senha: "12345678", areas: ["configuracoes"] })).status, 400);
  assert.equal((await criarContaViaApi(admin, { nome: "X", usuario: "com espaco", senha: "12345678", areas: [] })).status, 400);

  const lista = await json(await rotaContas.GET(req("/api/configuracoes/contas", admin)));
  assert.equal((lista.corpo.contas as unknown[]).length, 1);
  assert.ok(!JSON.stringify(lista.corpo).includes("scrypt"), "listagem nunca traz hash");
});
