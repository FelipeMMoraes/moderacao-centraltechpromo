import { Page } from "@/components/Sidebar";
import { SeletorGrupos } from "@/components/SeletorGrupos";
import { SubmitButton } from "@/components/ui";
import { adicionarGrupo, removerGrupo } from "@/app/actions";
import { supabase, type GrupoMonitorado } from "@/lib/supabase";
import { protegerPagina } from "@/lib/acesso-pagina";

export const dynamic = "force-dynamic";

export default async function GruposPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  await protegerPagina("/grupos");
  const { erro: erroDaUrl } = await searchParams;
  const { data, error } = await supabase()
    .from("wa_grupos_monitorados")
    .select("*")
    .order("criado_em", { ascending: false });

  const grupos = (data ?? []) as GrupoMonitorado[];
  const erro = erroDaUrl ?? error?.message;

  return (
    <Page>
      <h1 className="mb-3 text-xl font-semibold">Grupos monitorados</h1>

      <SeletorGrupos monitorados={grupos.map((g) => g.group_jid)} />

      <details className="mb-4 rounded-lg border border-slate-200 bg-white shadow-sm">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700">
          Adicionar pelo JID manualmente
        </summary>
        <form action={adicionarGrupo} className="border-t border-slate-200 p-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              name="group_jid"
              required
              placeholder="120363xxxxxxxxxxxx@g.us"
              className="flex-1 rounded border border-slate-300 px-3 py-2 outline-none focus:border-slate-900"
            />
            <input
              name="nome"
              placeholder="Nome (opcional)"
              className="flex-1 rounded border border-slate-300 px-3 py-2 outline-none focus:border-slate-900"
            />
            <SubmitButton className="rounded bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800">
              Adicionar
            </SubmitButton>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Use quando o grupo não aparecer na busca automática (instância desconectada, grupo
            muito grande). O JID termina em <code>@g.us</code>.
          </p>
        </form>
      </details>

      {erro ? (
        <p className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>
      ) : null}

      <h2 className="mb-2 text-sm font-semibold text-slate-600">
        Monitorados agora ({grupos.length})
      </h2>

      {grupos.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Nenhum grupo monitorado ainda.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {grupos.map((grupo) => (
            <li key={grupo.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{grupo.nome ?? "(sem nome)"}</p>
                <p className="truncate font-mono text-xs text-slate-500">{grupo.group_jid}</p>
              </div>
              <form action={removerGrupo}>
                <input type="hidden" name="id" value={grupo.id} />
                <SubmitButton
                  confirmar={`Parar de monitorar ${grupo.nome ?? grupo.group_jid}?`}
                  className="rounded border border-red-200 px-3 py-2 text-sm text-red-700 hover:bg-red-50"
                >
                  Excluir
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
