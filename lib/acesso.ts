/**
 * Decisao de acesso do painel - o bloqueio que vale de verdade (runtime nodejs).
 *
 * Como funciona o "efeito imediato":
 *
 * - O cookie (lib/sessao.ts) diz so QUEM e a pessoa e a `sessao_versao` do login.
 * - A CADA requisicao de pagina, API ou server action, `resolverIdentidade` le a
 *   conta no banco: apagada, desativada ou com `sessao_versao` diferente da do
 *   cookie => sessao invalida (401/login). As areas tambem vem do banco nessa
 *   leitura, entao mudar areas vale na proxima requisicao.
 * - Trocar senha e desativar incrementam `sessao_versao` (ver API de
 *   Configuracoes), entao sessoes antigas nao "ressuscitam" ao reativar a conta.
 *
 * O middleware (edge) so confere a assinatura do cookie, sem banco - e uma
 * primeira barreira barata. A decisao final e sempre esta, no servidor.
 *
 * Dependencias injetadas (segredo, leitura da conta) pra testar sem banco nem Next.
 */

import { podeAcessar, regraDaRota, temArea, type Area, type Identidade } from "./areas.ts";
import type { ContaSessao } from "./contas.ts";
import { lerSessao } from "./sessao.ts";

export type DepsAcesso = {
  segredo: string;
  buscarContaPorId: (id: number) => Promise<ContaSessao | null>;
  agoraMs?: number;
};

export const ERRO_NAO_AUTENTICADO = "Sessão expirada ou encerrada. Recarregue a página para entrar de novo.";
export const ERRO_SEM_PERMISSAO = "Sua conta não tem acesso a esta área.";
export const ERRO_VERIFICACAO = "Não foi possível verificar o seu acesso agora. Tente de novo.";

export const NOME_ADMIN = "Administrador";

/**
 * Cookie -> identidade atual, conferida no banco. `null` = sem sessao valida
 * (token ausente/adulterado/vencido, conta apagada, desativada ou versao antiga).
 * Lanca se nao der pra decidir (SESSION_SECRET ausente, banco fora) - quem chama
 * trata como 503, nunca como "liberado".
 */
export async function resolverIdentidade(token: string | undefined | null, deps: DepsAcesso): Promise<Identidade | null> {
  const sessao = await lerSessao(token, deps.segredo, deps.agoraMs);
  if (!sessao) return null;

  if (sessao.conta === "admin") return { tipo: "admin", nome: NOME_ADMIN, usuario: "admin" };

  const conta = await deps.buscarContaPorId(sessao.conta);
  if (!conta || !conta.ativo || conta.sessao_versao !== sessao.versao) return null;

  return { tipo: "conta", id: conta.id, nome: conta.nome, usuario: conta.usuario, areas: conta.areas };
}

export type DecisaoAcesso =
  | { ok: true; identidade: Identidade }
  | { ok: false; status: 401; erro: string }
  | { ok: false; status: 403; erro: string; identidade: Identidade }
  | { ok: false; status: 503; erro: string };

async function decidir(token: string | undefined | null, deps: DepsAcesso, permitido: (identidade: Identidade) => boolean): Promise<DecisaoAcesso> {
  let identidade: Identidade | null;
  try {
    identidade = await resolverIdentidade(token, deps);
  } catch (error) {
    console.error("[wa-guard] verificacao de acesso falhou:", error instanceof Error ? error.message : error);
    return { ok: false, status: 503, erro: ERRO_VERIFICACAO };
  }
  if (!identidade) return { ok: false, status: 401, erro: ERRO_NAO_AUTENTICADO };
  if (!permitido(identidade)) return { ok: false, status: 403, erro: ERRO_SEM_PERMISSAO, identidade };
  return { ok: true, identidade };
}

/** Pagina ou rota de API, decidida pelo caminho (mapa em lib/areas.ts). */
export function decidirAcesso(token: string | undefined | null, caminho: string, deps: DepsAcesso): Promise<DecisaoAcesso> {
  return decidir(token, deps, (identidade) => podeAcessar(identidade, caminho));
}

/** Server actions (nao tem caminho proprio): decididas pela area. */
export function decidirAcessoArea(token: string | undefined | null, area: Area, deps: DepsAcesso): Promise<DecisaoAcesso> {
  return decidir(token, deps, (identidade) => temArea(identidade, area));
}

/** Atalho pros testes e pra quem so quer saber se a rota e protegida pelo painel. */
export function rotaUsaSessao(caminho: string): boolean {
  return regraDaRota(caminho).tipo !== "publica";
}
