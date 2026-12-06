/**
 * Hash de senha das contas do painel (lib/senha.ts): scrypt com salt por usuario,
 * verificacao em tempo constante, minimo de 8 caracteres.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { gerarHashSenha, hashParaUsuarioInexistente, SENHA_MINIMO, validarNovaSenha, verificarSenha } from "../lib/senha.ts";

test("gerarHashSenha grava scrypt com parametros, salt e hash - nunca a senha", async () => {
  const hash = await gerarHashSenha("senha-forte-123");
  const partes = hash.split("$");
  assert.equal(partes.length, 6);
  assert.deepEqual(partes.slice(0, 4), ["scrypt", "15", "8", "1"]);
  assert.ok(Buffer.from(partes[4], "base64url").length === 16, "salt de 16 bytes");
  assert.ok(Buffer.from(partes[5], "base64url").length === 64, "hash de 64 bytes");
  assert.ok(!hash.includes("senha-forte-123"));
});

test("verificarSenha aceita a senha certa e recusa a errada", async () => {
  const hash = await gerarHashSenha("correta-horse");
  assert.equal(await verificarSenha("correta-horse", hash), true);
  assert.equal(await verificarSenha("correta-horsE", hash), false);
  assert.equal(await verificarSenha("", hash), false);
});

test("salt por usuario: a mesma senha gera hashes diferentes, e os dois verificam", async () => {
  const a = await gerarHashSenha("mesma-senha");
  const b = await gerarHashSenha("mesma-senha");
  assert.notEqual(a, b);
  assert.equal(await verificarSenha("mesma-senha", a), true);
  assert.equal(await verificarSenha("mesma-senha", b), true);
});

test("hash malformado ou com parametros absurdos -> false, sem lancar", async () => {
  for (const ruim of ["", "texto", "bcrypt$1$2$3$4$5", "scrypt$15$8$1$$", "scrypt$40$8$1$AAAA$AAAA", "scrypt$15$8$1$!!$AAAA", null as unknown as string]) {
    assert.equal(await verificarSenha("qualquer-coisa", ruim), false, String(ruim));
  }
});

test("minimo de 8 caracteres: validarNovaSenha e gerarHashSenha recusam senha curta", async () => {
  assert.equal(SENHA_MINIMO, 8);
  assert.match(validarNovaSenha("1234567") ?? "", /pelo menos 8/);
  assert.equal(validarNovaSenha("12345678"), null);
  assert.match(validarNovaSenha(undefined) ?? "", /Informe/);
  await assert.rejects(() => gerarHashSenha("curta"), /pelo menos 8/);
});

test("hash para usuario inexistente e valido, estavel e nao bate com senha nenhuma comum", async () => {
  const a = await hashParaUsuarioInexistente();
  const b = await hashParaUsuarioInexistente();
  assert.equal(a, b);
  assert.match(a, /^scrypt\$/);
  assert.equal(await verificarSenha("12345678", a), false);
});
