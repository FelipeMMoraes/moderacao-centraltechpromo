/**
 * Testes do agrupamento por janela, usado pelo card do /log.
 *
 * O caso mais importante e o penultimo: uma unica moderacao ja grava DUAS linhas no
 * log, entao "2+ linhas na janela" sozinho transformaria todo evento comum em card.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { agruparPorRajada, JANELA_MS } from "../lib/rajadas.ts";

const BASE = Date.parse("2026-08-26T14:32:00.000Z");

/** Linha de log minima: `t` em segundos a partir de BASE (negativo = mais antigo). */
function linha(id: number, grupo: string, t: number) {
  return { id, group_jid: grupo, criado_em: new Date(BASE + t * 1000).toISOString() };
}

test("linhas isoladas continuam uma por evento", () => {
  const blocos = agruparPorRajada([linha(1, "a@g.us", 0), linha(2, "b@g.us", -300)]);

  assert.deepEqual(
    blocos.map((b) => b.tipo),
    ["linha", "linha"],
  );
});

test("2+ grupos dentro da janela viram um card de rajada", () => {
  const blocos = agruparPorRajada([
    linha(1, "a@g.us", 0),
    linha(2, "b@g.us", -5),
    linha(3, "c@g.us", -9),
  ]);

  assert.equal(blocos.length, 1);
  assert.equal(blocos[0].tipo, "rajada");
  assert.equal(blocos[0].tipo === "rajada" && blocos[0].grupos, 3);
  assert.equal(blocos[0].tipo === "rajada" && blocos[0].itens.length, 3);
});

test("as duas linhas de UMA moderacao nao viram rajada", () => {
  // mensagem_apagada + participante_removido: mesmo grupo, milissegundos de diferenca.
  const blocos = agruparPorRajada([linha(1, "a@g.us", 0), linha(2, "a@g.us", 0)]);

  assert.deepEqual(
    blocos.map((b) => b.tipo),
    ["linha", "linha"],
  );
});

test("mesmo grupo repetido muitas vezes na janela tambem nao vira rajada", () => {
  const blocos = agruparPorRajada([
    linha(1, "a@g.us", 0),
    linha(2, "a@g.us", -2),
    linha(3, "a@g.us", -4),
  ]);

  assert.equal(blocos.length, 3);
  assert.ok(blocos.every((b) => b.tipo === "linha"));
});

test("o intervalo encadeia: A-B e B-C dentro da janela juntam A, B e C", () => {
  const segundos = JANELA_MS / 1000;
  const blocos = agruparPorRajada([
    linha(1, "a@g.us", 0),
    linha(2, "b@g.us", -segundos),
    linha(3, "c@g.us", -segundos * 2),
  ]);

  assert.equal(blocos.length, 1);
  assert.equal(blocos[0].tipo === "rajada" && blocos[0].itens.length, 3);
});

test("um intervalo maior que a janela parte a rajada em duas", () => {
  const blocos = agruparPorRajada([
    linha(1, "a@g.us", 0),
    linha(2, "b@g.us", -10),
    linha(3, "c@g.us", -200),
    linha(4, "d@g.us", -205),
  ]);

  assert.equal(blocos.length, 2);
  assert.ok(blocos.every((b) => b.tipo === "rajada"));
});

test("a ordem recebida e preservada - o /log continua cronologico", () => {
  const blocos = agruparPorRajada([
    linha(1, "a@g.us", 0),
    linha(2, "b@g.us", -600),
    linha(3, "c@g.us", -605),
  ]);

  assert.deepEqual(
    blocos.map((b) => b.tipo),
    ["linha", "rajada"],
  );
});

test("lista vazia nao explode", () => {
  assert.deepEqual(agruparPorRajada([]), []);
});
