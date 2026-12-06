/**
 * Mapa area -> paginas/APIs (lib/areas.ts) e varredura estatica que garante que
 * NENHUMA pagina, rota de API ou server action ficou sem a checagem no servidor.
 * Esconder item de menu e cosmetico; isto aqui e o que pega rota nova esquecida.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AREAS,
  areasDoMenu,
  areasEfetivas,
  DEFINICOES_AREAS,
  normalizarAreas,
  podeAcessar,
  regraDaRota,
  rotaInicial,
  type Area,
  type Identidade,
} from "../lib/areas.ts";
import {
  lerIdConta,
  validarAlteracao,
  validarNovaConta,
  validarUsuario,
} from "../lib/contas-validacao.ts";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ADMIN: Identidade = { tipo: "admin", nome: "Administrador", usuario: "admin" };
function conta(areas: Area[]): Identidade {
  return { tipo: "conta", id: 1, nome: "Fulano", usuario: "fulano", areas };
}

/* ------------------------------------------------------------ mapa de areas */

test("as 3 areas existem, nesta ordem (ordem do menu)", () => {
  assert.deepEqual([...AREAS], ["grupos", "numeros", "log"]);
});

test("cada area mapeia para as suas paginas e as suas rotas de API", () => {
  const esperado: Record<string, { paginas: string[]; apis: string[] }> = {
    grupos: { paginas: ["/grupos"], apis: ["/api/uazapi/groups"] },
    numeros: { paginas: ["/numeros"], apis: [] },
    log: { paginas: ["/log"], apis: [] },
  };
  for (const area of AREAS) {
    assert.deepEqual(
      { paginas: DEFINICOES_AREAS[area].paginas, apis: DEFINICOES_AREAS[area].apis },
      esperado[area],
      area,
    );
  }
});

test("regraDaRota: publicas, admin, areas e rota desconhecida (falha fechada)", () => {
  for (const publica of ["/login", "/api/auth/login", "/api/webhook/uazapi", "/api/cron/alertas"]) {
    assert.equal(regraDaRota(publica).tipo, "publica", publica);
  }
  assert.equal(regraDaRota("/configuracoes").tipo, "admin");
  assert.equal(regraDaRota("/api/configuracoes/contas/3").tipo, "admin");
  assert.equal(regraDaRota("/").tipo, "logado");
  assert.deepEqual(regraDaRota("/grupos/"), { tipo: "areas", areas: ["grupos"] });
  assert.deepEqual(regraDaRota("/log?x=1"), { tipo: "areas", areas: ["log"] });
  assert.deepEqual(regraDaRota("/api/uazapi/groups?force=1"), { tipo: "areas", areas: ["grupos"] });
  // Prefixo de SEGMENTO, nao de texto: /api/uazapi/groupsX nao e da area grupos.
  assert.equal(regraDaRota("/api/uazapi/groupsX").tipo, "desconhecida");
  assert.equal(regraDaRota("/rota-nova").tipo, "desconhecida");
  assert.equal(regraDaRota("/api/rota-nova").tipo, "desconhecida");
});

test("podeAcessar: conta so entra nas suas areas; admin em tudo; desconhecida so admin", () => {
  const grupos = conta(["grupos"]);
  assert.equal(podeAcessar(grupos, "/grupos"), true);
  assert.equal(podeAcessar(grupos, "/api/uazapi/groups"), true);
  assert.equal(podeAcessar(grupos, "/log"), false);
  assert.equal(podeAcessar(grupos, "/numeros"), false);
  assert.equal(podeAcessar(grupos, "/configuracoes"), false);
  assert.equal(podeAcessar(grupos, "/api/configuracoes/contas"), false);
  assert.equal(podeAcessar(grupos, "/rota-nova"), false);
  assert.equal(podeAcessar(grupos, "/"), true);

  const log = conta(["log"]);
  assert.equal(podeAcessar(log, "/log"), true);
  assert.equal(podeAcessar(log, "/api/uazapi/groups"), false);

  for (const caminho of ["/grupos", "/numeros", "/log", "/configuracoes", "/api/configuracoes/contas", "/rota-nova"]) {
    assert.equal(podeAcessar(ADMIN, caminho), true, caminho);
  }
});

test("areasEfetivas descarta chave desconhecida gravada no banco (nunca vira permissao)", () => {
  const legada = { tipo: "conta", id: 1, nome: "X", usuario: "x", areas: ["log", "area_removida"] } as unknown as Identidade;
  assert.deepEqual(Array.from(areasEfetivas(legada)), ["log"]);
  assert.equal(podeAcessar(legada, "/log"), true);
  assert.deepEqual(Array.from(areasEfetivas(ADMIN)), [...AREAS]);
});

test("menu e destino inicial: so as areas da conta; uma area so -> direto nela", () => {
  assert.deepEqual(areasDoMenu(conta(["log", "grupos"])), ["grupos", "log"]);
  assert.deepEqual(areasDoMenu(ADMIN), [...AREAS], "admin ve tudo");

  assert.equal(rotaInicial(conta(["numeros"])), "/numeros");
  assert.equal(rotaInicial(conta(["log", "numeros"])), "/numeros");
  assert.equal(rotaInicial(conta([])), null);
  assert.equal(rotaInicial(ADMIN), "/log");
});

test("normalizarAreas: valida no servidor, tira repetida e ordena como o menu", () => {
  assert.deepEqual(normalizarAreas(["log", "grupos", "grupos"]), ["grupos", "log"]);
  assert.deepEqual(normalizarAreas([]), []);
  assert.throws(() => normalizarAreas(["configuracoes"]), /desconhecida/);
  assert.throws(() => normalizarAreas("grupos"), /inválidas/);
});

