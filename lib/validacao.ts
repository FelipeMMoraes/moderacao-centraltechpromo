/** Validacao dos formularios do painel, separada das server actions para poder testar. */

import { normalizarNumero } from "./phone.ts";

export type Validacao<T> = { ok: true; valor: T } | { ok: false; erro: string };

export function validarGroupJid(input: string): Validacao<string> {
  const valor = input.trim();
  if (!valor) return { ok: false, erro: "Informe o JID do grupo." };
  if (!valor.toLowerCase().endsWith("@g.us")) {
    return { ok: false, erro: "O JID de um grupo termina em @g.us (ex: 120363...@g.us)." };
  }
  if (!/^\d+(-\d+)?@g\.us$/i.test(valor)) {
    return { ok: false, erro: "JID invalido. Use o valor exato retornado por GET /group/list." };
  }
  return { ok: true, valor };
}

export function validarNumero(input: string): Validacao<string> {
  const valor = normalizarNumero(input);
  if (!valor) return { ok: false, erro: "Informe o numero." };
  if (valor.length < 10 || valor.length > 15) {
    return {
      ok: false,
      erro: "Use o formato internacional so com digitos, ex: 5521987654321 (DDI + DDD + numero).",
    };
  }
  return { ok: true, valor };
}

/** Nome e opcional: string vazia vira null para nao gravar "" no banco. */
export function normalizarNome(input: string): string | null {
  const valor = input.trim();
  return valor === "" ? null : valor;
}
