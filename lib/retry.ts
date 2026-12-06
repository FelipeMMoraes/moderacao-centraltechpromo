/**
 * Retry curto para consultas de leitura ao Supabase.
 *
 * Pensado para a rajada de eventos do webhook: uma falha de rede/timeout passageira
 * tende a se resolver sozinha em menos de 1 segundo. So faz sentido em cima de
 * leituras (idempotentes) - nunca usar isto em cima de um insert/update/delete.
 */

const ATRASOS_PADRAO_MS = [300, 600];

/** Formato minimo que o resultado de uma query do supabase-js sempre tem. */
type ComErro = { error: unknown };

/**
 * Chama `tentativa()` e, se o resultado vier com `error`, tenta de novo ate
 * `atrasosMs.length` vezes, esperando o atraso correspondente antes de cada
 * repeticao. Devolve o primeiro resultado sem erro, ou o ultimo (com erro) se
 * todas as tentativas falharem.
 *
 * Sem distincao entre "erro de rede" e "erro de dado": repetir uma leitura que
 * falhou por outro motivo (RLS, coluna errada) e inofensivo - so soma no maximo
 * ~900ms antes de cair no mesmo erro de sempre - e evita a complexidade de
 * classificar o erro do supabase-js so para este caso.
 *
 * `PromiseLike`, nao `Promise`: uma query do supabase-js (`PostgrestFilterBuilder`)
 * so implementa `.then()` - e "thenable", mas nao tem `.catch`/`.finally` como um
 * Promise de verdade. `await` funciona em qualquer PromiseLike, entao a assinatura
 * aceita a query direto (`() => query`), sem precisar de um `await` a mais dentro
 * do callback.
 */
export async function comRetry<T extends ComErro>(
  tentativa: () => PromiseLike<T>,
  atrasosMs: readonly number[] = ATRASOS_PADRAO_MS,
): Promise<T> {
  let resultado = await tentativa();

  for (const atraso of atrasosMs) {
    if (!resultado.error) return resultado;
    await new Promise((resolve) => setTimeout(resolve, atraso));
    resultado = await tentativa();
  }

  return resultado;
}
