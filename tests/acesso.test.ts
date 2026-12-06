/**
 * Nucleo de login e acesso (lib/login.ts + lib/acesso.ts) com um "banco" em
 * memoria: login do admin e de conta comum, conta desativada, bloqueio por area,
 * /configuracoes negado a nao-admin e o EFEITO IMEDIATO de desativar, apagar,
 * trocar senha e mudar areas (sem esperar o cookie vencer).
 */

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { decidirAcesso, decidirAcessoArea, resolverIdentidade, type DepsAcesso } from "../lib/acesso.ts";
import type { Area } from "../lib/areas.ts";
import type { ContaComHash } from "../lib/contas.ts";
import { autenticar, ERRO_LOGIN, type DepsLogin } from "../lib/login.ts";
import { gerarHashSenha } from "../lib/senha.ts";
import { assinarSessao } from "../lib/sessao.ts";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres!!";
const SENHA_ADMIN = "senha-do-admin-123";

let banco: Map<number, ContaComHash>;
let leituras: number;

async function novaConta(id: number, usuario: string, senha: string, areas: Area[], ativo = true): Promise<ContaComHash> {
  const conta: ContaComHash = {
    id,
    nome: usuario.toUpperCase(),
    usuario,
    areas,
    ativo,
    sessao_versao: 1,
    ultimo_login: null,
    criado_em: "2026-12-01T00:00:00Z",
    senha_hash: await gerarHashSenha(senha),
  };
  banco.set(id, conta);
  return conta;
}

const depsLogin = (): DepsLogin => ({
  senhaAdmin: SENHA_ADMIN,
  buscarContaPorUsuario: async (usuario) => Array.from(banco.values()).find((c) => c.usuario === usuario) ?? null,
});

const depsAcesso = (): DepsAcesso => ({
  segredo: SEGREDO,
  buscarContaPorId: async (id) => {
    leituras++;
    const conta = banco.get(id);
    return conta ? { ...conta, areas: [...conta.areas] } : null;
  },
});

/** Faz login de verdade e devolve o token do cookie. */
async function logar(usuario: string, senha: string): Promise<string> {
  const resultado = await autenticar(usuario, senha, depsLogin());
  assert.ok(resultado.ok, `login de ${usuario} deveria passar`);
  return assinarSessao(resultado.sessao, SEGREDO);
}

beforeEach(async () => {
  banco = new Map();
  leituras = 0;
  await novaConta(1, "ana", "senha-da-ana", ["grupos"]);
  await novaConta(2, "bruno", "senha-do-bruno", ["grupos", "log"], false);
});

/* ------------------------------------------------------------------- login */

test("login admin: usuario 'admin' + ADMIN_PANEL_PASSWORD (env), fora do banco", async () => {
  const ok = await autenticar(" Admin ", SENHA_ADMIN, depsLogin());
  assert.ok(ok.ok);
  assert.equal(ok.identidade.tipo, "admin");
  assert.deepEqual(ok.sessao, { conta: "admin", versao: 0 });

  assert.deepEqual(await autenticar("admin", "errada", depsLogin()), { ok: false });
  assert.deepEqual(await autenticar("admin", "", depsLogin()), { ok: false });
  // Sem ADMIN_PANEL_PASSWORD configurada ninguem vira admin - nem com senha vazia.
  assert.deepEqual(await autenticar("admin", "", { ...depsLogin(), senhaAdmin: undefined }), { ok: false });
  assert.deepEqual(await autenticar("admin", "", { ...depsLogin(), senhaAdmin: "" }), { ok: false });
});

test("login de conta comum: confere o hash e devolve id + versao da sessao", async () => {
  const ok = await autenticar("ANA", "senha-da-ana", depsLogin());
  assert.ok(ok.ok);
  assert.deepEqual(ok.identidade, { tipo: "conta", id: 1, nome: "ANA", usuario: "ana", areas: ["grupos"] });
  assert.deepEqual(ok.sessao, { conta: 1, versao: 1 });

  assert.deepEqual(await autenticar("ana", "senha-errada", depsLogin()), { ok: false });
  assert.deepEqual(await autenticar("ninguem", "senha-da-ana", depsLogin()), { ok: false });
  assert.deepEqual(await autenticar("", "", depsLogin()), { ok: false });
});

test("conta desativada nao loga, mesmo com a senha certa - e a resposta e identica a senha errada", async () => {
  const desativada = await autenticar("bruno", "senha-do-bruno", depsLogin());
  const errada = await autenticar("ana", "senha-errada", depsLogin());
  const inexistente = await autenticar("zeca", "qualquer-coisa", depsLogin());
  assert.deepEqual(desativada, { ok: false });
  assert.deepEqual(desativada, errada);
  assert.deepEqual(desativada, inexistente);
  assert.equal(ERRO_LOGIN, "Usuário ou senha inválidos.");
});

/* ----------------------------------------------------------------- acesso */

test("sem cookie, cookie adulterado ou SESSION_SECRET ausente -> nunca libera", async () => {
  assert.equal((await decidirAcesso(undefined, "/grupos", depsAcesso())).ok, false);
  assert.deepEqual(await decidirAcesso("lixo.lixo", "/grupos", depsAcesso()), {
    ok: false,
    status: 401,
    erro: (await decidirAcesso(undefined, "/grupos", depsAcesso()) as { erro: string }).erro,
  });
  const token = await logar("ana", "senha-da-ana");
  const semSegredo = await decidirAcesso(token, "/grupos", { ...depsAcesso(), segredo: "" });
  assert.equal(semSegredo.ok, false);
  assert.equal((semSegredo as { status: number }).status, 503);
});

