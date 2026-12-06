/**
 * Hash de senha das contas do painel - scrypt do node:crypto (sem dependencia nova),
 * salt aleatorio por usuario e comparacao em tempo constante.
 *
 * Formato gravado em `painel_usuarios.senha_hash` (os parametros vao junto, entao
 * da pra endurecer no futuro sem invalidar as senhas antigas):
 *
 *   scrypt$<log2 N>$<r>$<p>$<salt base64url>$<hash base64url>
 *
 * So roda no Node (login e Configuracoes) - nunca no middleware.
 */

import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const LOG2_N = 15; // N = 32768
const R = 8;
const P = 1;
const TAMANHO_SALT = 16;
const TAMANHO_HASH = 64;
/** 128 * N * r = 32 MiB com os parametros acima; folga pra hashes antigos com N maior. */
const MEMORIA_MAXIMA = 256 * 1024 * 1024;

export const SENHA_MINIMO = 8;
export const SENHA_MAXIMO = 200;

function derivar(senha: string, salt: Buffer, tamanho: number, opcoes: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(senha.normalize("NFKC"), salt, tamanho, opcoes, (erro, chave) => (erro ? reject(erro) : resolve(chave)));
  });
}

/** `null` = senha aceitavel; senao a mensagem pro usuario. */
export function validarNovaSenha(senha: unknown): string | null {
  if (typeof senha !== "string") return "Informe a senha.";
  if (senha.length < SENHA_MINIMO) return `A senha precisa ter pelo menos ${SENHA_MINIMO} caracteres.`;
  if (senha.length > SENHA_MAXIMO) return `A senha pode ter no máximo ${SENHA_MAXIMO} caracteres.`;
  return null;
}

export async function gerarHashSenha(senha: string): Promise<string> {
  const erro = validarNovaSenha(senha);
  if (erro) throw new Error(erro);
  const salt = randomBytes(TAMANHO_SALT);
  const hash = await derivar(senha, salt, TAMANHO_HASH, { N: 2 ** LOG2_N, r: R, p: P, maxmem: MEMORIA_MAXIMA });
  return ["scrypt", LOG2_N, R, P, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

/** `false` para senha errada OU hash malformado - nunca lanca por causa do hash. */
export async function verificarSenha(senha: string, hashGravado: string): Promise<boolean> {
  if (typeof senha !== "string" || senha.length === 0 || senha.length > SENHA_MAXIMO) return false;
  const partes = typeof hashGravado === "string" ? hashGravado.split("$") : [];
  if (partes.length !== 6 || partes[0] !== "scrypt") return false;

  const [, log2nTexto, rTexto, pTexto, saltTexto, hashTexto] = partes;
  const log2n = Number(log2nTexto);
  const r = Number(rTexto);
  const p = Number(pTexto);
  if (![log2n, r, p].every(Number.isInteger) || log2n < 10 || log2n > 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;

  const salt = Buffer.from(saltTexto, "base64url");
  const esperado = Buffer.from(hashTexto, "base64url");
  if (salt.length === 0 || esperado.length === 0) return false;

  try {
    const calculado = await derivar(senha, salt, esperado.length, { N: 2 ** log2n, r, p, maxmem: MEMORIA_MAXIMA });
    return timingSafeEqual(calculado, esperado);
  } catch {
    return false;
  }
}

/**
 * Hash de uma senha aleatoria, calculado uma vez: o login verifica contra ele
 * quando o usuario NAO existe, pra resposta levar o mesmo tempo de quando existe
 * (sem isso, o tempo denunciaria quais usuarios sao validos).
 */
let hashFalso: Promise<string> | null = null;
export function hashParaUsuarioInexistente(): Promise<string> {
  hashFalso ??= gerarHashSenha(randomBytes(24).toString("base64url"));
  return hashFalso;
}
