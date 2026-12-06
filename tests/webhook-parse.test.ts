/**
 * Testes do parser do webhook. Rode com `npm test` (Node >= 22, type stripping nativo).
 *
 * Os payloads abaixo seguem o schema `Message` do OpenAPI da uazapiGO v2.1.1.
 * Quando voce capturar um payload REAL da sua instancia, cole-o aqui como mais um
 * caso de teste - e a forma mais barata de garantir que o parser nao regrediu.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { jidToDigits, parseWebhookBody, recusarModeracao } from "../lib/webhook-parse.ts";

const grupo = "120363308883996631@g.us";

function payload(data: Record<string, unknown>) {
  return { event: "messages", instance: "inst-1", data };
}

test("extrai os campos do envelope { event, instance, data }", () => {
  const msg = parseWebhookBody(
    payload({
      id: "r1a2b3c",
      chatid: grupo,
      sender: "5521987654321@s.whatsapp.net",
      senderName: "Fulano",
      isGroup: true,
      fromMe: false,
      text: "oi",
    }),
  );

  assert.equal(msg.event, "messages");
  assert.equal(msg.groupJid, grupo);
  assert.equal(msg.senderNumber, "5521987654321");
  assert.equal(msg.internalId, "r1a2b3c");
  assert.equal(msg.isGroup, true);
  assert.equal(msg.fromMe, false);
  assert.equal(msg.text, "oi");
  assert.equal(msg.senderName, "Fulano");
  assert.equal(msg.isLidOnly, false);
});

test("cai para a raiz do body quando nao existe `data`", () => {
  const msg = parseWebhookBody({
    id: "r9999999",
    chatid: grupo,
    sender: "5521987654321@s.whatsapp.net",
    isGroup: true,
  });

  assert.equal(msg.groupJid, grupo);
  assert.equal(msg.senderNumber, "5521987654321");
});

test("remove o sufixo de device do JID", () => {
  const msg = parseWebhookBody(payload({ chatid: grupo, sender: "5521987654321:12@s.whatsapp.net" }));
  assert.equal(msg.senderNumber, "5521987654321");
});

test("prefere sender_pn quando o sender vem como @lid", () => {
  const msg = parseWebhookBody(
    payload({
      chatid: grupo,
      sender: "199887766554433@lid",
      sender_lid: "199887766554433@lid",
      sender_pn: "5521987654321@s.whatsapp.net",
    }),
  );

  assert.equal(msg.senderNumber, "5521987654321");
  assert.equal(msg.senderSource, "sender_pn");
  assert.equal(msg.isLidOnly, false);
});

test("marca isLidOnly quando so existe LID (nao da para checar a lista)", () => {
  const msg = parseWebhookBody(payload({ chatid: grupo, sender: "199887766554433@lid" }));

  assert.equal(msg.isLidOnly, true);
  assert.equal(msg.senderSource, "sender_lid");
  assert.equal(msg.senderJid, "199887766554433@lid");
});

test("infere isGroup pelo dominio @g.us quando o campo nao vem", () => {
  const msg = parseWebhookBody(payload({ chatid: grupo, sender: "5521987654321@s.whatsapp.net" }));
  assert.equal(msg.isGroup, true);
});

test("nao trata conversa individual como grupo", () => {
  const msg = parseWebhookBody(
    payload({ chatid: "5521987654321@s.whatsapp.net", sender: "5521987654321@s.whatsapp.net" }),
  );
  assert.equal(msg.isGroup, false);
});

test("aceita booleanos serializados como string", () => {
  const msg = parseWebhookBody(
    payload({ chatid: grupo, sender: "5521987654321@s.whatsapp.net", fromMe: "true", wasSentByApi: "1" }),
  );

  assert.equal(msg.fromMe, true);
  assert.equal(msg.wasSentByApi, true);
});

test("nao explode com body vazio ou invalido", () => {
  for (const body of [null, undefined, {}, [], "texto", 42]) {
    const msg = parseWebhookBody(body);
    assert.equal(msg.groupJid, null);
    assert.equal(msg.senderNumber, null);
    assert.equal(msg.isGroup, false);
  }
});

test("jidToDigits lida com formatos variados", () => {
  assert.equal(jidToDigits("5521987654321@s.whatsapp.net"), "5521987654321");
  assert.equal(jidToDigits("5521987654321:12@s.whatsapp.net"), "5521987654321");
  assert.equal(jidToDigits("5521987654321"), "5521987654321");
  assert.equal(jidToDigits("+55 (21) 98765-4321"), "5521987654321");
  assert.equal(jidToDigits(""), null);
  assert.equal(jidToDigits(null), null);
});

/*
 * Reacoes. O caso de producao: alguem reagiu com ❤️ a uma oferta num grupo
 * monitorado e foi removido, porque a reacao entrou na moderacao como se
 * fosse uma postagem. No schema oficial, uma reacao vem com `messageType:
 * "reaction"` e com `reaction` preenchido com o ID da mensagem reagida.
 */

test("marca isReaction quando messageType e reaction", () => {
  const msg = parseWebhookBody(
    payload({
      id: "r7c1e2f",
      chatid: grupo,
      sender: "5521987654321@s.whatsapp.net",
      isGroup: true,
      fromMe: false,
      messageType: "reaction",
      reaction: "3EB0C8B9A1D2E3F4A5B6",
      text: "❤️",
    }),
  );

  assert.equal(msg.isReaction, true);
  assert.equal(msg.messageType, "reaction");
  assert.equal(msg.reaction, "3EB0C8B9A1D2E3F4A5B6");
});

