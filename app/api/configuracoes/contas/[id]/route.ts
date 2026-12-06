/**
 * PATCH  /api/configuracoes/contas/:id - { acao: "areas", areas } | { acao: "senha", senha } | { acao: "ativo", ativo }
 * DELETE /api/configuracoes/contas/:id - apaga a conta.
 *
 * So o admin (ver ../route.ts). Tudo vale na PROXIMA requisicao da pessoa afetada
 * (ver o comentario de lib/configuracoes-api.ts sobre `sessao_versao`).
 */

import { protegerApi } from "@/lib/acesso-api";
import { erroDoBanco, erroJson, lerCorpoJson, respostaJson } from "@/lib/configuracoes-api";
import { apagarConta, atualizarConta, buscarContaPorId, type AlteracaoConta } from "@/lib/contas";
import { lerIdConta, validarAlteracao } from "@/lib/contas-validacao";
import { gerarHashSenha } from "@/lib/senha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Next 15+: `params` chega como Promise.
type Contexto = { params: Promise<{ id: string }> };

const ERRO_NAO_ENCONTRADA = "Conta não encontrada.";

export async function PATCH(request: Request, { params }: Contexto) {
  const acesso = await protegerApi(request);
  if (!acesso.ok) return acesso.resposta;

  const id = lerIdConta((await params).id);
  if (id === null) return erroJson(ERRO_NAO_ENCONTRADA, 404);

  const pedido = validarAlteracao(await lerCorpoJson(request));
  if (!pedido.ok) return erroJson(pedido.erro, 400);

  try {
    const atual = await buscarContaPorId(id);
    if (!atual) return erroJson(ERRO_NAO_ENCONTRADA, 404);

    const alteracao: AlteracaoConta = {};
    const alteracaoPedida = pedido.valor;
    if (alteracaoPedida.acao === "areas") {
      alteracao.areas = alteracaoPedida.areas;
    } else if (alteracaoPedida.acao === "senha") {
      alteracao.senha_hash = await gerarHashSenha(alteracaoPedida.senha);
      alteracao.sessao_versao = atual.sessao_versao + 1;
    } else {
      alteracao.ativo = alteracaoPedida.ativo;
      if (!alteracaoPedida.ativo) alteracao.sessao_versao = atual.sessao_versao + 1;
    }

    const conta = await atualizarConta(id, alteracao);
    if (!conta) return erroJson(ERRO_NAO_ENCONTRADA, 404);
    return respostaJson({ ok: true, conta });
  } catch (error) {
    return erroDoBanco(error, "alterar");
  }
}

export async function DELETE(request: Request, { params }: Contexto) {
  const acesso = await protegerApi(request);
  if (!acesso.ok) return acesso.resposta;

  const id = lerIdConta((await params).id);
  if (id === null) return erroJson(ERRO_NAO_ENCONTRADA, 404);

  try {
    const apagada = await apagarConta(id);
    if (!apagada) return erroJson(ERRO_NAO_ENCONTRADA, 404);
    return respostaJson({ ok: true });
  } catch (error) {
    return erroDoBanco(error, "apagar");
  }
}