/* --------------------------------------------------- validacao de contas */

test("usuario: minusculas, sem espaco, unico formato aceito; 'admin' reservado", () => {
  assert.deepEqual(validarUsuario("  Joao.Silva "), { ok: true, valor: "joao.silva" });
  for (const ruim of ["jo", "joao silva", "joão", "admin", " ADMIN ", "a".repeat(33), 5]) {
    assert.equal(validarUsuario(ruim).ok, false, String(ruim));
  }
});

test("nova conta e alteracao validam tudo no servidor", () => {
  const ok = validarNovaConta({ nome: " Ana  Lima ", usuario: "ana", senha: "12345678", areas: ["log"] });
  assert.deepEqual(ok, { ok: true, valor: { nome: "Ana Lima", usuario: "ana", senha: "12345678", areas: ["log"] } });
  assert.equal(validarNovaConta({ nome: "Ana", usuario: "ana", senha: "1234567", areas: [] }).ok, false);
  assert.equal(validarNovaConta({ nome: "Ana", usuario: "ana", senha: "12345678", areas: ["root"] }).ok, false);
  assert.equal(validarNovaConta(null).ok, false);

  assert.deepEqual(validarAlteracao({ acao: "ativo", ativo: false }), { ok: true, valor: { acao: "ativo", ativo: false } });
  assert.equal(validarAlteracao({ acao: "ativo", ativo: "false" }).ok, false);
  assert.equal(validarAlteracao({ acao: "senha", senha: "curta" }).ok, false);
  assert.equal(validarAlteracao({ acao: "apagar_tudo" }).ok, false);

  assert.equal(lerIdConta("12"), 12);
  for (const ruim of ["0", "-1", "1e3", "abc", "", "99999999999999999999"]) assert.equal(lerIdConta(ruim), null, ruim);
});

/* ------------------------------------------- varredura estatica do codigo */

function arquivos(dir: string, nome: string): string[] {
  const saida: string[] = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) saida.push(...arquivos(completo, nome));
    else if (entrada.name === nome) saida.push(completo);
  }
  return saida;
}

/** app/(painel)/grupos/page.tsx -> "/grupos"; app/api/x/[id]/route.ts -> "/api/x/1". */
function rotaDoArquivo(arquivo: string): string {
  const relativo = path.relative(path.join(RAIZ, "app"), path.dirname(arquivo)).split(path.sep);
  const segmentos = relativo.filter((s) => !/^\(.*\)$/.test(s)).map((s) => (/^\[.*\]$/.test(s) ? "1" : s));
  return "/" + segmentos.filter(Boolean).join("/");
}

test("toda pagina do painel chama protegerPagina com a PROPRIA rota, e a rota tem regra", () => {
  const paginas = arquivos(path.join(RAIZ, "app"), "page.tsx").filter((f) => !f.includes(`${path.sep}login${path.sep}`));
  assert.ok(paginas.length >= 5, `achou so ${paginas.length} paginas`);
  for (const arquivo of paginas) {
    const rota = rotaDoArquivo(arquivo);
    const codigo = fs.readFileSync(arquivo, "utf8");
    assert.ok(codigo.includes(`protegerPagina("${rota}")`), `${rota}: falta await protegerPagina("${rota}")`);
    assert.notEqual(regraDaRota(rota).tipo, "desconhecida", `${rota}: fora do mapa de areas`);
  }
});

test("toda rota de API nao publica chama protegerApi em cada handler; as publicas continuam sem", () => {
  const rotas = arquivos(path.join(RAIZ, "app", "api"), "route.ts");
  let protegidas = 0;
  for (const arquivo of rotas) {
    const rota = rotaDoArquivo(arquivo);
    const codigo = fs.readFileSync(arquivo, "utf8").replace(/\r\n/g, "\n");
    const handlers = codigo.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
    const chamadas = codigo.match(/await protegerApi\(request\);\n\s*if \(!acesso\.ok\) return acesso\.resposta;/g) ?? [];

    if (regraDaRota(rota).tipo === "publica") {
      assert.equal(chamadas.length, 0, `${rota}: rota com segredo proprio nao deve mudar`);
      continue;
    }
    assert.notEqual(regraDaRota(rota).tipo, "desconhecida", `${rota}: fora do mapa de areas`);
    assert.ok(handlers.length > 0, `${rota}: sem handler`);
    assert.equal(chamadas.length, handlers.length, `${rota}: ${handlers.length} handler(s), ${chamadas.length} protegerApi`);
    protegidas++;
  }
  assert.ok(protegidas >= 3, `so ${protegidas} rotas protegidas`);
});

test("toda server action exportada chama verificarAcao antes de qualquer coisa", () => {
  const codigo = fs.readFileSync(path.join(RAIZ, "app", "actions.ts"), "utf8").replace(/\r\n/g, "\n");
  const actions = Array.from(codigo.matchAll(/export async function (\w+)\([\s\S]*?\{\n([^\n]*)\n/g));
  assert.ok(actions.length >= 6);
  for (const [, nome, primeiraLinha] of actions) {
    assert.match(primeiraLinha, /const acesso = await verificarAcao\("(grupos|numeros)"\);/, nome);
  }
});

test("o middleware continua deixando de fora exatamente as rotas com segredo proprio", () => {
  const codigo = fs.readFileSync(path.join(RAIZ, "middleware.ts"), "utf8");
  assert.ok(codigo.includes("/((?!login|api/auth|api/webhook|api/cron|_next/static|_next/image|favicon.ico|logo.png).*)"));
  assert.ok(!fs.existsSync(path.join(RAIZ, "lib", "auth.ts")), "login de senha unica removido");
});
