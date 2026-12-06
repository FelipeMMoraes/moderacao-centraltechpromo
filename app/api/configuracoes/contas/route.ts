/**
 * GET  /api/configuracoes/contas - lista as contas do painel (sem hash de senha).
 * POST /api/configuracoes/contas - cria conta { nome, usuario, senha, areas }.
 *
 * So o admin (rota em ROTAS_ADMIN - lib/areas.ts): `protegerApi` devolve 403 pra
 * qualquer conta do banco, e o middleware ja barra antes. Validacao no servidor
 * (lib/contas-validacao.ts); a senha vira hash scrypt aqui e nunca volta na resposta.
 */

import { protegerApi } from "@/lib/acesso-api";
import { erroDoBanco, erroJson, lerCorpoJson, respostaJson } from "@/lib/configuracoes-api";
import { criarConta, listarContas } from "@/lib/contas";
import { validarNovaConta } from "@/lib/contas-validacao";
import { gerarHashSenha } from "@/lib/senha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const acesso = await protegerApi(request);
  if (!acesso.ok) return acesso.resposta;

  try {
    return respostaJson({ ok: true, contas: await listarContas() });
  } catch (error) {
    return erroDoBanco(error, "listar");
  }
}

export async function POST(request: Request) {
  const acesso = await protegerApi(request);
  if (!acesso.ok) return acesso.resposta;

  const validado = validarNovaConta(await lerCorpoJson(request));
  if (!validado.ok) return erroJson(validado.erro, 400);
  const { nome, usuario, senha, areas } = validado.valor;

  try {
    const conta = await criarConta({ nome, usuario, areas, senha_hash: await gerarHashSenha(senha) });
    return respostaJson({ ok: true, conta }, 201);
  } catch (error) {
    return erroDoBanco(error, "criar");
  }
}
