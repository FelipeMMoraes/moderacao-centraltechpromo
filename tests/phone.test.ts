import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizarNumero, variantesNumero } from "../lib/phone.ts";

test("normalizarNumero mantem so digitos", () => {
  assert.equal(normalizarNumero("+55 (21) 98765-4321"), "5521987654321");
});

test("celular brasileiro e checado com e sem o nono digito", () => {
  assert.deepEqual(variantesNumero("5521987654321"), ["5521987654321", "552187654321"]);
  assert.deepEqual(variantesNumero("552187654321"), ["552187654321", "5521987654321"]);
});

test("numero estrangeiro nao ganha variante", () => {
  assert.deepEqual(variantesNumero("14155552671"), ["14155552671"]);
});

test("entrada vazia devolve lista vazia", () => {
  assert.deepEqual(variantesNumero(""), []);
});
