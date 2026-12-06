import { Page } from "@/components/Sidebar";
import { ConfiguracoesContas } from "@/components/ConfiguracoesContas";
import { protegerPagina } from "@/lib/acesso-pagina";
import { listarContas, type ContaPainel } from "@/lib/contas";

export const dynamic = "force-dynamic";

/** Contas do painel - so o admin (ROTAS_ADMIN em lib/areas.ts). */
export default async function ConfiguracoesPage() {
  await protegerPagina("/configuracoes");

  let contas: ContaPainel[] = [];
  let erro: string | null = null;
  try {
    contas = await listarContas();
  } catch (error) {
    console.error("[wa-guard] /configuracoes:", error instanceof Error ? error.message : error);
    erro =
      "Não foi possível ler as contas. Se a tabela painel_usuarios ainda não existe, rode a migration 0008_painel_usuarios.sql no SQL Editor do Supabase.";
  }

  return (
    <Page>
      <ConfiguracoesContas contasIniciais={contas} erroInicial={erro} />
    </Page>
  );
}
