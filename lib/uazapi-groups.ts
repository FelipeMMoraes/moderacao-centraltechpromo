/**
 * Listagem de grupos da conta conectada (GET /group/list).
 *
 * Os nomes de campo seguem o schema `Group` do OpenAPI da uazapiGO v2.1.1, que usa
 * PascalCase (`JID`, `Name`, `Participants`, `OwnerIsAdmin`). Como isso nao foi
 * confirmado contra uma instancia real, o normalizador aceita aliases em camelCase e
 * minusculas e nunca depende de um unico nome de campo.
 *
 * Para confirmar contra a sua instancia: `npm run inspect:groups`.
 */

import { env } from "./env.ts";

/** So o que a UI precisa - o formato interno da uazapi nao vaza para o browser. */
export type GrupoUazapi = {
  jid: string;
  nome: string | null;
  totalParticipantes?: number;
  /**
   * Se o numero admin e administrador deste grupo. Sem isso a remocao de
   * participantes falha com 403. Indefinido quando a API nao informa.
   */
  ownerIsAdmin?: boolean;
  /**
   * Se este grupo e a "capa" de uma comunidade (`IsParent`), e nao um grupo comum.
   * Sempre booleano: a UI filtra por ele, entao `undefined` so daria trabalho.
   */
  isComunidade: boolean;
  /** JID da comunidade a que o grupo pertence, ou null se for independente. */
  comunidadePaiJid: string | null;
};

export type ErroUazapiGrupos = {
  codigo: "config" | "token_invalido" | "instancia_indisponivel" | "sem_resposta" | "resposta_invalida";
  mensagem: string;
  /** Detalhe tecnico para o log do servidor - nao e mostrado ao usuario. */
  detalhe: string;
};

export type ResultadoGrupos =
  | { ok: true; grupos: GrupoUazapi[] }
  | { ok: false; erro: ErroUazapiGrupos };

const TIMEOUT_MS = 15000; // listar grupos e mais lento que enviar mensagem

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickString(source: Dict, keys: string[]): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

function pickBool(source: Dict, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const v = value.trim().toLowerCase();
      if (v === "true") return true;
      if (v === "false") return false;
    }
  }
  return undefined;
}

/**
 * Total de participantes.
 *
 * Com `noparticipants=true` o array nao vem, entao normalmente isto e undefined -
 * por isso o campo e opcional. Se algum dia a API mandar uma contagem pronta,
 * os aliases abaixo cobrem.
 */
function contarParticipantes(grupo: Dict): number | undefined {
  const lista = grupo.Participants ?? grupo.participants;
  if (Array.isArray(lista)) return lista.length;

  for (const key of ["ParticipantsCount", "participantsCount", "size", "Size"]) {
    const value = grupo[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/** Extrai o array de grupos: a doc diz `{ groups: [...] }`, mas array puro tambem serve. */
function extrairLista(payload: unknown): unknown[] | null {
  if (Array.isArray(payload)) return payload;
  if (!isDict(payload)) return null;

  for (const key of ["groups", "Groups", "data", "grupos"]) {
    const value = payload[key];
    if (Array.isArray(value)) return value;
  }
  return null;
}

export function normalizarGrupos(payload: unknown): GrupoUazapi[] {
  const lista = extrairLista(payload);
  if (!lista) return [];

  const grupos: GrupoUazapi[] = [];

  for (const item of lista) {
    if (!isDict(item)) continue;

    const jid = pickString(item, ["JID", "jid", "Jid", "id", "Id", "group_jid", "groupJid", "chatid"]);
    // Sem JID o item e inutil para monitorar; e ignoramos o que nao for grupo.
    if (!jid || !jid.toLowerCase().endsWith("@g.us")) continue;

    grupos.push({
      jid,
      // `Topic` e a descricao do grupo, nao o nome - deliberadamente fora daqui.
      nome: pickString(item, ["Name", "name", "Subject", "subject", "nome"]),
      totalParticipantes: contarParticipantes(item),
      ownerIsAdmin: pickBool(item, ["OwnerIsAdmin", "ownerIsAdmin", "isAdmin"]),
      isComunidade: pickBool(item, ["IsParent", "isParent", "is_parent"]) === true,
      // pickString ja devolve null para "" - que e o que a uazapi manda em grupo solto.
      comunidadePaiJid: pickString(item, [
        "LinkedParentJID",
        "linkedParentJID",
        "linkedParentJid",
        "linked_parent_jid",
      ]),
    });
  }

  // Nomeados primeiro, em ordem alfabetica; sem nome vao para o fim.
  return grupos.sort((a, b) => {
    if (a.nome && b.nome) return a.nome.localeCompare(b.nome, "pt-BR");
    if (a.nome) return -1;
    if (b.nome) return 1;
    return a.jid.localeCompare(b.jid);
  });
}

/** Mapeia a falha para uma mensagem que o dono do painel consegue agir. */
function erroDaResposta(status: number, corpo: unknown, texto: string): ErroUazapiGrupos {
  const mensagemApi =
    isDict(corpo) && typeof corpo.message === "string" ? corpo.message : texto.slice(0, 300);

  if (status === 401 || status === 403) {
    return {
      codigo: "token_invalido",
      mensagem:
        "A uazapi recusou o token da instancia. Confira UAZAPI_ADMIN_TOKEN e se a instancia continua ativa.",
      detalhe: `HTTP ${status}: ${mensagemApi}`,
    };
  }

  return {
    codigo: "instancia_indisponivel",
    mensagem:
      "Nao foi possivel buscar os grupos - verifique a conexao da instancia no painel da uazapi.",
    detalhe: `HTTP ${status}: ${mensagemApi}`,
  };
}

export async function listarGrupos(force = false): Promise<ResultadoGrupos> {
  let url: URL;
  try {
    url = new URL(`${env.uazapiBaseUrl}/group/list`);
  } catch (error) {
    return {
      ok: false,
      erro: {
        codigo: "config",
        mensagem: "O servidor esta sem UAZAPI_BASE_URL/UAZAPI_ADMIN_TOKEN configurados.",
        detalhe: error instanceof Error ? error.message : String(error),
      },
    };
  }

  // Nao precisamos dos participantes aqui: so nome + jid. Resposta bem mais leve.
  url.searchParams.set("noparticipants", "true");
  if (force) url.searchParams.set("force", "true");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const resposta = await fetch(url, {
      headers: { token: env.uazapiAdminToken },
      signal: controller.signal,
      cache: "no-store",
    });

    const texto = await resposta.text();
    let corpo: unknown = null;
    try {
      corpo = texto ? JSON.parse(texto) : null;
    } catch {
      corpo = null;
    }

    if (!resposta.ok) {
      return { ok: false, erro: erroDaResposta(resposta.status, corpo, texto) };
    }

    if (extrairLista(corpo) === null) {
      return {
        ok: false,
        erro: {
          codigo: "resposta_invalida",
          mensagem:
            "A uazapi respondeu num formato inesperado. Rode `npm run inspect:groups` para ver o retorno cru.",
          detalhe: texto.slice(0, 500),
        },
      };
    }

    return { ok: true, grupos: normalizarGrupos(corpo) };
  } catch (error) {
    const abortado = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      erro: {
        codigo: "sem_resposta",
        mensagem: abortado
          ? "A uazapi demorou demais para responder. Tente de novo em alguns segundos."
          : "Nao foi possivel falar com a uazapi - verifique a conexao da instancia.",
        detalhe: error instanceof Error ? error.message : String(error),
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
