/**
 * Login do painel: conta "admin" (ADMIN_PANEL_PASSWORD da env, fora do banco) ou
 * conta de `painel_usuarios` (senha com scrypt - lib/senha.ts).
 *
 * Qualquer falha - usuario inexistente, senha errada, conta desativada - devolve o
 * MESMO resultado e leva o mesmo tempo (a senha e verificada mesmo quando o usuario
 * nao existe ou esta desativado), pra tela nao revelar quais usuarios existem.
 *
 * Dependencias injetadas pra testar sem banco.
 */

import { createHash, timingSafeEqual } from "node:crypto";

import type { Identidade } from "./areas.ts";
import type { ContaComHash } from "./contas.ts";
import { NOME_ADMIN } from "./acesso.ts";
import { hashParaUsuarioInexistente, verificarSenha } from "./senha.ts";

export const USUARIO_ADMIN = "admin";
export const ERRO_LOGIN = "Usuário ou senha inválidos.";

export type DepsLogin = {
  senhaAdmin: string | undefined;
  buscarContaPorUsuario: (usuario: string) => Promise<ContaComHash | null>;
};

export type ResultadoLogin =
  | { ok: true; identidade: Identidade; sessao: { conta: "admin" | number; versao: number } }
  | { ok: false };

/** Comparacao em tempo constante de duas strings de tamanho qualquer (compara os SHA-256). */
function iguaisTempoConstante(a: string, b: string): boolean {
  const da = createHash("sha256").update(a, "utf8").digest();
  const db = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, db);
}

export function normalizarUsuario(usuario: unknown): string {
  return typeof usuario === "string" ? usuario.trim().toLowerCase() : "";
}

export async function autenticar(usuarioBruto: unknown, senha: unknown, deps: DepsLogin): Promise<ResultadoLogin> {
  const usuario = normalizarUsuario(usuarioBruto);
  const senhaTexto = typeof senha === "string" ? senha : "";

  if (usuario === USUARIO_ADMIN) {
    const senhaAdmin = deps.senhaAdmin ?? "";
    // Sem ADMIN_PANEL_PASSWORD configurada, ninguem entra como admin (nem com senha vazia).
    const ok = senhaAdmin.length > 0 && senhaTexto.length > 0 && iguaisTempoConstante(senhaTexto, senhaAdmin);
    if (!ok) return { ok: false };
    return { ok: true, identidade: { tipo: "admin", nome: NOME_ADMIN, usuario: "admin" }, sessao: { conta: "admin", versao: 0 } };
  }

  const conta = usuario ? await deps.buscarContaPorUsuario(usuario) : null;
  const hash = conta?.senha_hash ?? (await hashParaUsuarioInexistente());
  const senhaOk = await verificarSenha(senhaTexto, hash);

  if (!conta || !senhaOk || !conta.ativo) return { ok: false };

  return {
    ok: true,
    identidade: { tipo: "conta", id: conta.id, nome: conta.nome, usuario: conta.usuario, areas: conta.areas },
    sessao: { conta: conta.id, versao: conta.sessao_versao },
  };
}
