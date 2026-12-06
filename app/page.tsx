import { redirect } from "next/navigation";

import { rotaInicial } from "@/lib/areas";
import { protegerPagina } from "@/lib/acesso-pagina";

export const dynamic = "force-dynamic";

/**
 * Raiz do painel: manda cada pessoa pra primeira area que ela pode ver (admin ->
 * /log). Tambem e o destino de "pagina sem permissao". Conta sem nenhuma area
 * fica aqui, com o aviso abaixo.
 */
export default async function Home() {
  const identidade = await protegerPagina("/");
  const destino = rotaInicial(identidade);
  if (destino) redirect(destino);

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <div className="rounded-xl border border-[#E3E8EF] bg-white p-5 shadow-sm">
        <h1 className="text-lg font-semibold text-[#1A2233]">Olá, {identidade.nome}</h1>
        <p className="mt-2 text-sm text-[#6B7280]">
          Sua conta ainda não tem nenhuma área liberada. Peça ao administrador para liberar o acesso.
        </p>
        <form action="/api/auth/logout" method="post" className="mt-4">
          <button
            type="submit"
            className="w-full rounded-lg border border-[#E3E8EF] px-3 py-2 text-sm font-medium text-[#1A2233] transition-colors hover:bg-[#F4F6F9]"
          >
            Sair
          </button>
        </form>
      </div>
    </main>
  );
}
