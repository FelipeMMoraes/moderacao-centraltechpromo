import Link from "next/link";

import { Page } from "@/components/Sidebar";
import { agruparPorRajada } from "@/lib/rajadas";
import { supabase, type GrupoMonitorado, type ModeracaoLog } from "@/lib/supabase";
import { protegerPagina } from "@/lib/acesso-pagina";

export const dynamic = "force-dynamic";

const POR_PAGINA = 100;
const FUSO = "America/Sao_Paulo";

const CORES: Record<string, string> = {
  mensagem_apagada: "bg-amber-100 text-amber-800",
  participante_removido: "bg-red-100 text-red-800",
  erro: "bg-slate-200 text-slate-700",
  dry_run: "bg-violet-100 text-violet-800",
  debug_payload: "bg-sky-100 text-sky-800",
};

const ROTULOS: Record<string, string> = {
  mensagem_apagada: "mensagem apagada",
  participante_removido: "removido do grupo",
  erro: "erro",
  dry_run: "simulacao (dry run)",
  debug_payload: "payload (debug)",
};

function formatarData(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: FUSO,
  }).format(new Date(iso));
}

function formatarHora(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: FUSO }).format(
    new Date(iso),
  );
}

/** Monta a querystring preservando os filtros ao trocar de pagina. */
function comPagina(params: Record<string, string | undefined>, pagina: number): string {
  const query = new URLSearchParams();
  for (const [chave, valor] of Object.entries(params)) {
    if (valor) query.set(chave, valor);
  }
  if (pagina > 0) query.set("pagina", String(pagina));
  const texto = query.toString();
  return texto ? `/log?${texto}` : "/log";
}

/** Uma entrada do log. Extraida para o card de rajada renderizar o mesmo conteudo. */
function LinhaLog({
  log,
  nomePorJid,
}: {
  log: ModeracaoLog;
  nomePorJid: Map<string, string>;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded px-2 py-0.5 text-xs font-medium ${
            CORES[log.acao] ?? "bg-slate-200 text-slate-700"
          }`}
        >
          {ROTULOS[log.acao] ?? log.acao}
        </span>
        <span className="font-mono text-sm">{log.numero}</span>
        <span className="ml-auto text-xs text-slate-500">{formatarData(log.criado_em)}</span>
      </div>
      <p className="mt-1 truncate text-xs text-slate-500">
        {nomePorJid.get(log.group_jid) ?? log.group_jid}
      </p>
      {log.mensagem_texto ? (
        <p className="mt-1 break-words rounded bg-slate-50 px-2 py-1 text-sm">
          {log.mensagem_texto}
        </p>
      ) : null}
      {log.detalhe ? (
        <p className="mt-1 break-words text-xs text-slate-500">{log.detalhe}</p>
      ) : null}
    </>
  );
}

export default async function LogPage({
  searchParams,
}: {
  searchParams: Promise<{ grupo?: string; de?: string; ate?: string; pagina?: string }>;
}) {
  await protegerPagina("/log");
  const parametros = await searchParams;
  const { grupo, de, ate } = parametros;
  const pagina = Math.max(0, Number(parametros.pagina ?? 0) || 0);

  const db = supabase();

  let query = db
    .from("wa_moderacao_log")
    .select("*")
    .order("criado_em", { ascending: false })
    .range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1);

  if (grupo) query = query.eq("group_jid", grupo);
  if (de) query = query.gte("criado_em", `${de}T00:00:00`);
  // `ate` e inclusivo para o usuario, entao filtramos ate o fim do dia.
  if (ate) query = query.lte("criado_em", `${ate}T23:59:59.999`);

  const [{ data: logsData, error }, { data: gruposData }] = await Promise.all([
    query,
    db.from("wa_grupos_monitorados").select("*").order("nome"),
  ]);

  const logs = (logsData ?? []) as ModeracaoLog[];
  const grupos = (gruposData ?? []) as GrupoMonitorado[];
  const nomePorJid = new Map(grupos.map((g) => [g.group_jid, g.nome ?? g.group_jid]));

  const filtros = { grupo, de, ate };

  // Rajada = 2+ grupos atingidos encadeados dentro da janela de 60s. Vira um card
  // unico em vez de N linhas iguais; o resto continua uma linha por evento.
  const blocos = agruparPorRajada(logs);

  return (
    <Page>
      <h1 className="mb-3 text-xl font-semibold">Log de moderacao</h1>

      <form
        method="get"
        className="mb-4 rounded-lg border border-slate-200 bg-white p-3 shadow-sm"
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <label className="sm:col-span-2">
            <span className="text-xs font-medium text-slate-500">Grupo</span>
            <select
              name="grupo"
              defaultValue={grupo ?? ""}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
            >
              <option value="">Todos</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.group_jid}>
                  {g.nome ?? g.group_jid}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="text-xs font-medium text-slate-500">De</span>
            <input
              type="date"
              name="de"
              defaultValue={de ?? ""}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <label>
            <span className="text-xs font-medium text-slate-500">Ate</span>
            <input
              type="date"
              name="ate"
              defaultValue={ate ?? ""}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
        </div>
        <div className="mt-2 flex gap-2">
          <button
            type="submit"
            className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Filtrar
          </button>
          <Link
            href="/log"
            className="rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100"
          >
            Limpar
          </Link>
        </div>
      </form>

      {error ? (
        <p className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error.message}</p>
      ) : null}

      {logs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Nenhum registro para esse filtro.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {blocos.map((bloco) =>
            bloco.tipo === "linha" ? (
              <li key={bloco.item.id} className="p-3">
                <LinhaLog log={bloco.item} nomePorJid={nomePorJid} />
              </li>
            ) : (
              <li key={`rajada-${bloco.itens[0].id}`} className="bg-red-50">
                <details>
                  <summary className="cursor-pointer p-3 text-sm font-medium text-red-800 hover:bg-red-100">
                    🚨 {bloco.grupos} grupos atingidos às{" "}
                    {formatarHora(bloco.itens[bloco.itens.length - 1].criado_em)}
                    <span className="ml-2 font-normal text-red-700">
                      — {bloco.itens.length} registros, expandir para ver detalhes
                    </span>
                  </summary>
                  <ul className="divide-y divide-red-200 border-t border-red-200 bg-white">
                    {bloco.itens.map((log) => (
                      <li key={log.id} className="p-3">
                        <LinhaLog log={log} nomePorJid={nomePorJid} />
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ),
          )}
        </ul>
      )}

      <div className="mt-3 flex items-center justify-between text-sm">
        {pagina > 0 ? (
          <Link href={comPagina(filtros, pagina - 1)} className="text-slate-700 underline">
            Anterior
          </Link>
        ) : (
          <span />
        )}
        {logs.length === POR_PAGINA ? (
          <Link href={comPagina(filtros, pagina + 1)} className="text-slate-700 underline">
            Proxima
          </Link>
        ) : (
          <span />
        )}
      </div>
    </Page>
  );
}
