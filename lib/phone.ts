/** Normalizacao de numeros de telefone para casar com a lista de permitidos. */

/** Remove tudo que nao for digito (aceita "+55 (21) 98765-4321"). */
export function normalizarNumero(input: string): string {
  return input.replace(/\D/g, "");
}

/**
 * Variantes a consultar na lista de permitidos.
 *
 * Celulares brasileiros circulam em dois formatos: com o nono digito
 * (55 + DDD + 9 + 8 digitos = 13) e sem ele (55 + DDD + 8 digitos = 12).
 * O WhatsApp pode entregar um formato e o cadastro ter o outro, entao
 * consultamos os dois para nao remover alguem que esta autorizado.
 */
export function variantesNumero(numero: string): string[] {
  const digits = normalizarNumero(numero);
  if (digits === "") return [];

  const variants = new Set<string>([digits]);

  if (digits.startsWith("55")) {
    const ddd = digits.slice(2, 4);
    const resto = digits.slice(4);
    if (resto.length === 9 && resto.startsWith("9")) {
      variants.add(`55${ddd}${resto.slice(1)}`); // remove o nono digito
    } else if (resto.length === 8) {
      variants.add(`55${ddd}9${resto}`); // adiciona o nono digito
    }
  }

  return Array.from(variants);
}
