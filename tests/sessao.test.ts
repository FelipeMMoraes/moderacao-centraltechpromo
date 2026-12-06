/**
 * Cookie de sessao (lib/sessao.ts): token HMAC que carrega so conta + versao +
 * expiracao - nunca senha, hash ou areas.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { assinarSessao, DURACAO_SESSAO_S, lerCookie, lerSessao } from "../lib/sessao.ts";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres!!";
const AGORA = Date.UTC(2026, 11, 5, 12, 0, 0);

test("assinar e ler devolve conta, versao e expiracao", async () => {
  const token = await assinarSessao({ conta: 7, versao: 3 }, SEGREDO, AGORA);
  assert.deepEqual(await lerSessao(token, SEGREDO, AGORA), { conta: 7, versao: 3, expiraEm: AGORA / 1000 + DURACAO_SESSAO_S });

  const admin = await assinarSessao({ conta: "admin", versao: 0 }, SEGREDO, AGORA);
  assert.equal((await lerSessao(admin, SEGREDO, AGORA))?.conta, "admin");
});

test("o token nao carrega senha, hash nem areas - so c, v, e", async () => {
  const token = await assinarSessao({ conta: 7, versao: 3 }, SEGREDO, AGORA);
  const corpo = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
  assert.deepEqual(Object.keys(corpo).sort(), ["c", "e", "v"]);
});

test("token adulterado, de outro segredo, vencido ou lixo -> null", async () => {
  const token = await assinarSessao({ conta: 7, versao: 3 }, SEGREDO, AGORA);
  const [corpo, assinatura] = token.split(".");

  // Troca a conta 7 pela conta 1 mantendo a assinatura original.
  const forjado = Buffer.from(JSON.stringify({ c: 1, v: 3, e: AGORA / 1000 + 999 })).toString("base64url");
  assert.equal(await lerSessao(`${forjado}.${assinatura}`, SEGREDO, AGORA), null);
  // Admin forjado.
  const admin = Buffer.from(JSON.stringify({ c: "admin", v: 0, e: AGORA / 1000 + 999 })).toString("base64url");
  assert.equal(await lerSessao(`${admin}.${assinatura}`, SEGREDO, AGORA), null);

  assert.equal(await lerSessao(token, "outro-segredo-tambem-com-32-caracteres-ou-mais", AGORA), null);
  assert.equal(await lerSessao(token, SEGREDO, AGORA + (DURACAO_SESSAO_S + 1) * 1000), null);
  assert.equal(await lerSessao(`${corpo}.`, SEGREDO, AGORA), null);
  for (const lixo of [undefined, null, "", "abc", "a.b.c", "x".repeat(2000)]) {
    assert.equal(await lerSessao(lixo as string, SEGREDO, AGORA), null);
  }
});

test("SESSION_SECRET ausente ou curto lanca (falha fechada - quem chama trata como erro)", async () => {
  await assert.rejects(() => lerSessao("a.b", ""), /SESSION_SECRET/);
  await assert.rejects(() => lerSessao("a.b", "curto"), /SESSION_SECRET/);
  await assert.rejects(() => assinarSessao({ conta: 1, versao: 1 }, "curto"), /SESSION_SECRET/);
});

test("lerCookie acha o cookie certo no header cru", () => {
  assert.equal(lerCookie("a=1; painel_sessao=abc.def; b=2", "painel_sessao"), "abc.def");
  assert.equal(lerCookie("painel_sessao_x=1", "painel_sessao"), undefined);
  assert.equal(lerCookie(null, "painel_sessao"), undefined);
});
