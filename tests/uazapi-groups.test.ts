/**
 * Testes do normalizador de grupos.
 *
 * O caso "schema oficial" usa os nomes do OpenAPI da uazapiGO v2.1.1 (PascalCase).
 * Quando voce rodar `npm run inspect:groups` contra a sua instancia, cole aqui a
 * resposta real como mais um caso.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizarGrupos } from "../lib/uazapi-groups.ts";

test("le o schema oficial (PascalCase) dentro de { groups: [...] }", () => {
  const grupos = normalizarGrupos({
    groups: [
      {
        JID: "120363308883996631@g.us",
        Name: "Grupo de Suporte",
        Topic: "descricao que nao e o nome",
        OwnerIsAdmin: true,
        Participants: [{ JID: "1@s.whatsapp.net" }, { JID: "2@s.whatsapp.net" }],
      },
    ],
  });

  assert.deepEqual(grupos, [
    {
      jid: "120363308883996631@g.us",
      nome: "Grupo de Suporte",
      totalParticipantes: 2,
      ownerIsAdmin: true,
      isComunidade: false,
      comunidadePaiJid: null,
    },
  ]);
});

test("aceita array puro na raiz", () => {
  const grupos = normalizarGrupos([{ JID: "120363111@g.us", Name: "A" }]);
  assert.equal(grupos.length, 1);
  assert.equal(grupos[0].jid, "120363111@g.us");
});

test("aceita aliases camelCase e minusculos", () => {
  const grupos = normalizarGrupos({ groups: [{ jid: "120363222@g.us", name: "B" }] });
  assert.deepEqual(grupos, [
    {
      jid: "120363222@g.us",
      nome: "B",
      totalParticipantes: undefined,
      ownerIsAdmin: undefined,
      isComunidade: false,
      comunidadePaiJid: null,
    },
  ]);
});

test("com noparticipants=true o total fica indefinido, nao zero", () => {
  const [grupo] = normalizarGrupos({ groups: [{ JID: "120363333@g.us", Name: "C" }] });
  assert.equal(grupo.totalParticipantes, undefined);
});

test("nunca usa Topic (descricao) como nome", () => {
  const [grupo] = normalizarGrupos({ groups: [{ JID: "120363444@g.us", Topic: "so descricao" }] });
  assert.equal(grupo.nome, null);
});

test("descarta itens sem JID e o que nao for grupo", () => {
  const grupos = normalizarGrupos({
    groups: [
      { Name: "sem jid" },
      { JID: "5521987654321@s.whatsapp.net", Name: "conversa individual" },
      { JID: "120363555@g.us", Name: "grupo de verdade" },
      null,
      "texto",
    ],
  });

  assert.equal(grupos.length, 1);
  assert.equal(grupos[0].nome, "grupo de verdade");
});

test("ordena por nome e joga os sem nome para o fim", () => {
  const grupos = normalizarGrupos({
    groups: [
      { JID: "120363003@g.us" },
      { JID: "120363002@g.us", Name: "Zebra" },
      { JID: "120363001@g.us", Name: "Abelha" },
    ],
  });

  assert.deepEqual(
    grupos.map((g) => g.nome),
    ["Abelha", "Zebra", null],
  );
});

test("nao explode com payload inesperado", () => {
  for (const payload of [null, undefined, {}, 42, "texto", { groups: "nao e array" }]) {
    assert.deepEqual(normalizarGrupos(payload), []);
  }
});

test("marca a capa da comunidade por IsParent", () => {
  const [grupo] = normalizarGrupos({
    groups: [{ JID: "120363777@g.us", Name: "Comunidade X", IsParent: true }],
  });

  assert.equal(grupo.isComunidade, true);
  assert.equal(grupo.comunidadePaiJid, null);
});

test("liga o subgrupo a comunidade por LinkedParentJID", () => {
  const [grupo] = normalizarGrupos({
    groups: [
      {
        JID: "120363888@g.us",
        Name: "Avisos",
        IsParent: false,
        LinkedParentJID: "120363777@g.us",
      },
    ],
  });

  assert.equal(grupo.isComunidade, false);
  assert.equal(grupo.comunidadePaiJid, "120363777@g.us");
});

test("LinkedParentJID vazio vira null, nao string vazia", () => {
  // E o que a uazapi manda em grupo comum: o campo existe, mas vem "".
  const [grupo] = normalizarGrupos({
    groups: [{ JID: "120363999@g.us", Name: "Solto", LinkedParentJID: "" }],
  });

  assert.equal(grupo.comunidadePaiJid, null);
});

test("campo IsParent ausente vira false, nao undefined", () => {
  const [grupo] = normalizarGrupos({ groups: [{ JID: "120363010@g.us", Name: "Sem o campo" }] });

  assert.equal(grupo.isComunidade, false);
  assert.equal(grupo.comunidadePaiJid, null);
});

test("aceita IsParent serializado como string, igual aos outros booleanos", () => {
  const [grupo] = normalizarGrupos({
    groups: [{ JID: "120363011@g.us", Name: "X", IsParent: "true" }],
  });

  assert.equal(grupo.isComunidade, true);
});
