import { Sidebar, type ItemMenu } from "@/components/Sidebar";
import { identidadeDoLayout } from "@/lib/acesso-pagina";
import { areasDoMenu, DEFINICOES_AREAS } from "@/lib/areas";

export const dynamic = "force-dynamic";

/**
 * Layout compartilhado por todas as rotas do painel autenticado (grupos, numeros,
 * log, configuracoes) - um grupo de rotas `(painel)`, que nao adiciona segmento
 * nenhum na URL (continuam em /grupos, /log, etc.).
 *
 * A Sidebar mora AQUI (nao em cada page.tsx) de proposito: o Next so remonta o
 * que muda entre navegacoes dentro do mesmo layout - a Sidebar (e o estado de
 * quais grupos estao abertos) sobrevive a troca de pagina em vez de resetar a
 * cada clique. /login e / ficam FORA deste grupo, sem sidebar.
 *
 * O menu mostra so as areas da conta (lido do banco a cada requisicao). Isso e
 * cosmetico: quem bloqueia e o `protegerPagina` de cada page.tsx.
 *
 * `md:pl-64` da o espaco pra sidebar fixa (16rem de largura) em telas medias+;
 * `pt-14` da o espaco pra barra fixa do topo no mobile (a sidebar vira um drawer
 * la, nao ocupa espaco no layout).
 */
export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const identidade = await identidadeDoLayout();
  const itens: ItemMenu[] = areasDoMenu(identidade).map((area) => {
    const definicao = DEFINICOES_AREAS[area];
    return { href: definicao.inicio, label: definicao.rotulo, secao: definicao.secao };
  });

  return (
    <div className="min-h-screen">
      <Sidebar itens={itens} admin={identidade.tipo === "admin"} nome={identidade.nome} />
      <div className="pt-14 md:pl-64 md:pt-0">{children}</div>
    </div>
  );
}
