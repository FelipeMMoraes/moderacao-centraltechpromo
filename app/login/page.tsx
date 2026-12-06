import Image from "next/image";

import { NOME_MARCA } from "@/lib/marca";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; next?: string }>;
}) {
  const { erro, next } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <form
        action="/api/auth/login"
        method="post"
        className="rounded-xl border border-[#E3E8EF] bg-white p-5 shadow-sm"
      >
        <Image
          src="/logo.png"
          alt={NOME_MARCA}
          width={512}
          height={512}
          priority
          className="mx-auto mb-4 h-24 w-auto"
        />

        <h1 className="text-lg font-semibold text-[#1A2233]">{NOME_MARCA}</h1>
        <p className="mt-1 text-sm text-[#6B7280]">Painel de moderação</p>

        <input type="hidden" name="next" value={next ?? ""} />

        <label className="mt-4 block text-sm font-medium text-[#1A2233]" htmlFor="usuario">
          Usuário
        </label>
        <input
          id="usuario"
          name="usuario"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          required
          className="mt-1 w-full rounded-lg border border-[#E3E8EF] px-3 py-2 text-[#1A2233] outline-none focus:border-[#2EB7DF]"
        />

        <label className="mt-3 block text-sm font-medium text-[#1A2233]" htmlFor="senha">
          Senha
        </label>
        <input
          id="senha"
          name="senha"
          type="password"
          autoComplete="current-password"
          required
          className="mt-1 w-full rounded-lg border border-[#E3E8EF] px-3 py-2 text-[#1A2233] outline-none focus:border-[#2EB7DF]"
        />

        {erro ? (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {erro}
          </p>
        ) : null}

        <button
          type="submit"
          className="mt-4 w-full rounded-lg bg-[#2EB7DF] px-3 py-2 font-medium text-white transition-colors hover:bg-[#1C9FC7]"
        >
          Entrar
        </button>
      </form>
    </main>
  );
}
