"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  desmonitorarGrupo,
  desmonitorarGrupos,
  monitorarGrupo,
  monitorarGrupos,
} from "@/lib/grupos-repo";
import { verificarAcao } from "@/lib/acesso-pagina";
import { supabase } from "@/lib/supabase";
import { normalizarNome, validarGroupJid, validarNumero } from "@/lib/validacao";

/*
 * Toda action comeca com `verificarAcao(area)`: uma server action e um endpoint
 * POST que da pra chamar direto, sem abrir a pagina - a checagem da pagina nao
 * protege a action. tests/areas.test.ts confere que nenhuma action ficou sem.
 */

function voltar(path: string, erro?: string): never {
  revalidatePath(path);
  redirect(erro ? `${path}?erro=${encodeURIComponent(erro)}` : path);
}

function mensagemDeErro(error: { code?: string; message: string }, jaExiste: string): string {
  if (error.code === "23505") return jaExiste; // unique_violation
  return error.message;
}

export async function adicionarGrupo(formData: FormData) {
  const acesso = await verificarAcao("grupos");
  if (!acesso.ok) voltar("/grupos", acesso.erro);

  const jid = validarGroupJid(String(formData.get("group_jid") ?? ""));
  if (!jid.ok) voltar("/grupos", jid.erro);

  const { error } = await supabase()
    .from("wa_grupos_monitorados")
    .insert({ group_jid: jid.valor, nome: normalizarNome(String(formData.get("nome") ?? "")) });

  if (error) voltar("/grupos", mensagemDeErro(error, "Esse grupo ja esta na lista."));
  voltar("/grupos");
}

export async function removerGrupo(formData: FormData) {
  const acesso = await verificarAcao("grupos");
  if (!acesso.ok) voltar("/grupos", acesso.erro);

  const id = Number(formData.get("id"));
  if (!Number.isFinite(id)) voltar("/grupos", "Registro invalido.");

  const { error } = await supabase().from("wa_grupos_monitorados").delete().eq("id", id);
  if (error) voltar("/grupos", error.message);
  voltar("/grupos");
}

export async function adicionarNumero(formData: FormData) {
  const acesso = await verificarAcao("numeros");
  if (!acesso.ok) voltar("/numeros", acesso.erro);

  const numero = validarNumero(String(formData.get("numero") ?? ""));
  if (!numero.ok) voltar("/numeros", numero.erro);

  const { error } = await supabase()
    .from("wa_numeros_permitidos")
    .insert({ numero: numero.valor, nome: normalizarNome(String(formData.get("nome") ?? "")) });

  if (error) voltar("/numeros", mensagemDeErro(error, "Esse numero ja esta liberado."));
  voltar("/numeros");
}

export async function removerNumero(formData: FormData) {
  const acesso = await verificarAcao("numeros");
  if (!acesso.ok) voltar("/numeros", acesso.erro);

  const id = Number(formData.get("id"));
  if (!Number.isFinite(id)) voltar("/numeros", "Registro invalido.");

  const { error } = await supabase().from("wa_numeros_permitidos").delete().eq("id", id);
  if (error) voltar("/numeros", error.message);
  voltar("/numeros");
}

/**
 * Liga/desliga o monitoramento de um grupo a partir do seletor.
 *
 * Diferente das actions de formulario, esta e chamada de um client component e
 * devolve o resultado em vez de redirecionar - o checkbox precisa saber se deu certo
 * para poder voltar ao estado anterior.
 */
export async function alternarGrupoMonitorado(
  jid: string,
  nome: string | null,
  monitorar: boolean,
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const acesso = await verificarAcao("grupos");
  if (!acesso.ok) return acesso;

  const valido = validarGroupJid(jid);
  if (!valido.ok) return { ok: false, erro: valido.erro };

  const resultado = monitorar
    ? await monitorarGrupo(valido.valor, normalizarNome(nome ?? ""))
    : await desmonitorarGrupo(valido.valor);

  if (!resultado.ok) return resultado;

  revalidatePath("/grupos");
  return { ok: true };
}

/**
 * Mesma coisa que `alternarGrupoMonitorado`, mas para a lista inteira que esta na
 * tela ("Marcar todos").
 *
 * Vai em uma requisicao so ao Supabase - 91 chamadas separadas de server action
 * dariam 91 round-trips e 91 `revalidatePath`. JID invalido nao derruba o lote:
 * e devolvido em `ignorados` para o seletor avisar e destravar so aqueles.
 */
export async function alternarGruposMonitorados(
  grupos: { jid: string; nome: string | null }[],
  monitorar: boolean,
): Promise<
  { ok: true; ignorados: string[] } | { ok: false; erro: string }
> {
  const acesso = await verificarAcao("grupos");
  if (!acesso.ok) return acesso;

  const validos: { jid: string; nome: string | null }[] = [];
  const ignorados: string[] = [];

  for (const grupo of grupos) {
    const valido = validarGroupJid(grupo.jid);
    if (valido.ok) validos.push({ jid: valido.valor, nome: normalizarNome(grupo.nome ?? "") });
    else ignorados.push(grupo.jid);
  }

  const resultado = monitorar
    ? await monitorarGrupos(validos)
    : await desmonitorarGrupos(validos.map((grupo) => grupo.jid));

  if (!resultado.ok) return resultado;

  revalidatePath("/grupos");
  return { ok: true, ignorados };
}
