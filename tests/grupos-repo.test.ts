/**
 * Teste de integração do acesso a `wa_grupos_monitorados`.
 *
 * Sobe um PostgREST de mentira e verifica o que o supabase-js realmente envia:
 * método, caminho, filtro e corpo. É o que pega erro de coluna ou de `onConflict`,
 * que um mock de objeto não pegaria.
 */

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";

type Requisicao = {
  metodo: string;
  caminho: string;
  query: URLSearchParams;
  prefer: string | undefined;
  corpo: unknown;
};

const recebidas: Requisicao[] = [];
let servidor: http.Server;
let repo: typeof import("../lib/grupos-repo.ts");

/**
 * Respostas para o GET de `jidsMonitorados`, consumidas na ordem (uma por
 * requisicao); esgotada a fila, cai no padrao de sucesso com lista vazia. E o que
 * permite simular "falhou uma vez, deu certo na segunda" sem tocar rede de verdade.
 */
type RespostaFila = { status: number; corpo: unknown };
let filaRespostasGrupos: RespostaFila[] = [];

before(async () => {
  servidor = http.createServer((req, res) => {
    let bruto = "";
    req.on("data", (pedaco) => (bruto += pedaco));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      recebidas.push({
        metodo: req.method ?? "",
        caminho: url.pathname,
        query: url.searchParams,
        prefer: req.headers.prefer as string | undefined,
        corpo: bruto ? JSON.parse(bruto) : null,
      });

      // So o GET de `jidsMonitorados` precisa de resposta controlavel por teste;
      // os outros (upsert/delete) continuam com o 201 [] de sempre.
      if (req.method === "GET" && url.pathname === "/rest/v1/wa_grupos_monitorados") {
        const proxima = filaRespostasGrupos.shift() ?? { status: 200, corpo: [] };
        res.writeHead(proxima.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(proxima.corpo));
        return;
      }

      res.writeHead(201, { "Content-Type": "application/json" });
      res.end("[]");
    });
  });

  await new Promise<void>((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const porta = (servidor.address() as { port: number }).port;

  process.env.SUPABASE_URL = `http://127.0.0.1:${porta}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";

  // Import depois das env vars: o client é criado na primeira chamada.
  repo = await import("../lib/grupos-repo.ts");
});

after(() => {
  servidor.close();
});

test("monitorarGrupo faz upsert com onConflict em group_jid", async () => {
  recebidas.length = 0;
  const resultado = await repo.monitorarGrupo("120363111@g.us", "Meu Grupo");

  assert.deepEqual(resultado, { ok: true });
  assert.equal(recebidas.length, 1);

  const req = recebidas[0];
  assert.equal(req.metodo, "POST");
  assert.equal(req.caminho, "/rest/v1/wa_grupos_monitorados");
  assert.deepEqual(req.corpo, { group_jid: "120363111@g.us", nome: "Meu Grupo" });
  // É o que transforma o insert em upsert; sem isso, marcar de novo daria 23505.
  assert.match(req.prefer ?? "", /merge-duplicates/);
  assert.equal(req.query.get("on_conflict"), "group_jid");
});

test("monitorarGrupo grava nome nulo quando o grupo não tem nome", async () => {
  recebidas.length = 0;
  await repo.monitorarGrupo("120363222@g.us", null);

  assert.deepEqual(recebidas[0].corpo, { group_jid: "120363222@g.us", nome: null });
});

test("desmonitorarGrupo apaga filtrando por group_jid, não por id", async () => {
  recebidas.length = 0;
  const resultado = await repo.desmonitorarGrupo("120363111@g.us");

  assert.deepEqual(resultado, { ok: true });
  assert.equal(recebidas.length, 1);

  const req = recebidas[0];
  assert.equal(req.metodo, "DELETE");
  assert.equal(req.caminho, "/rest/v1/wa_grupos_monitorados");
  assert.equal(req.query.get("group_jid"), "eq.120363111@g.us");
});

test("monitorarGrupos manda os grupos em um upsert so, nao um por grupo", async () => {
  recebidas.length = 0;
  const resultado = await repo.monitorarGrupos([
    { jid: "120363111@g.us", nome: "Um" },
    { jid: "120363222@g.us", nome: null },
  ]);

  assert.deepEqual(resultado, { ok: true });
  // O ponto do lote: 91 grupos = 1 requisicao, nao 91.
  assert.equal(recebidas.length, 1);

  const req = recebidas[0];
  assert.equal(req.metodo, "POST");
  assert.deepEqual(req.corpo, [
    { group_jid: "120363111@g.us", nome: "Um" },
    { group_jid: "120363222@g.us", nome: null },
  ]);
  assert.match(req.prefer ?? "", /merge-duplicates/);
  assert.equal(req.query.get("on_conflict"), "group_jid");
});

test("desmonitorarGrupos apaga com filtro in sobre group_jid", async () => {
  recebidas.length = 0;
  const resultado = await repo.desmonitorarGrupos(["120363111@g.us", "120363222@g.us"]);

  assert.deepEqual(resultado, { ok: true });
  assert.equal(recebidas.length, 1);

  const req = recebidas[0];
  assert.equal(req.metodo, "DELETE");
  assert.equal(req.query.get("group_jid"), "in.(120363111@g.us,120363222@g.us)");
});

test("lote vazio nao chama o banco", async () => {
  recebidas.length = 0;
  assert.deepEqual(await repo.monitorarGrupos([]), { ok: true });
  assert.deepEqual(await repo.desmonitorarGrupos([]), { ok: true });
  assert.equal(recebidas.length, 0);
});

/* ------------------------------------------------------- jidsMonitorados (cache) */

function requisicoesDeGrupos(): Requisicao[] {
  return recebidas.filter((r) => r.metodo === "GET" && r.caminho === "/rest/v1/wa_grupos_monitorados");
}

test("jidsMonitorados busca a lista e devolve um Set com os JIDs", async () => {
  repo._resetCacheJidsParaTeste();
  recebidas.length = 0;
  filaRespostasGrupos = [{ status: 200, corpo: [{ group_jid: "A@g.us" }, { group_jid: "B@g.us" }] }];

  const resultado = await repo.jidsMonitorados();

  assert.deepEqual(resultado, { ok: true, jids: new Set(["A@g.us", "B@g.us"]) });
  assert.equal(requisicoesDeGrupos().length, 1);
});

test("jidsMonitorados cacheia por 60s - segunda chamada nao bate no servidor", async () => {
  repo._resetCacheJidsParaTeste();
  recebidas.length = 0;
  filaRespostasGrupos = [{ status: 200, corpo: [{ group_jid: "A@g.us" }] }];

  const primeira = await repo.jidsMonitorados();
  assert.equal(requisicoesDeGrupos().length, 1);

  // Nada muda a fila nem o servidor: se a segunda chamada tentasse consultar de
  // novo, cairia no padrao (lista vazia) e o teste pegaria a diferenca.
  const segunda = await repo.jidsMonitorados();

  assert.deepEqual(segunda, primeira);
  assert.equal(requisicoesDeGrupos().length, 1, "a segunda chamada devia reaproveitar o cache");
});

test("jidsMonitorados tenta de novo em falha passageira e da certo na segunda tentativa", async () => {
  repo._resetCacheJidsParaTeste();
  recebidas.length = 0;
  filaRespostasGrupos = [
    { status: 500, corpo: { message: "erro passageiro simulado" } },
    { status: 200, corpo: [{ group_jid: "C@g.us" }] },
  ];

  const resultado = await repo.jidsMonitorados();

  assert.deepEqual(resultado, { ok: true, jids: new Set(["C@g.us"]) });
  // Uma falhou, a proxima (o retry) deu certo - duas idas ao servidor, nao uma.
  assert.equal(requisicoesDeGrupos().length, 2);
});

test("jidsMonitorados desiste depois de esgotar as tentativas (1 + 2 retries)", async () => {
  repo._resetCacheJidsParaTeste();
  recebidas.length = 0;
  filaRespostasGrupos = [
    { status: 500, corpo: { message: "falha 1" } },
    { status: 500, corpo: { message: "falha 2" } },
    { status: 500, corpo: { message: "falha 3" } },
  ];

  const inicio = Date.now();
  const resultado = await repo.jidsMonitorados();
  const decorrido = Date.now() - inicio;

  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.match(resultado.erro, /falha 3/);

  // Tentativa inicial + 2 retries = 3 idas ao servidor.
  assert.equal(requisicoesDeGrupos().length, 3);
  // Os atrasos (300ms, 600ms) realmente aconteceram - nao e um loop instantaneo.
  // Limite frouxo de proposito, so para nao ficar flaky num CI mais lento.
  assert.ok(decorrido >= 850, `esperava pelo menos ~900ms de atraso, levou ${decorrido}ms`);
});
