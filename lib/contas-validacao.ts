/**
 * Validacao (pura, sem banco) dos dados de conta que chegam na API de
 * Configuracoes. O servidor nunca confia no formulario: tudo passa por aqui.
 * As mesmas regras de usuario estao no CHECK da tabela (migration 0008).
 */

import { normalizarAreas, type Area } from "./areas.ts";
import { validarNovaSenha } from "./senha.ts";

export const REGEX_USUARIO = /^[a-z0-9._-]{3,32}$/;
export const NOME_MAXIMO = 80;

type Validado<T> = { ok: true; valor: T } | { ok: false; erro: string };

/** Minusculas e sem espaco: espacos nas pontas sao tirados, maiusculas viram minusculas, o resto e recusado. */
export function validarUsuario(bruto: unknown): Validado<string> {
  if (typeof bruto !== "string") return { ok: false, erro: "Informe o usuário." };
  const usuario = bruto.trim().toLowerCase();
  if (usuario === "admin") return { ok: false, erro: "O usuário \"admin\" é reservado." };
  if (!REGEX_USUARIO.test(usuario)) {
    return { ok: false, erro: "Usuário inválido: use de 3 a 32 caracteres entre letras minúsculas, números, ponto, hífen ou sublinhado, sem espaço." };
  }
  return { ok: true, valor: usuario };
}

export function validarNome(bruto: unknown): Validado<string> {
  if (typeof bruto !== "string" || !bruto.trim()) return { ok: false, erro: "Informe o nome." };
  const nome = bruto.trim().replace(/\s+/g, " ");
  if (nome.length > NOME_MAXIMO) return { ok: false, erro: `O nome pode ter no máximo ${NOME_MAXIMO} caracteres.` };
  return { ok: true, valor: nome };
}

export function validarAreas(bruto: unknown): Validado<Area[]> {
  try {
    return { ok: true, valor: normalizarAreas(bruto) };
  } catch (error) {
    return { ok: false, erro: error instanceof Error ? error.message : "Áreas inválidas." };
  }
}

export function validarSenha(bruto: unknown): Validado<string> {
  const erro = validarNovaSenha(bruto);
  return erro ? { ok: false, erro } : { ok: true, valor: bruto as string };
}

/** Id de conta vindo da URL (`/api/configuracoes/contas/[id]`). */
export function lerIdConta(bruto: unknown): number | null {
  if (typeof bruto !== "string" || !/^\d{1,15}$/.test(bruto)) return null;
  const id = Number(bruto);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export type NovaConta = { nome: string; usuario: string; senha: string; areas: Area[] };

export function validarNovaConta(corpo: unknown): Validado<NovaConta> {
  const dados = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  const nome = validarNome(dados.nome);
  if (!nome.ok) return nome;
  const usuario = validarUsuario(dados.usuario);
  if (!usuario.ok) return usuario;
  const senha = validarSenha(dados.senha);
  if (!senha.ok) return senha;
  const areas = validarAreas(dados.areas ?? []);
  if (!areas.ok) return areas;
  return { ok: true, valor: { nome: nome.valor, usuario: usuario.valor, senha: senha.valor, areas: areas.valor } };
}

export type AlteracaoPedida =
  | { acao: "areas"; areas: Area[] }
  | { acao: "senha"; senha: string }
  | { acao: "ativo"; ativo: boolean };

export function validarAlteracao(corpo: unknown): Validado<AlteracaoPedida> {
  const dados = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  switch (dados.acao) {
    case "areas": {
      const areas = validarAreas(dados.areas);
      return areas.ok ? { ok: true, valor: { acao: "areas", areas: areas.valor } } : areas;
    }
    case "senha": {
      const senha = validarSenha(dados.senha);
      return senha.ok ? { ok: true, valor: { acao: "senha", senha: senha.valor } } : senha;
    }
    case "ativo":
      if (typeof dados.ativo !== "boolean") return { ok: false, erro: "Informe ativo: true ou false." };
      return { ok: true, valor: { acao: "ativo", ativo: dados.ativo } };
    default:
      return { ok: false, erro: "Ação inválida (use areas, senha ou ativo)." };
  }
}
