import { NextResponse } from "next/server";

import { rotaInicial } from "@/lib/areas";
import { buscarContaPorUsuario, registrarLogin } from "@/lib/contas";
import { env } from "@/lib/env";
import { autenticar, ERRO_LOGIN } from "@/lib/login";
import { assinarSessao, COOKIE_SESSAO, DURACAO_SESSAO_S, TAMANHO_MINIMO_SEGREDO } from "@/lib/sessao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ERRO_CONFIG = "Login indisponível: SESSION_SECRET não configurado no servidor.";
const ERRO_INDISPONIVEL = "Não foi possível verificar o login agora. Tente de novo.";

/**
 * Login do painel: "admin" + ADMIN_PANEL_PASSWORD, ou uma conta de
 * `painel_usuarios`. Qualquer falha de credencial devolve a MESMA mensagem
 * (ERRO_LOGIN) - a tela nao diz se o usuario existe ou se esta desativado.
 *
 * Destino: admin -> `next` (se for caminho interno) ou /log; conta -> a primeira
 * area permitida (a unica, se so tiver uma). O cookie guarda so quem e a pessoa e
 * a versao da sessao (lib/sessao.ts) - nunca senha nem hash.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const usuario = String(form.get("usuario") ?? "");
  const senha = String(form.get("senha") ?? "");
  const next = String(form.get("next") ?? "");
  // So aceita caminho interno, para nao virar redirect aberto.
  const nextSeguro = next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "";

  const segredo = env.sessionSecret;
  if (segredo.length < TAMANHO_MINIMO_SEGREDO) return redirecionarComErro(request, ERRO_CONFIG, nextSeguro);

  let senhaAdmin: string | undefined;
  try {
    senhaAdmin = env.adminPanelPassword;
  } catch {
    senhaAdmin = undefined; // sem ADMIN_PANEL_PASSWORD, o admin nao entra; as contas do banco sim.
  }

  let resultado: Awaited<ReturnType<typeof autenticar>>;
  try {
    resultado = await autenticar(usuario, senha, { senhaAdmin, buscarContaPorUsuario });
  } catch (error) {
    console.error("[wa-guard] login falhou:", error instanceof Error ? error.message : error);
    return redirecionarComErro(request, ERRO_INDISPONIVEL, nextSeguro);
  }

  if (!resultado.ok) return redirecionarComErro(request, ERRO_LOGIN, nextSeguro);

  const { identidade } = resultado;
  const destino = identidade.tipo === "admin" ? nextSeguro || "/log" : (rotaInicial(identidade) ?? "/");
  if (identidade.tipo === "conta") await registrarLogin(identidade.id);

  const response = NextResponse.redirect(new URL(destino, request.url), { status: 303 });
  response.cookies.set(COOKIE_SESSAO, await assinarSessao(resultado.sessao, segredo), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DURACAO_SESSAO_S,
  });
  return response;
}

function redirecionarComErro(request: Request, erro: string, next: string) {
  const url = new URL("/login", request.url);
  url.searchParams.set("erro", erro);
  if (next) url.searchParams.set("next", next);
  return NextResponse.redirect(url, { status: 303 });
}