test("marca isReaction so pelo campo `reaction`, mesmo sem messageType", () => {
  const msg = parseWebhookBody(
    payload({ chatid: grupo, sender: "5521987654321@s.whatsapp.net", reaction: "3EB0C8B9A1D2E3F4" }),
  );
  assert.equal(msg.isReaction, true);
});

test("mensagem normal nao e reacao", () => {
  const msg = parseWebhookBody(
    payload({
      id: "r1a2b3c",
      chatid: grupo,
      sender: "5521987654321@s.whatsapp.net",
      messageType: "conversation",
      text: "oi",
    }),
  );

  assert.equal(msg.isReaction, false);
  assert.equal(msg.reaction, null);
});

test("`reaction` vazio nao marca reacao", () => {
  const msg = parseWebhookBody(
    payload({ chatid: grupo, sender: "5521987654321@s.whatsapp.net", messageType: "conversation", reaction: "" }),
  );
  assert.equal(msg.isReaction, false);
});

/*
 * `[Undecryptable]` e a porta unica de decisao (`recusarModeracao`).
 *
 * Texto real gravado em wa_moderacao_log nos dois incidentes de 27/08/2026.
 */
const TEXTO_UNDECRYPTABLE =
  "[Undecryptable] [text] Não foi possível descriptografar a mensagem. " +
  "Abra o WhatsApp no seu celular para visualizá-la.";

/** Perfil que autoriza moderar; cada teste estraga so o campo que quer testar. */
function textoValido(extra: Record<string, unknown> = {}) {
  return parseWebhookBody(
    payload({
      id: "r1a2b3c",
      chatid: grupo,
      sender: "5521987654321@s.whatsapp.net",
      sender_pn: "5521987654321@s.whatsapp.net",
      isGroup: true,
      messageType: "text",
      text: "compre cripto agora",
      ...extra,
    }),
  );
}

test("mensagem de texto com sender_pn e o unico perfil que autoriza moderar", () => {
  const msg = textoValido();

  assert.equal(msg.isTexto, true);
  assert.equal(msg.isUndecryptable, false);
  assert.equal(msg.senderPn, "5521987654321@s.whatsapp.net");
  assert.equal(recusarModeracao(msg), null);
});

test("aceita tambem os nomes crus do Baileys para texto", () => {
  for (const messageType of ["text", "TEXT", "conversation", "extendedTextMessage"]) {
    assert.equal(textoValido({ messageType }).isTexto, true, messageType);
  }
});

test("detecta [Undecryptable] pelo texto, mesmo com messageType text", () => {
  const msg = textoValido({ text: TEXTO_UNDECRYPTABLE });

  assert.equal(msg.isUndecryptable, true);
  assert.equal(msg.isTexto, true, "o tipo sozinho nao denunciaria o caso");
  assert.equal(recusarModeracao(msg)?.motivo, "undecryptable");
});

test("[Undecryptable] e recusado antes da checagem de remetente", () => {
  // Com telefone real resolvido: ainda assim nao ha post do qual falar.
  const msg = textoValido({ text: TEXTO_UNDECRYPTABLE });
  assert.equal(msg.senderPn, "5521987654321@s.whatsapp.net");
  assert.equal(recusarModeracao(msg)?.motivo, "undecryptable");
});

test("LID cru sob dominio de telefone nao vira senderPn", () => {
  // O caso de producao: 14 digitos, dominio s.whatsapp.net, `sender_pn` ausente.
  const msg = parseWebhookBody(
    payload({
      chatid: grupo,
      sender: "61500000000001@s.whatsapp.net",
      isGroup: true,
      messageType: "text",
      text: "oi",
    }),
  );

  assert.equal(msg.senderPn, null);
  assert.equal(msg.isLidOnly, false, "o dominio nao denuncia o LID - dai o bug");
  assert.equal(recusarModeracao(msg)?.motivo, "sem_telefone_real");
});

test("sender_pn vazio conta como ausente", () => {
  assert.equal(recusarModeracao(textoValido({ sender_pn: "" }))?.motivo, "sem_telefone_real");
});

test("qualquer tipo fora de texto e recusado, inclusive tipo ausente", () => {
  for (const messageType of ["image", "sticker", "poll", "PinInChatMessage", undefined]) {
    const msg = textoValido({ messageType });
    assert.equal(recusarModeracao(msg)?.motivo, "tipo_nao_textual", String(messageType));
  }
});

test("texto vazio nao autoriza moderar", () => {
  assert.equal(recusarModeracao(textoValido({ text: "" }))?.motivo, "tipo_nao_textual");
});

test("reacao e recusada sem virar linha de log; as demais recusas registram", () => {
  const reacao = recusarModeracao(textoValido({ messageType: "reaction", reaction: "3EB0C8" }));
  assert.equal(reacao?.motivo, "reacao");
  assert.equal(reacao?.registrar, false);

  for (const msg of [
    textoValido({ text: TEXTO_UNDECRYPTABLE }),
    textoValido({ messageType: "image" }),
    textoValido({ sender_pn: "" }),
  ]) {
    assert.equal(recusarModeracao(msg)?.registrar, true);
  }
});

test("o detalhe da recusa carrega o diagnostico para o /log", () => {
  const detalhe = recusarModeracao(textoValido({ messageType: "image" }))?.detalhe ?? "";

  assert.match(detalhe, /messageType=image/);
  assert.match(detalhe, /senderSource=sender_pn/);
  assert.match(detalhe, /Nada foi apagado nem removido/);
});
