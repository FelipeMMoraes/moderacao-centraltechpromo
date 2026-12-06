import { NextResponse, type NextRequest } from "next/server";

import { ERRO_NAO_AUTENTICADO, ERRO_SEM_PERMISSAO } from "@/lib/acesso";
import { regraDaRota } from "@/lib/areas";
import { env } from "@/lib/env";
import { COOKIE_SESSAO, lerSessao } from "@/lib/sessao";

/**
 * Primeira barreira do painel - roda no EDGE, sem acesso ao banco. So confere:
 *
 * 1. se o cookie de sessao tem assinatura valida (SESSION_SECRET) e nao venceu;
 * 2. se rota de admin (/configuracoes) esta sendo aberta por quem nao e o admin
 *    (isso o proprio token diz, sem banco).
 *
 * A decisao que vale - conta ativa, versao da sessao, areas - e refeita a CADA
 * requisicao no servidor (runtime nodejs): `protegerPagina` em cada page.tsx,
 * `protegerApi` em cada rota de API, `verificarAcao` em cada server action (ver
 * lib/acesso.ts). Assim desativar/apagar/trocar senha/mudar areas vale na proxima
 * requisicao, e o painel continua protegido mesmo se o middleware for contornado.
 *
 * Ficam de fora (matcher abaixo) as rotas com segredo proprio - webhook da uazapi
 * (WEBHOOK_SECRET) e cron (CRON_SECRET) - e o proprio login.
 *
 * Next 16: a convencao `middleware` esta DEPRECADA (o build avisa) em favor de
 * `proxy.ts`, mas continua suportada. Ficamos com `middleware` de proposito: o
 * `proxy` roda sempre em Node.js (sem opcao de edge), e o guia oficial de upgrade
 * pede pra nao renomear as cegas um middleware edge. Migrar = renomear arquivo e
 * funcao para `proxy` (matcher igual) e ajustar tests/areas.test.ts.
 */
export async function middleware(request: NextRequest) {
  const caminho = request.nextUrl.pathname;
  const ehApi = caminho === "/api" || caminho.startsWith("/api/");

  let sessao: Awaited<ReturnType<typeof lerSessao>> = null;
  try {
    sessao = await lerSessao(request.cookies.get(COOKIE_SESSAO)?.value, env.sessionSecret);
  } catch {
    // SESSION_SECRET ausente/curto: ninguem passa (falha fechada).
    sessao = null;
  }

  if (!sessao) {
    if (ehApi) return NextResponse.json({ ok: false, erro: ERRO_NAO_AUTENTICADO }, { status: 401 });
    const login = new URL("/login", request.url);
    login.searchParams.set("next", caminho);
    return NextResponse.redirect(login);
  }

  if (regraDaRota(caminho).tipo === "admin" && sessao.conta !== "admin") {
    if (ehApi) return NextResponse.json({ ok: false, erro: ERRO_SEM_PERMISSAO }, { status: 403 });
    // "/" manda pra primeira area permitida da conta.
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Tudo, menos:
     * - /login e as rotas de auth
     * - /api/webhook/*              (chamado pela uazapi)
     * - /api/cron/*                 (chamado pela Vercel; protegido por CRON_SECRET)
     * - assets do Next e favicon
     * - /logo.png                   (publico - ja aparece na tela de login). O <Image> da
     *   sidebar/login pede /_next/image?url=/logo.png, e o otimizador do Next busca o
     *   /logo.png por dentro SEM o cookie de sessao: se o middleware barrasse, ele recebia
     *   o redirect pro /login (HTML) e o logo aparecia quebrado no `next dev`/`next start`.
     */
    "/((?!login|api/auth|api/webhook|api/cron|_next/static|_next/image|favicon.ico|logo.png).*)",
  ],
};
