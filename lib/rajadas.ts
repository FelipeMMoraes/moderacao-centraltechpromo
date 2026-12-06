/**
 * Agrupamento por janela de tempo.
 *
 * Mesmo criterio usado pelo alerta (lib/alertas.ts) e pela lista do /log, para que a
 * tela e a mensagem de WhatsApp nao contem a mesma rajada de jeitos diferentes.
 *
 * Puro de proposito: nao toca banco nem env, entao da para testar direto.
 */

/** Duas moderacoes separadas por ate isto pertencem a mesma rajada. */
export const JANELA_MS = 60_000;

export type Bloco<T> = { tipo: "rajada"; itens: T[]; grupos: number } | { tipo: "linha"; item: T };

type LinhaDeLog = { group_jid: string; criado_em: string };

/**
 * Agrupa linhas consecutivas cujos instantes encadeiam dentro da janela.
 *
 * Um cluster so vira "rajada" se atingir 2+ grupos DIFERENTES. Sem essa condicao todo
 * evento comum viraria um card: uma unica moderacao ja grava duas linhas no log
 * (mensagem apagada + participante removido) com milissegundos de diferenca. O que
 * importa aqui e o ataque em varios grupos, nao o par de linhas do mesmo evento.
 *
 * A ordem recebida e preservada - o /log continua cronologico, o card aparece onde
 * as linhas estavam.
 */
export function agruparPorRajada<T extends LinhaDeLog>(linhas: T[]): Bloco<T>[] {
  const blocos: Bloco<T>[] = [];
  let atual: T[] = [];

  function fechar() {
    if (atual.length === 0) return;

    const grupos = new Set(atual.map((linha) => linha.group_jid));
    if (atual.length >= 2 && grupos.size >= 2) {
      blocos.push({ tipo: "rajada", itens: atual, grupos: grupos.size });
    } else {
      for (const item of atual) blocos.push({ tipo: "linha", item });
    }
    atual = [];
  }

  for (const linha of linhas) {
    if (atual.length === 0) {
      atual = [linha];
      continue;
    }

    const anterior = new Date(atual[atual.length - 1].criado_em).getTime();
    const agora = new Date(linha.criado_em).getTime();

    // abs: a lista do painel vem em ordem decrescente, mas a funcao serve para as duas.
    if (Math.abs(agora - anterior) <= JANELA_MS) atual.push(linha);
    else {
      fechar();
      atual = [linha];
    }
  }

  fechar();
  return blocos;
}
