/**
 * Regras das rotas /api/configuracoes/contas (so admin). Separado das rotas pra
 * ficar claro O QUE cada acao grava - em especial quando `sessao_versao` sobe:
 *
 * - trocar senha  -> sobe a versao: todas as sessoes abertas daquela conta caem;
 * - desativar     -> sobe a versao: cai na hora, e reativar NAO ressuscita sessao velha;
 * - reativar      -> nao mexe na versao (a pessoa precisa logar de novo de qualquer jeito);
 * - mudar areas   -> nao precisa: as areas sao lidas do banco a cada requisicao;
 * - apagar        -> a linha some: `buscarContaPorId` devolve null e a sessao cai.
 */

import { NextResponse } from "next/server";

import { ErroContas } from "./contas.ts";

export function respostaJson(corpo: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
}

export function erroJson(erro: string, status: number): NextResponse {
  return respostaJson({ ok: false, erro }, status);
}

/** Erro do Supabase -> resposta. Nunca expoe detalhe interno alem do necessario pra agir. */
export function erroDoBanco(error: unknown, contexto: string): NextResponse {
  const codigo = error instanceof ErroContas ? error.codigo : undefined;
  const mensagem = error instanceof Error ? error.message : String(error);
  console.error(`[wa-guard] configuracoes (${contexto}) falhou:`, codigo ?? "", mensagem);

  if (codigo === "23505") return erroJson("Esse usuário já existe.", 409);
  if (codigo === "42P01" || codigo === "PGRST205" || /painel_usuarios/.test(mensagem)) {
    return erroJson("Tabela painel_usuarios não encontrada: rode a migration 0008_painel_usuarios.sql no SQL Editor do Supabase.", 503);
  }
  return erroJson("Não foi possível salvar no banco agora. Tente de novo.", 502);
}

export async function lerCorpoJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}
