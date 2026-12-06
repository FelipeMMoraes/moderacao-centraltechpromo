/**
 * Areas de acesso do painel - chaves FIXAS no codigo - e o mapa de cada area para
 * as suas paginas e rotas de API. Fonte unica usada pelo middleware (edge), pelas
 * checagens no servidor (lib/acesso.ts), pela Sidebar e pela tela de Configuracoes.
 *
 * Puro e sem dependencias de Node: roda no edge (middleware) e no `node --test`.
 *
 * A ORDEM de `AREAS` e a ordem do menu - e tambem a ordem usada pra escolher a
 * "primeira area permitida" (destino apos o login e redirect de pagina sem acesso).
 */

export const AREAS = ["grupos", "numeros", "log"] as const;

export type Area = (typeof AREAS)[number];

export type SecaoMenu = "whatsapp";

export type DefinicaoArea = {
  rotulo: string;
  secao: SecaoMenu;
  /** Pagina de entrada da area (item do menu / destino de redirect). */
  inicio: string;
  /** Paginas da area - comparacao EXATA do caminho. */
  paginas: string[];
  /** Rotas de API da area - comparacao por PREFIXO de segmento (`/api/uazapi/groups` cobre `/api/uazapi/groups/x`). */
  apis: string[];
};

export const DEFINICOES_AREAS: Record<Area, DefinicaoArea> = {
  grupos: { rotulo: "Grupos", secao: "whatsapp", inicio: "/grupos", paginas: ["/grupos"], apis: ["/api/uazapi/groups"] },
  numeros: { rotulo: "Números", secao: "whatsapp", inicio: "/numeros", paginas: ["/numeros"], apis: [] },
  log: { rotulo: "Log", secao: "whatsapp", inicio: "/log", paginas: ["/log"], apis: [] },
};

export const ROTULOS_SECAO: Record<SecaoMenu, string> = {
  whatsapp: "WhatsApp",
};

/**
 * Rotas que NAO usam a sessao do painel: o proprio login/logout e as rotas
 * chamadas por maquinas com segredo proprio (uazapi -> WEBHOOK_SECRET, Vercel ->
 * CRON_SECRET).
 */
export const ROTAS_PUBLICAS = ["/login", "/api/auth", "/api/webhook", "/api/cron"];

/** Rotas so do admin (a conta "admin" da env - nenhuma conta do banco entra aqui). */
export const ROTAS_ADMIN = ["/configuracoes", "/api/configuracoes"];

/** Rotas que qualquer pessoa logada pode abrir (so redirecionam pra area certa). */
export const ROTAS_QUALQUER_LOGADO = ["/"];

export type Identidade =
  | { tipo: "admin"; nome: string; usuario: "admin" }
  | { tipo: "conta"; id: number; nome: string; usuario: string; areas: Area[] };

export type RegraRota =
  | { tipo: "publica" }
  | { tipo: "admin" }
  | { tipo: "logado" }
  | { tipo: "areas"; areas: Area[] }
  /** Rota fora do mapa: so o admin entra (falha fechada - rota nova esquecida no mapa nao fica aberta). */
  | { tipo: "desconhecida" };

function casaPrefixo(caminho: string, prefixo: string): boolean {
  return caminho === prefixo || caminho.startsWith(`${prefixo}/`);
}

/** Remove barra final (exceto na raiz) - `/grupos/` e `/grupos` sao a mesma pagina. */
function normalizarCaminho(caminho: string): string {
  const semQuery = caminho.split(/[?#]/)[0] || "/";
  return semQuery.length > 1 ? semQuery.replace(/\/+$/, "") : semQuery;
}

export function ehArea(valor: unknown): valor is Area {
  return typeof valor === "string" && (AREAS as readonly string[]).includes(valor);
}

export function regraDaRota(caminhoBruto: string): RegraRota {
  const caminho = normalizarCaminho(caminhoBruto);

  if (ROTAS_PUBLICAS.some((p) => casaPrefixo(caminho, p))) return { tipo: "publica" };
  if (ROTAS_ADMIN.some((p) => casaPrefixo(caminho, p))) return { tipo: "admin" };
  if (ROTAS_QUALQUER_LOGADO.includes(caminho)) return { tipo: "logado" };

  const ehApi = casaPrefixo(caminho, "/api");
  const areas = AREAS.filter((area) => {
    const def = DEFINICOES_AREAS[area];
    return ehApi ? def.apis.some((p) => casaPrefixo(caminho, p)) : def.paginas.includes(caminho);
  });
  return areas.length > 0 ? { tipo: "areas", areas } : { tipo: "desconhecida" };
}

/** Areas que a conta realmente tem (chaves desconhecidas sao descartadas). Admin tem todas. */
export function areasEfetivas(identidade: Identidade): Set<Area> {
  if (identidade.tipo === "admin") return new Set(AREAS);
  return new Set<Area>(identidade.areas.filter(ehArea));
}

export function temArea(identidade: Identidade, area: Area): boolean {
  return areasEfetivas(identidade).has(area);
}

export function podeAcessar(identidade: Identidade, caminho: string): boolean {
  const regra = regraDaRota(caminho);
  if (regra.tipo === "publica" || regra.tipo === "logado") return true;
  if (identidade.tipo === "admin") return true;
  if (regra.tipo === "admin" || regra.tipo === "desconhecida") return false;
  const efetivas = areasEfetivas(identidade);
  return regra.areas.some((area) => efetivas.has(area));
}

/** Areas que aparecem no MENU, na ordem do menu. O admin ve todas. */
export function areasDoMenu(identidade: Identidade): Area[] {
  if (identidade.tipo === "admin") return [...AREAS];
  const efetivas = areasEfetivas(identidade);
  return AREAS.filter((area) => efetivas.has(area));
}

/**
 * Destino padrao da pessoa: admin -> /log; conta -> pagina da primeira area do
 * menu (se tiver uma area so, e ela). `null` = conta sem nenhuma area.
 */
export function rotaInicial(identidade: Identidade): string | null {
  if (identidade.tipo === "admin") return "/log";
  const primeira = areasDoMenu(identidade)[0];
  return primeira ? DEFINICOES_AREAS[primeira].inicio : null;
}

/**
 * Lista de areas como deve ser GRAVADA: so chaves validas, sem repeticao, na
 * ordem do menu. Lanca para chave desconhecida - validacao do servidor, nao
 * confia no formulario.
 */
export function normalizarAreas(entrada: unknown): Area[] {
  if (!Array.isArray(entrada)) throw new Error("Áreas inválidas.");
  const invalida = entrada.find((valor) => !ehArea(valor));
  if (invalida !== undefined) throw new Error(`Área desconhecida: ${String(invalida).slice(0, 40)}`);
  const marcadas = new Set(entrada as Area[]);
  return AREAS.filter((area) => marcadas.has(area));
}
