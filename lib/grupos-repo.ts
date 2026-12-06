/**
 * Acesso a `wa_grupos_monitorados`.
 *
 * Separado das server actions para poder ser testado direto, sem o protocolo de
 * Server Actions do Next no meio.
 */

import { comRetry } from "./retry.ts";
import { supabase } from "./supabase.ts";

export type ResultadoRepo = { ok: true } | { ok: false; erro: string };

/** Por quanto tempo `jidsMonitorados` reaproveita a ultima lista lida, sem consultar o banco de novo. */
const CACHE_TTL_MS = 60_000;

/**
 * Cache em memoria, no escopo do modulo (nao dentro de nenhuma funcao) - por isso
 * sobrevive entre chamadas, mas so dentro do mesmo processo/container. Cada
 * container da Vercel tem o seu; um relance de trafego pode ver o cache ainda frio
 * num container novo, o que e aceitavel (mesmo raciocinio do TTL abaixo).
 */
let cacheJids: { jids: Set<string>; buscadoEm: number } | null = null;

export type ResultadoJids = { ok: true; jids: Set<string> } | { ok: false; erro: string };

/**
 * JIDs de todos os grupos monitorados agora, com cache de 60s.
 *
 * Existe para o webhook nao bater no Supabase a cada evento recebido: a lista muda
 * raramente - e cadastrada a mao em `/grupos` - entao vale reaproveitar por 1
 * minuto. Pior caso: um grupo recem-cadastrado demora ate 60s para comecar a ser
 * moderado, o que e aceitavel frente ao ganho no caso comum (rajada de eventos,
 * varios do mesmo grupo, dentro da janela).
 *
 * Falhas passageiras de rede/timeout na consulta sao tentadas de novo antes de
 * desistir - ver `comRetry`.
 */
export async function jidsMonitorados(): Promise<ResultadoJids> {
  const agora = Date.now();
  if (cacheJids && agora - cacheJids.buscadoEm < CACHE_TTL_MS) {
    return { ok: true, jids: cacheJids.jids };
  }

  const resultado = await comRetry(() =>
    supabase().from("wa_grupos_monitorados").select("group_jid"),
  );

  if (resultado.error) return { ok: false, erro: resultado.error.message };

  const jids = new Set((resultado.data ?? []).map((linha) => linha.group_jid));
  cacheJids = { jids, buscadoEm: agora };
  return { ok: true, jids };
}

/**
 * So para os testes: zera o cache para o proximo `jidsMonitorados()` ir ao banco de
 * novo, em vez de um teste vazar cache quente para o proximo.
 */
export function _resetCacheJidsParaTeste(): void {
  cacheJids = null;
}

/**
 * Passa a monitorar o grupo.
 *
 * upsert em vez de insert: marcar duas vezes (dois cliques rapidos, ou um grupo que
 * ja estava na lista) nao pode virar erro de chave duplicada.
 */
export async function monitorarGrupo(jid: string, nome: string | null): Promise<ResultadoRepo> {
  const { error } = await supabase()
    .from("wa_grupos_monitorados")
    .upsert({ group_jid: jid, nome }, { onConflict: "group_jid" });

  return error ? { ok: false, erro: error.message } : { ok: true };
}

/** Para de monitorar. Remover algo que ja nao esta la nao e erro. */
export async function desmonitorarGrupo(jid: string): Promise<ResultadoRepo> {
  const { error } = await supabase()
    .from("wa_grupos_monitorados")
    .delete()
    .eq("group_jid", jid);

  return error ? { ok: false, erro: error.message } : { ok: true };
}

/**
 * Versao em lote de `monitorarGrupo`.
 *
 * Um upsert com array vira uma requisicao so no PostgREST, em vez de 91 - poupa o
 * rate limit e evita marcar metade da lista se a conexao cair no meio.
 */
export async function monitorarGrupos(
  grupos: { jid: string; nome: string | null }[],
): Promise<ResultadoRepo> {
  if (grupos.length === 0) return { ok: true };

  const { error } = await supabase()
    .from("wa_grupos_monitorados")
    .upsert(
      grupos.map(({ jid, nome }) => ({ group_jid: jid, nome })),
      { onConflict: "group_jid" },
    );

  return error ? { ok: false, erro: error.message } : { ok: true };
}

/** Versao em lote de `desmonitorarGrupo`. JIDs que nao estao la sao ignorados. */
export async function desmonitorarGrupos(jids: string[]): Promise<ResultadoRepo> {
  if (jids.length === 0) return { ok: true };

  const { error } = await supabase()
    .from("wa_grupos_monitorados")
    .delete()
    .in("group_jid", jids);

  return error ? { ok: false, erro: error.message } : { ok: true };
}
