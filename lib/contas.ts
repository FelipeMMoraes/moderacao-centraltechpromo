/**
 * Contas do painel (tabela `painel_usuarios`, migration 0008) - acesso pelo
 * Supabase com a service role (lib/supabase.ts). A conta "admin" NAO esta aqui:
 * ela vem da env (ADMIN_PANEL_PASSWORD) e e tratada em lib/login.ts / lib/acesso.ts.
 *
 * `senha_hash` so sai deste arquivo em `buscarContaPorUsuario` (login). Listagem,
 * leitura por id e as respostas da API de Configuracoes nunca carregam o hash.
 */

import { AREAS, ehArea, type Area } from "./areas.ts";
import { supabase } from "./supabase.ts";

export const TABELA_CONTAS = "painel_usuarios";

export type ContaPainel = {
  id: number;
  nome: string;
  usuario: string;
  areas: Area[];
  ativo: boolean;
  sessao_versao: number;
  ultimo_login: string | null;
  criado_em: string;
};

export type ContaComHash = ContaPainel & { senha_hash: string };

/** O minimo que a checagem de acesso precisa a cada requisicao. */
export type ContaSessao = Pick<ContaPainel, "id" | "nome" | "usuario" | "areas" | "ativo" | "sessao_versao">;

const COLUNAS_PUBLICAS = "id, nome, usuario, areas, ativo, sessao_versao, ultimo_login, criado_em";
const COLUNAS_SESSAO = "id, nome, usuario, areas, ativo, sessao_versao";

/** Areas vindas do banco: descarta chave que o codigo nao conhece mais (nunca vira permissao). */
function areasDoBanco(valor: unknown): Area[] {
  if (!Array.isArray(valor)) return [];
  return AREAS.filter((area) => valor.some((v) => v === area && ehArea(v)));
}

function normalizarLinha<T extends { areas?: unknown }>(linha: T): T & { areas: Area[] } {
  return { ...linha, areas: areasDoBanco(linha.areas) };
}

export class ErroContas extends Error {
  // Campo declarado (nao "parameter property"): o type stripping do `node --test` nao aceita esse atalho.
  readonly codigo: string | undefined;

  constructor(mensagem: string, codigo?: string) {
    super(mensagem);
    this.codigo = codigo;
  }
}

function falhou(error: { message: string; code?: string }): never {
  throw new ErroContas(error.message, error.code);
}

export async function buscarContaPorId(id: number): Promise<ContaSessao | null> {
  const { data, error } = await supabase().from(TABELA_CONTAS).select(COLUNAS_SESSAO).eq("id", id).maybeSingle();
  if (error) falhou(error);
  return data ? normalizarLinha(data as ContaSessao) : null;
}

export async function buscarContaPorUsuario(usuario: string): Promise<ContaComHash | null> {
  const { data, error } = await supabase()
    .from(TABELA_CONTAS)
    .select(`${COLUNAS_PUBLICAS}, senha_hash`)
    .eq("usuario", usuario)
    .maybeSingle();
  if (error) falhou(error);
  return data ? normalizarLinha(data as ContaComHash) : null;
}

export async function listarContas(): Promise<ContaPainel[]> {
  const { data, error } = await supabase().from(TABELA_CONTAS).select(COLUNAS_PUBLICAS).order("nome", { ascending: true });
  if (error) falhou(error);
  return ((data ?? []) as ContaPainel[]).map(normalizarLinha);
}

export async function criarConta(nova: { nome: string; usuario: string; senha_hash: string; areas: Area[] }): Promise<ContaPainel> {
  const { data, error } = await supabase().from(TABELA_CONTAS).insert(nova).select(COLUNAS_PUBLICAS).single();
  if (error) falhou(error);
  return normalizarLinha(data as ContaPainel);
}

export type AlteracaoConta = Partial<{ areas: Area[]; senha_hash: string; ativo: boolean; sessao_versao: number }>;

export async function atualizarConta(id: number, alteracao: AlteracaoConta): Promise<ContaPainel | null> {
  const { data, error } = await supabase()
    .from(TABELA_CONTAS)
    .update({ ...alteracao, atualizado_em: new Date().toISOString() })
    .eq("id", id)
    .select(COLUNAS_PUBLICAS)
    .maybeSingle();
  if (error) falhou(error);
  return data ? normalizarLinha(data as ContaPainel) : null;
}

export async function apagarConta(id: number): Promise<boolean> {
  const { data, error } = await supabase().from(TABELA_CONTAS).delete().eq("id", id).select("id");
  if (error) falhou(error);
  return Array.isArray(data) && data.length > 0;
}

/** Falha aqui nao derruba o login - e so informativo ("ultimo login" em Configuracoes). */
export async function registrarLogin(id: number): Promise<void> {
  const { error } = await supabase().from(TABELA_CONTAS).update({ ultimo_login: new Date().toISOString() }).eq("id", id);
  if (error) console.error("[wa-guard] registrarLogin falhou:", error.message);
}
