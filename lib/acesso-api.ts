/**
 * Guarda das rotas de API do painel (runtime nodejs). TODA rota de API que nao e
 * publica (ver ROTAS_PUBLICAS em lib/areas.ts) comeca com:
 *
 *   const acesso = await protegerApi(request);
 *   if (!acesso.ok) return acesso.resposta;
 *
 * Sem sessao valida -> 401 JSON; sem a area da rota -> 403 JSON; nao deu pra
 * verificar (SESSION_SECRET ausente, Supabase fora) -> 503 JSON. Nunca libera por
 * falha. tests/areas.test.ts confere que nenhuma rota esqueceu a chamada.
 *
 * So depende de `next/server` (nao de next/headers), pra rodar no `node --test`.
 */

import { NextResponse } from "next/server";

import { decidirAcesso, type DepsAcesso } from "./acesso.ts";
import type { Identidade } from "./areas.ts";
import { buscarContaPorId } from "./contas.ts";
import { env } from "./env.ts";
import { COOKIE_SESSAO, lerCookie } from "./sessao.ts";

export function depsAcessoPadrao(): DepsAcesso {
  return { segredo: env.sessionSecret, buscarContaPorId };
}

export type ResultadoProtecaoApi = { ok: true; identidade: Identidade } | { ok: false; resposta: NextResponse };

export async function protegerApi(request: Request): Promise<ResultadoProtecaoApi> {
  const caminho = new URL(request.url).pathname;
  const token = lerCookie(request.headers.get("cookie"), COOKIE_SESSAO);
  const decisao = await decidirAcesso(token, caminho, depsAcessoPadrao());
  if (decisao.ok) return { ok: true, identidade: decisao.identidade };
  return {
    ok: false,
    resposta: NextResponse.json({ ok: false, erro: decisao.erro }, { status: decisao.status, headers: { "Cache-Control": "no-store" } }),
  };
}
