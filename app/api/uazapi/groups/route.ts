/**
 * GET /api/uazapi/groups - lista os grupos da conta conectada.
 *
 * Existe para que o token da instancia fique no servidor: o browser fala com esta
 * rota, nunca com a uazapi. Protegida pelo middleware do painel.
 *
 *   ?force=true  ignora o cache local e pede a uazapi para atualizar o cache dela.
 */

import { NextResponse } from "next/server";

import { listarGrupos, type GrupoUazapi } from "@/lib/uazapi-groups";
import { protegerApi } from "@/lib/acesso-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cache em memoria para nao chamar a uazapi a cada re-render da pagina.
 * E por instancia do servidor (na Vercel, por container) e some no deploy - o que
 * basta, porque o refresh de verdade e decisao do usuario via ?force=true.
 */
const TTL_MS = 3 * 60 * 1000;

let cache: { grupos: GrupoUazapi[]; em: number } | null = null;

export async function GET(request: Request) {
  const acesso = await protegerApi(request);
  if (!acesso.ok) return acesso.resposta;

  const force = new URL(request.url).searchParams.get("force") === "true";

  if (!force && cache && Date.now() - cache.em < TTL_MS) {
    return NextResponse.json({
      grupos: cache.grupos,
      fonte: "cache" as const,
      atualizadoEm: new Date(cache.em).toISOString(),
    });
  }

  const resultado = await listarGrupos(force);

  if (!resultado.ok) {
    // O detalhe tecnico fica no log do servidor; o browser recebe so a mensagem util.
    console.error("[wa-guard] /group/list falhou:", resultado.erro.detalhe);

    // 502/504 em vez de 500: a falha e da API externa, nao um bug desta rota.
    const status = resultado.erro.codigo === "sem_resposta" ? 504 : 502;
    return NextResponse.json(
      { erro: resultado.erro.mensagem, codigo: resultado.erro.codigo },
      { status },
    );
  }

  cache = { grupos: resultado.grupos, em: Date.now() };

  return NextResponse.json({
    grupos: resultado.grupos,
    fonte: force ? ("uazapi-force" as const) : ("uazapi" as const),
    atualizadoEm: new Date(cache.em).toISOString(),
  });
}
