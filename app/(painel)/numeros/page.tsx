import { Page } from "@/components/Sidebar";
import { SubmitButton } from "@/components/ui";
import { adicionarNumero, removerNumero } from "@/app/actions";
import { supabase, type NumeroPermitido } from "@/lib/supabase";
import { protegerPagina } from "@/lib/acesso-pagina";

export const dynamic = "force-dynamic";

export default async function NumerosPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  await protegerPagina("/numeros");
  const { erro: erroDaUrl } = await searchParams;
  const { data, error } = await supabase()
    .from("wa_numeros_permitidos")
    .select("*")
    .order("criado_em", { ascending: false });

  const numeros = (data ?? []) as NumeroPermitido[];
  const erro = erroDaUrl ?? error?.message;

  return (
    <Page>
      <h1 className="mb-3 text-xl font-semibold">Numeros permitidos</h1>

      <form
        action={adicionarNumero}
        className="mb-4 rounded-lg border border-slate-200 bg-white p-3 shadow-sm"
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            name="numero"
            required
            inputMode="tel"
            placeholder="5521987654321"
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
          DDI + DDD + numero, so digitos. Numeros brasileiros sao checados com e sem o nono
          digito.
        </p>
      </form>

      {erro ? (
        <p className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>
      ) : null}

      {numeros.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Nenhum numero liberado ainda. Atencao: com a lista vazia, qualquer participante de um
          grupo monitorado sera removido ao mandar mensagem.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {numeros.map((numero) => (
            <li key={numero.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{numero.nome ?? "(sem nome)"}</p>
                <p className="truncate font-mono text-xs text-slate-500">{numero.numero}</p>
              </div>
              <form action={removerNumero}>
                <input type="hidden" name="id" value={numero.id} />
                <SubmitButton
                  confirmar={`Remover ${numero.nome ?? numero.numero} da lista de permitidos?`}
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