test("conta comum: entra nas suas areas (pagina e API), 403 no resto", async () => {
  const token = await logar("ana", "senha-da-ana");
  assert.ok((await decidirAcesso(token, "/grupos", depsAcesso())).ok);
  assert.ok((await decidirAcesso(token, "/api/uazapi/groups", depsAcesso())).ok);

  for (const caminho of ["/log", "/numeros", "/api/rota-nova", "/rota-nova"]) {
    const negado = await decidirAcesso(token, caminho, depsAcesso());
    assert.equal(negado.ok, false, caminho);
    assert.equal((negado as { status: number }).status, 403, caminho);
  }
  assert.equal((await decidirAcessoArea(token, "numeros", depsAcesso())).ok, false, "server action de outra area");
  assert.ok((await decidirAcessoArea(token, "grupos", depsAcesso())).ok);
});

test("/configuracoes e /api/configuracoes: negado a qualquer conta do banco, liberado ao admin", async () => {
  await novaConta(3, "todas", "senha-de-todas", ["grupos", "numeros", "log"]);
  const tokenConta = await logar("todas", "senha-de-todas");
  for (const caminho of ["/configuracoes", "/api/configuracoes/contas", "/api/configuracoes/contas/1"]) {
    const negado = await decidirAcesso(tokenConta, caminho, depsAcesso());
    assert.equal((negado as { status: number }).status, 403, caminho);
  }

  const tokenAdmin = await logar("admin", SENHA_ADMIN);
  for (const caminho of ["/configuracoes", "/api/configuracoes/contas", "/grupos", "/api/uazapi/groups", "/rota-nova"]) {
    assert.ok((await decidirAcesso(tokenAdmin, caminho, depsAcesso())).ok, caminho);
  }
  assert.equal(leituras > 0, true);
});

/* ---------------------------------------------------------- efeito imediato */

test("desativar derruba a sessao na proxima requisicao (sem esperar o cookie vencer)", async () => {
  const token = await logar("ana", "senha-da-ana");
  assert.ok((await decidirAcesso(token, "/grupos", depsAcesso())).ok);

  // O que a API de Configuracoes faz ao desativar: ativo=false e versao+1.
  const ana = banco.get(1)!;
  banco.set(1, { ...ana, ativo: false, sessao_versao: ana.sessao_versao + 1 });

  const depois = await decidirAcesso(token, "/grupos", depsAcesso());
  assert.equal((depois as { status: number }).status, 401);

  // Reativar NAO ressuscita a sessao antiga (a versao subiu) - precisa logar de novo.
  banco.set(1, { ...banco.get(1)!, ativo: true });
  assert.equal((await decidirAcesso(token, "/grupos", depsAcesso())).ok, false);
  const novo = await logar("ana", "senha-da-ana");
  assert.ok((await decidirAcesso(novo, "/grupos", depsAcesso())).ok);
});

test("desativar so com ativo=false (sem subir versao) tambem ja bloqueia", async () => {
  const token = await logar("ana", "senha-da-ana");
  banco.set(1, { ...banco.get(1)!, ativo: false });
  assert.equal(await resolverIdentidade(token, depsAcesso()), null);
});

test("mudar areas vale na proxima requisicao: tirou -> 403, deu -> liberado", async () => {
  const token = await logar("ana", "senha-da-ana");
  assert.ok((await decidirAcesso(token, "/api/uazapi/groups", depsAcesso())).ok);
  assert.equal((await decidirAcesso(token, "/log", depsAcesso())).ok, false);

  banco.set(1, { ...banco.get(1)!, areas: ["log"] });

  assert.equal(((await decidirAcesso(token, "/api/uazapi/groups", depsAcesso())) as { status: number }).status, 403);
  assert.ok((await decidirAcesso(token, "/log", depsAcesso())).ok);
});

test("trocar senha (versao+1) e apagar a conta derrubam a sessao na hora", async () => {
  const token = await logar("ana", "senha-da-ana");
  banco.set(1, { ...banco.get(1)!, senha_hash: await gerarHashSenha("nova-senha-ana"), sessao_versao: 2 });
  assert.equal(((await decidirAcesso(token, "/grupos", depsAcesso())) as { status: number }).status, 401);
  assert.deepEqual(await autenticar("ana", "senha-da-ana", depsLogin()), { ok: false }, "senha antiga nao entra mais");

  const novo = await logar("ana", "nova-senha-ana");
  assert.ok((await decidirAcesso(novo, "/grupos", depsAcesso())).ok);
  banco.delete(1);
  assert.equal(((await decidirAcesso(novo, "/grupos", depsAcesso())) as { status: number }).status, 401);
});

test("banco fora do ar -> 503 (falha fechada, nunca libera)", async () => {
  const token = await logar("ana", "senha-da-ana");
  const decisao = await decidirAcesso(token, "/grupos", {
    segredo: SEGREDO,
    buscarContaPorId: async () => {
      throw new Error("supabase fora");
    },
  });
  assert.equal((decisao as { status: number }).status, 503);
});
