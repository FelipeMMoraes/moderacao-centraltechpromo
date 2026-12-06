"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { ROTULOS_SECAO, type SecaoMenu } from "@/lib/areas";
import { NOME_MARCA } from "@/lib/marca";

/**
 * Menu lateral do painel. Montado UMA VEZ em app/(painel)/layout.tsx - as paginas dentro do
 * grupo de rotas `(painel)` nao remontam o layout ao navegar entre si, entao o
 * estado de grupo aberto/fechado sobrevive a navegacao (useState aqui, sem
 * precisar de banco/URL pra isso).
 *
 * Rota atual vem de `usePathname()`, nao mais de uma prop `atual` passada por
 * cada pagina - uma fonte a menos pra desatualizar quando uma rota muda.
 */

/*
 * Os itens vem do servidor (layout), JA filtrados pelas areas da conta
 * (`areasDoMenu` em lib/areas.ts): grupo sem item some. Esconder item aqui e so
 * cosmetico - o bloqueio de verdade e no servidor (lib/acesso.ts).
 */

export type ItemMenu = { href: string; label: string; secao: SecaoMenu };
type GrupoMenu = { id: SecaoMenu; label: string; itens: ItemMenu[] };

export type PropsSidebar = {
  itens: ItemMenu[];
  /** So o admin ve o link "Configuracoes". */
  admin: boolean;
  nome: string;
};

const ITEM_CONFIGURACOES = { href: "/configuracoes", label: "Configurações" };

function grupoDaSecao(itens: ItemMenu[], secao: SecaoMenu): GrupoMenu {
  return { id: secao, label: ROTULOS_SECAO[secao], itens: itens.filter((item) => item.secao === secao) };
}

function grupoContemAtivo(grupo: GrupoMenu, pathname: string): boolean {
  return grupo.itens.some((item) => item.href === pathname);
}

export function Sidebar({ itens, admin, nome }: PropsSidebar) {
  const pathname = usePathname();
  const GRUPOS = [grupoDaSecao(itens, "whatsapp")];

  // Grupo unico (WhatsApp): comeca aberto.
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set(GRUPOS.map((g) => g.id)));
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);

  useEffect(() => {
    // Ao navegar pra dentro de um grupo, garante que ele fica aberto - sem forcar
    // fechado nenhum outro grupo que o usuario tenha aberto manualmente antes.
    const grupoAtivo = GRUPOS.find((g) => grupoContemAtivo(g, pathname));
    if (grupoAtivo) {
      setAbertos((atual) => (atual.has(grupoAtivo.id) ? atual : new Set(atual).add(grupoAtivo.id)));
    }
    setMenuMobileAberto(false);
  }, [pathname]);

  function alternarGrupo(id: string) {
    setAbertos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  }

  return (
    <>
      {/* Barra fixa no topo, so mobile - hamburguer abre o drawer abaixo. */}
      <div className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-2 border-b border-[#152244] bg-[#0F1B2B] px-3 md:hidden">
        <button
          type="button"
          onClick={() => setMenuMobileAberto(true)}
          aria-label="Abrir menu"
          className="rounded-lg p-2 text-[#E5EEF5] hover:bg-[#152244]"
        >
          <IconeMenu />
        </button>
        <Image src="/logo.png" alt={NOME_MARCA} width={512} height={512} className="h-6 w-auto" />
        <span className="text-sm font-semibold text-[#E5EEF5]">{NOME_MARCA}</span>
      </div>

      {/* Sidebar fixa, sempre visivel - desktop/tablet. */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-[#152244] bg-[#0F1B2B] md:flex">
        <ConteudoSidebar
          pathname={pathname}
          abertos={abertos}
          onAlternarGrupo={alternarGrupo}
          itens={itens}
          admin={admin}
          nome={nome}
        />
      </aside>

      {/* Drawer mobile - overlay com fundo escurecido, fecha ao clicar fora ou navegar. */}
      {menuMobileAberto ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMenuMobileAberto(false)}
            aria-hidden
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-[#0F1B2B] shadow-xl">
            <ConteudoSidebar
              pathname={pathname}
              abertos={abertos}
              onAlternarGrupo={alternarGrupo}
              itens={itens}
              admin={admin}
              nome={nome}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}

function ConteudoSidebar({
  pathname,
  abertos,
  onAlternarGrupo,
  itens,
  admin,
  nome,
}: {
  pathname: string;
  abertos: Set<string>;
  onAlternarGrupo: (id: string) => void;
} & PropsSidebar) {
  const whatsapp = grupoDaSecao(itens, "whatsapp");

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-[#152244] px-4 py-4">
        <Image src="/logo.png" alt={NOME_MARCA} width={512} height={512} priority className="h-7 w-auto" />
        <span className="text-sm font-semibold text-[#E5EEF5]">{NOME_MARCA}</span>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {whatsapp.itens.length > 0 ? (
          <GrupoExpansivel
            grupo={whatsapp}
            pathname={pathname}
            aberto={abertos.has("whatsapp")}
            onAlternar={() => onAlternarGrupo("whatsapp")}
          />
        ) : null}
      </nav>

      <div className="shrink-0 space-y-0.5 border-t border-[#152244] p-3">
        {admin ? <ItemSidebar item={ITEM_CONFIGURACOES} ativo={pathname === ITEM_CONFIGURACOES.href} /> : null}
        <p className="truncate px-3 pt-1 text-xs text-[#E5EEF5]/50" title={nome}>
          {nome}
        </p>
        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            className="w-full rounded-lg px-3 py-2 text-left text-sm text-[#E5EEF5]/70 transition-colors hover:bg-[#152244] hover:text-[#E5EEF5]"
          >
            Sair
          </button>
        </form>
      </div>
    </>
  );
}

function GrupoExpansivel({
  grupo,
  pathname,
  aberto,
  onAlternar,
}: {
  grupo: GrupoMenu;
  pathname: string;
  aberto: boolean;
  onAlternar: () => void;
}) {
  const contemAtivo = grupoContemAtivo(grupo, pathname);

  return (
    <div>
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={aberto}
        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          contemAtivo ? "bg-[#152244] text-[#76C7E5]" : "text-[#76C7E5] hover:bg-[#152244]"
        }`}
      >
        <span>{grupo.label}</span>
        <IconeSeta aberto={aberto} />
      </button>

      {aberto ? (
        <div className="mt-1 space-y-0.5 pl-3">
          {grupo.itens.map((item) => (
            <ItemSidebar key={item.href} item={item} ativo={item.href === pathname} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ItemSidebar({ item, ativo }: { item: { href: string; label: string }; ativo: boolean }) {
  return (
    <Link
      href={item.href}
      className={`block rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        ativo ? "bg-[#2EB7DF] text-white" : "text-[#E5EEF5] hover:bg-[#152244]"
      }`}
    >
      {item.label}
    </Link>
  );
}

function IconeMenu() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

function IconeSeta({ aberto }: { aberto: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={`h-4 w-4 shrink-0 transition-transform duration-150 ${aberto ? "rotate-90" : ""}`}
      aria-hidden
    >
      <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Container de conteudo de cada pagina do painel - `max-w-[1400px]` com padding
 * lateral responsivo, pra nunca colar nas bordas em telas grandes nem quebrar no
 * mobile.
 */
export function Page({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-[1400px] px-4 py-4 sm:px-6 lg:px-8">{children}</main>;
}
