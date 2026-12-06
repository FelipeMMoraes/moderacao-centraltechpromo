/**
 * Cliente minimo da API uazapiGO.
 *
 * Autenticacao: header `token` com o token da instancia do numero admin
 * (securityScheme `token`, apiKey in header, conforme o OpenAPI oficial).
 */

import { env } from "./env.ts";

/** Timeout curto: o webhook precisa responder rapido para a uazapi nao reenviar. */
const TIMEOUT_MS = 8000;

export type UazapiResult = {
  ok: boolean;
  status: number;
  /** Mensagem legivel para gravar no log de moderacao. */
  detalhe: string;
  body: unknown;
};

async function post(path: string, payload: unknown): Promise<UazapiResult> {
  const url = `${env.uazapiBaseUrl}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        token: env.uazapiAdminToken,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });

    const raw = await response.text();
    let body: unknown = raw;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      // resposta nao-JSON: mantem o texto cru no log
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        detalhe: `${path} respondeu HTTP ${response.status}: ${raw.slice(0, 500)}`,
        body,
      };
    }

    return { ok: true, status: response.status, detalhe: `${path} HTTP 200`, body };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      status: 0,
      detalhe: isAbort
        ? `${path} excedeu o timeout de ${TIMEOUT_MS}ms`
        : `${path} falhou: ${error instanceof Error ? error.message : String(error)}`,
      body: null,
    };
  } finally {
    // Sem isto o timer segue pendente ate disparar, mesmo com a resposta ja recebida.
    clearTimeout(timer);
  }
}

/**
 * Apaga a mensagem para todos.
 *
 * A doc da uazapi confirma que o ID pode ser curto (o `id` interno, formato `r`+7 hex):
 * "ID curto: concatenado com o owner para busca". Nao e preciso prefixar com `owner:`.
 */
export function deleteMessage(internalId: string): Promise<UazapiResult> {
  return post("/message/delete", { id: internalId });
}

/**
 * Envia uma mensagem de texto simples.
 *
 * Usado so pelo alerta de bypass (lib/alertas.ts) - o painel nunca manda mensagem
 * para grupo por aqui.
 */
export function sendText(numero: string, texto: string): Promise<UazapiResult> {
  return post("/send/text", { number: numero, text: texto });
}

/**
 * Remove um participante do grupo.
 *
 * Atencao: este endpoint responde HTTP 200 mesmo quando a remocao de um participante
 * falha - o resultado por participante vem em `groupUpdated[].Error` (0 = sucesso).
 * Por isso a resposta e inspecionada aqui e convertida em falha quando necessario.
 */
export async function removeParticipant(
  groupJid: string,
  numero: string,
): Promise<UazapiResult> {
  const result = await post("/group/updateParticipants", {
    groupjid: groupJid,
    action: "remove",
    participants: [numero],
  });

  if (!result.ok) {
    if (result.status === 403) {
      return {
        ...result,
        detalhe: `${result.detalhe} (403 costuma significar que o numero admin nao e administrador do grupo)`,
      };
    }
    return result;
  }

  const failures = extractParticipantErrors(result.body);
  if (failures.length > 0) {
    return {
      ...result,
      ok: false,
      detalhe: `remocao recusada pelo WhatsApp: ${failures.join("; ")}`,
    };
  }

  return result;
}

function extractParticipantErrors(body: unknown): string[] {
  if (typeof body !== "object" || body === null) return [];
  const updated = (body as Record<string, unknown>).groupUpdated;
  if (!Array.isArray(updated)) return [];

  const failures: string[] = [];
  for (const entry of updated) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const code = record.Error ?? record.error;
    if (typeof code === "number" && code !== 0) {
      failures.push(`${String(record.JID ?? record.jid ?? "participante")} => Error ${code}`);
    }
  }
  return failures;
}
