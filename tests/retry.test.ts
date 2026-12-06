import assert from "node:assert/strict";
import { test } from "node:test";

import { comRetry } from "../lib/retry.ts";

/** Espia quantas vezes foi chamada e devolve a proxima resposta da fila. */
function espiao<T>(respostas: T[]) {
  const chamadas: number[] = [];
  return {
    fn: async (): Promise<T> => {
      chamadas.push(Date.now());
      const proxima = respostas.shift();
      if (proxima === undefined) throw new Error("espiao chamado mais vezes do que tinha resposta");
      return proxima;
    },
    chamadas,
  };
}

test("sucesso de primeira: nao espera nem tenta de novo", async () => {
  const { fn, chamadas } = espiao([{ error: null, data: "ok" }]);

  const resultado = await comRetry(fn, [300, 600]);

  assert.deepEqual(resultado, { error: null, data: "ok" });
  assert.equal(chamadas.length, 1);
});

test("falha uma vez, da certo na segunda: para de tentar assim que funciona", async () => {
  const { fn, chamadas } = espiao([
    { error: { message: "timeout" }, data: null },
    { error: null, data: "ok" },
  ]);

  const resultado = await comRetry(fn, [10, 20]);

  assert.deepEqual(resultado, { error: null, data: "ok" });
  assert.equal(chamadas.length, 2, "nao pode chamar uma terceira vez depois de dar certo");
});

test("esgota as tentativas e devolve o ultimo erro", async () => {
  const { fn, chamadas } = espiao([
    { error: { message: "falha 1" }, data: null },
    { error: { message: "falha 2" }, data: null },
    { error: { message: "falha 3" }, data: null },
  ]);

  const resultado = await comRetry(fn, [10, 20]);

  assert.deepEqual(resultado, { error: { message: "falha 3" }, data: null });
  assert.equal(chamadas.length, 3, "tentativa inicial + 2 retries = 3 chamadas");
});

test("respeita os atrasos passados (nao e um loop instantaneo)", async () => {
  const { fn, chamadas } = espiao([
    { error: { message: "falha" }, data: null },
    { error: { message: "falha" }, data: null },
    { error: null, data: "ok" },
  ]);

  await comRetry(fn, [50, 100]);

  assert.equal(chamadas.length, 3);
  // Limite frouxo de proposito, so para nao ficar flaky num CI mais lento.
  assert.ok(chamadas[1] - chamadas[0] >= 40, "deveria esperar ~50ms antes da 2a tentativa");
  assert.ok(chamadas[2] - chamadas[1] >= 90, "deveria esperar ~100ms antes da 3a tentativa");
});

test("sem atrasos configurados (lista vazia): so a tentativa inicial", async () => {
  const { fn, chamadas } = espiao([{ error: { message: "falha" }, data: null }]);

  const resultado = await comRetry(fn, []);

  assert.deepEqual(resultado, { error: { message: "falha" }, data: null });
  assert.equal(chamadas.length, 1);
});

test("usa [300, 600] quando nenhum atraso e passado (assinatura sem 2o argumento)", async () => {
  const { fn, chamadas } = espiao([
    { error: { message: "falha" }, data: null },
    { error: null, data: "ok" },
  ]);

  const inicio = Date.now();
  const resultado = await comRetry(fn);
  const decorrido = Date.now() - inicio;

  assert.deepEqual(resultado, { error: null, data: "ok" });
  assert.equal(chamadas.length, 2);
  assert.ok(decorrido >= 280, `esperava pelo menos ~300ms de atraso padrao, levou ${decorrido}ms`);
});
