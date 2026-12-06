import { NextResponse } from "next/server";

import { COOKIE_SESSAO } from "@/lib/sessao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cookie do login antigo (senha unica) - apagado junto, pra nao sobrar lixo no navegador. */
const COOKIE_ANTIGO = "wa_guard_session";

export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL("/login", request.url), { status: 303 });
  response.cookies.set(COOKIE_SESSAO, "", { path: "/", maxAge: 0 });
  response.cookies.set(COOKIE_ANTIGO, "", { path: "/", maxAge: 0 });
  return response;
}
