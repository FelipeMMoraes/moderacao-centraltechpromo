/**
 * Testes das partes puras do alerta: a montagem do texto e a deduplicacao de
 * incidentes. `processarAlertas` (banco + rede) fica de fora - o que ela decide
 * sozinha esta coberto por estas duas.
 *
 * Env vars sao definidas antes do import porque lib/env.ts e lido na primeira
 * chamada; sem elas, importar a cadeia env -> supabase quebraria.
 */

import assert from "node:assert/strict";
import { before, test } from "node:test";

let alertas: typeof import("../lib/alertas.ts");

before(async () => {
  process.env.UAZAPI_BASE_URL = "http://127.0.0.1:1";
  process.env.UAZAPI_ADMIN_TOKEN = "token-de-teste";
  process.env.SUPABASE_URL = "http://127.0.0.1:1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
  alertas = await import("../lib/alertas.ts");
});

const T0 = Date.parse("2026-08-26T14:32:00.000Z");

function incidente(grupo: string, numero: string, texto: string | null, t = 0) {
  return { groupJid: `${grupo}@g.us`, grupo, numero, texto, em: T0 + t * 1000 };
}

test("evento unico usa o formato de bypass, sem link do painel", () => {
  const texto = alertas.formatarAlerta(
    [incidente("Avisos", "5521987654321", "compre cripto agora")],
    "https://painel.exemplo",
  );

  assert.equal(
    texto,
    [
      "⚠️ Bypass Meta detectado",
      "",
      "Grupo: Avisos",
      "Número removido: 5521987654321",
      'Mensagem: "compre cripto agora"',
    ].join("\n"),
  );
});

test("evento unico sem texto omite a linha da mensagem", () => {
  const texto = alertas.formatarAlerta([incidente("Avisos", "5521987654321", null)], "");

  assert.ok(!texto.includes("Mensagem:"));
  assert.ok(texto.includes("Grupo: Avisos"));
});

test("mensagem longa e truncada em ~200 caracteres", () => {
  const texto = alertas.formatarAlerta(
    [incidente("Avisos", "5521987654321", "x".repeat(500))],
    "",
  );

  const mensagem = texto.split("\n").find((l) => l.startsWith("Mensagem:")) ?? "";
  // 200 caracteres de conteudo + `Mensagem: ""`
  assert.equal(mensagem.length, 200 + 'Mensagem: ""'.length);
  assert.ok(mensagem.endsWith('…"'));
});

test("2+ incidentes viram o alerta de ataque coordenado", () => {
  const texto = alertas.formatarAlerta(
    [
      incidente("Avisos", "5521987654321", "compre cripto", 0),
      incidente("Vendas", "5521999999999", "compre cripto", 8),
      incidente("Suporte", "5521888888888", "compre cripto", 12),
    ],
    "https://painel.exemplo",
  );

  assert.ok(texto.startsWith("🚨 Possível ataque coordenado"));
  assert.ok(texto.includes("3 grupos atingidos nos últimos 12s"));
  assert.ok(texto.includes("5521987654321, 5521999999999, 5521888888888"));
  assert.ok(texto.includes('Mensagem padrão: "compre cripto"'));
  assert.ok(texto.includes("Ver detalhes: https://painel.exemplo/log"));
});

test("textos diferentes viram 'mensagens variadas'", () => {
  const texto = alertas.formatarAlerta(
    [incidente("A", "551", "spam um"), incidente("B", "552", "spam dois")],
    "",
  );

  assert.ok(texto.includes("Mensagem padrão: mensagens variadas"));
});

test("muitos numeros viram 'ver /log' em vez da lista inteira", () => {
  const incidentes = Array.from({ length: 9 }, (_, i) =>
    incidente(`G${i}`, `55210000000${i}`, "spam", i),
  );

  const texto = alertas.formatarAlerta(incidentes, "");

  assert.ok(texto.includes("Números envolvidos: 9 números — ver /log"));
  assert.ok(!texto.includes("552100000000"));
});

test("rajada instantanea nao vira 'nos últimos 0s'", () => {
  const texto = alertas.formatarAlerta(
    [incidente("A", "551", "spam", 0), incidente("B", "552", "spam", 0)],
    "",
  );

  assert.ok(texto.includes("nos últimos 1s"));
});

test("sem URL do painel, o alerta sai sem a linha do link", () => {
  const texto = alertas.formatarAlerta(
    [incidente("A", "551", "spam", 0), incidente("B", "552", "spam", 1)],
    "",
  );

  assert.ok(!texto.includes("Ver detalhes"));
  assert.ok(texto.trimEnd() === texto);
});

test("as duas linhas de uma moderacao contam como UM incidente", () => {
  // E o que evita o alerta dizer "2 grupos atingidos" quando so um foi.
  const incidentes = alertas.agruparIncidentes(
    [
      {
        group_jid: "a@g.us",
        numero: "5521987654321",
        mensagem_texto: "spam",
        criado_em: new Date(T0).toISOString(),
      },
      {
        group_jid: "a@g.us",
        numero: "5521987654321",
        mensagem_texto: null,
        criado_em: new Date(T0 + 400).toISOString(),
      },
    ],
    new Map([["a@g.us", "Avisos"]]),
  );

  assert.equal(incidentes.length, 1);
  // A linha sem texto nao pode apagar o texto que a outra trouxe.
  assert.equal(incidentes[0].texto, "spam");
  assert.equal(incidentes[0].grupo, "Avisos");
});

test("grupo sem nome cadastrado cai para o JID", () => {
  const [incidente] = alertas.agruparIncidentes(
    [
      {
        group_jid: "desconhecido@g.us",
        numero: "551",
        mensagem_texto: null,
        criado_em: new Date(T0).toISOString(),
      },
    ],
    new Map(),
  );

  assert.equal(incidente.grupo, "desconhecido@g.us");
});

test("numeros diferentes no mesmo grupo sao incidentes distintos", () => {
  const incidentes = alertas.agruparIncidentes(
    [
      { group_jid: "a@g.us", numero: "551", mensagem_texto: null, criado_em: new Date(T0).toISOString() },
      { group_jid: "a@g.us", numero: "552", mensagem_texto: null, criado_em: new Date(T0).toISOString() },
    ],
    new Map(),
  );

  assert.equal(incidentes.length, 2);
});
