import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizarNome, validarGroupJid, validarNumero } from "../lib/validacao.ts";

test("aceita JID de grupo valido", () => {
  const r = validarGroupJid("  120363308883996631@g.us  ");
  assert.deepEqual(r, { ok: true, valor: "120363308883996631@g.us" });
});

test("aceita JID de grupo legado com hifen", () => {
  assert.equal(validarGroupJid("5521987654321-1600000000@g.us").ok, true);
});

test("recusa JID de conversa individual", () => {
  const r = validarGroupJid("5521987654321@s.whatsapp.net");
  assert.equal(r.ok, false);
});

test("recusa JID vazio e com lixo", () => {
  assert.equal(validarGroupJid("").ok, false);
  assert.equal(validarGroupJid("meu grupo@g.us").ok, false);
});

test("numero e normalizado antes de validar", () => {
  assert.deepEqual(validarNumero("+55 (21) 98765-4321"), { ok: true, valor: "5521987654321" });
});

test("recusa numero curto demais ou vazio", () => {
  assert.equal(validarNumero("").ok, false);
  assert.equal(validarNumero("987654321").ok, false);
  assert.equal(validarNumero("1".repeat(16)).ok, false);
});

test("nome vazio vira null", () => {
  assert.equal(normalizarNome("   "), null);
  assert.equal(normalizarNome(" Fulano "), "Fulano");
});
