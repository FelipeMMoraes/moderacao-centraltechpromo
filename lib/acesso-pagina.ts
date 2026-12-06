/**
 * Guarda das PAGINAS e SERVER ACTIONS do painel (runtime nodejs, server components).
 *
 * - `protegerPagina("/rota")` no topo de cada page.tsx: sem sessao -> /login;
 *   sem a area -> primeira area permitida (ou "/", que explica que a conta nao
 *   tem area nenhuma). tests/areas.test.ts confere que toda pagina chama isto com
 *   a propria rota.
 * - `verificarAcao(area)` no topo de cada server action: action e um endpoint POST
 *   como qualquer outro (da pra chamar sem passar pela pagina), entao precisa da
 *   propria checagem.
 *
 * A conta e lida do banco a cada requisicao (efeito imediato - ver lib/acesso.ts).
 * `cache` do React so evita ler DUAS vezes na mesma renderizacao (layout + pagina).
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { decidirAcesso, decidirAcessoArea, ERRO_VERIFICACAO, type DepsAcesso } from "./acesso.ts";
import { rotaInicial, type Area, type Identidade } from "./areas.ts";
import { buscarContaPorId } from "./contas.ts";
import { env } from "./env.ts";
import { COOKIE_SESSAO } from "./sessao.ts";

const buscarContaDaRenderizacao = cache(buscarContaPorId);

function deps(): DepsAcesso {
  return { segredo: env.sessionSecret, buscarContaPorId: buscarContaDaRenderizacao };
}

// Next 15+: cookies() e assincrono (no 16 o acesso sincrono foi removido).
async function tokenAtual(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE_SESSAO)?.value;
}

function irParaLogin(caminho: string): never {
  redirect(`/login?next=${encodeURIComponent(caminho)}`);
}

export async function protegerPagina(caminho: string): Promise<Identidade> {
  const decisao = await decidirAcesso(await tokenAtual(), caminho, deps());
  if (decisao.ok) return decisao.identidade;
  if (decisao.status === 401) irParaLogin(caminho);
  if (decisao.status === 403) redirect(rotaInicial(decisao.identidade) ?? "/");
  // 503: cai no error boundary do Next - nunca mostra a pagina sem verificar.
  throw new Error(decisao.erro);
}

/**
 * Identidade de quem esta logado, para o layout montar o menu. Nao decide acesso
 * a nenhuma rota (isso e `protegerPagina`, na propria pagina): so manda pro login
 * se nao houver sessao valida.
 */
export async function identidadeDoLayout(): Promise<Identidade> {
  return protegerPagina("/");
}

export type ResultadoAcao = { ok: true; identidade: Identidade } | { ok: false; erro: string };

export async function verificarAcao(area: Area): Promise<ResultadoAcao> {
  const decisao = await decidirAcessoArea(await tokenAtual(), area, deps());
  if (decisao.ok) return { ok: true, identidade: decisao.identidade };
  return { ok: false, erro: decisao.erro || ERRO_VERIFICACAO };
}
