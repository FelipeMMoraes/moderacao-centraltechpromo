/**
 * Cookie de sessao do painel: token assinado com HMAC-SHA256 (SESSION_SECRET).
 *
 * O token carrega SO quem e a pessoa e a versao da sessao - nunca senha nem hash
 * de senha, e nunca as areas (essas sao lidas do banco a cada requisicao, ver
 * lib/acesso.ts, pra que mudar areas/desativar/apagar valha na hora).
 *
 *   base64url(JSON {c, v, e}) "." base64url(HMAC)
 *     c = "admin" ou o id numerico da conta em `painel_usuarios`
 *     v = `sessao_versao` da conta no momento do login (0 pro admin)
 *     e = expiracao (epoch em segundos)
 *
 * Web Crypto apenas (sem node:crypto nem Buffer): roda no middleware (edge) e no Node.
 */

export const COOKIE_SESSAO = "painel_sessao";
export const DURACAO_SESSAO_S = 60 * 60 * 24 * 30; // 30 dias, como o login antigo
export const TAMANHO_MINIMO_SEGREDO = 32;

export type DadosSessao = { conta: "admin" | number; versao: number; expiraEm: number };

const codificador = new TextEncoder();

function paraBase64Url(bytes: Uint8Array): string {
  let binario = "";
  for (let i = 0; i < bytes.length; i++) binario += String.fromCharCode(bytes[i]);
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deBase64Url(texto: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(texto)) return null;
  try {
    const base64 = texto.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((texto.length + 3) % 4);
    const binario = atob(base64);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function chave(segredo: string): Promise<CryptoKey> {
  if (!segredo || segredo.length < TAMANHO_MINIMO_SEGREDO) {
    throw new Error(`SESSION_SECRET ausente ou curto demais (minimo ${TAMANHO_MINIMO_SEGREDO} caracteres).`);
  }
  return crypto.subtle.importKey("raw", codificador.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function assinarSessao(
  dados: { conta: "admin" | number; versao: number },
  segredo: string,
  agoraMs: number = Date.now(),
): Promise<string> {
  const corpo = paraBase64Url(
    codificador.encode(JSON.stringify({ c: dados.conta, v: dados.versao, e: Math.floor(agoraMs / 1000) + DURACAO_SESSAO_S })),
  );
  const assinatura = new Uint8Array(await crypto.subtle.sign("HMAC", await chave(segredo), codificador.encode(corpo)));
  return `${corpo}.${paraBase64Url(assinatura)}`;
}

/**
 * Valida assinatura e expiracao. `null` para qualquer token invalido, adulterado ou
 * vencido. Lanca SO se o SESSION_SECRET nao estiver configurado (erro de config).
 * `crypto.subtle.verify` compara em tempo constante.
 */
export async function lerSessao(token: string | undefined | null, segredo: string, agoraMs: number = Date.now()): Promise<DadosSessao | null> {
  const chaveHmac = await chave(segredo);
  if (!token || token.length > 1024) return null;

  const partes = token.split(".");
  if (partes.length !== 2) return null;
  const [corpo, assinaturaTexto] = partes;
  const assinatura = deBase64Url(assinaturaTexto);
  if (!assinatura) return null;

  const valida = await crypto.subtle.verify("HMAC", chaveHmac, assinatura, codificador.encode(corpo));
  if (!valida) return null;

  const bytes = deBase64Url(corpo);
  if (!bytes) return null;
  let dados: unknown;
  try {
    dados = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!dados || typeof dados !== "object") return null;
  const { c, v, e } = dados as { c?: unknown; v?: unknown; e?: unknown };

  const contaValida = c === "admin" || (typeof c === "number" && Number.isSafeInteger(c) && c > 0);
  if (!contaValida || typeof v !== "number" || !Number.isSafeInteger(v) || typeof e !== "number") return null;
  if (e * 1000 <= agoraMs) return null;

  return { conta: c as "admin" | number, versao: v, expiraEm: e };
}

/** Le o valor de um cookie do header `Cookie` cru (rotas de API recebem `Request`, sem helper de cookies). */
export function lerCookie(cabecalho: string | null, nome: string): string | undefined {
  if (!cabecalho) return undefined;
  for (const parte of cabecalho.split(";")) {
    const separador = parte.indexOf("=");
    if (separador === -1) continue;
    if (parte.slice(0, separador).trim() === nome) {
      const valor = parte.slice(separador + 1).trim();
      try {
        return decodeURIComponent(valor);
      } catch {
        return valor;
      }
    }
  }
  return undefined;
}
