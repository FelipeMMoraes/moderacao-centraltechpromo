"use client";

import { useMemo, useState, useTransition } from "react";

import { alternarGrupoMonitorado, alternarGruposMonitorados } from "@/app/actions";

/** Espelha `GrupoUazapi` de lib/uazapi-groups.ts - o que a rota /api devolve. */
type GrupoUazapi = {
  jid: string;
  nome: string | null;
  totalParticipantes?: number;
  ownerIsAdmin?: boolean;
  isComunidade: boolean;
  comunidadePaiJid: string | null;
};

type Carregando = { motivo: "buscar" | "atualizar" } | null;

/** "grupos" mantem os subgrupos: subgrupo continua sendo grupo, so nao e a capa. */
type FiltroTipo = "todos" | "grupos" | "comunidades";

const ROTULOS_TIPO: Record<FiltroTipo, string> = {
  todos: "Todos",
  grupos: "Só grupos",
  comunidades: "Só comunidades",
};

export function SeletorGrupos({ monitorados }: { monitorados: string[] }) {
  /**
   * Dados e status ficam separados de proposito: durante "Atualizar lista" a lista
   * anterior continua na tela, em vez de sumir e voltar.
   */
  const [grupos, setGrupos] = useState<GrupoUazapi[] | null>(null);
  const [carregando, setCarregando] = useState<Carregando>(null);
  const [erroBusca, setErroBusca] = useState<string | null>(null);

  /** Filtros da lista. So client-side - os grupos ja estao todos em memoria. */
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<FiltroTipo>("todos");

  /** JIDs marcados agora - parte de `monitorados` e muda a cada clique. */
  const [marcados, setMarcados] = useState<Set<string>>(new Set(monitorados));
  /** JID sendo salvo, para desabilitar só aquele checkbox. */
  const [salvando, setSalvando] = useState<string | null>(null);
  /** Lote de "Marcar todos" em andamento: trava a lista inteira. */
  const [salvandoTodos, setSalvandoTodos] = useState(false);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const ERRO_PADRAO = "Não foi possível buscar os grupos — verifique a conexão da instância.";

  async function buscar(force: boolean) {
    setCarregando({ motivo: force ? "atualizar" : "buscar" });
    setErroBusca(null);
    setErroSalvar(null);

    try {
      const resposta = await fetch(`/api/uazapi/groups${force ? "?force=true" : ""}`, {
        cache: "no-store",
      });
      const dados = await resposta.json().catch(() => null);

      if (!resposta.ok) {
        setErroBusca(typeof dados?.erro === "string" ? dados.erro : ERRO_PADRAO);
        return;
      }

      setGrupos(Array.isArray(dados?.grupos) ? dados.grupos : []);
    } catch {
      setErroBusca(ERRO_PADRAO);
    } finally {
      setCarregando(null);
    }
  }

  const termo = busca.trim().toLowerCase();
  const filtrando = termo !== "" || tipo !== "todos";

  const visiveis = useMemo(() => {
    if (grupos === null) return [];

    return grupos.filter((grupo) => {
      if (tipo === "comunidades" && !grupo.isComunidade) return false;
      if (tipo === "grupos" && grupo.isComunidade) return false;
      if (!termo) return true;
      return (
        (grupo.nome ?? "").toLowerCase().includes(termo) || grupo.jid.toLowerCase().includes(termo)
      );
    });
  }, [grupos, termo, tipo]);

  const marcadosVisiveis = visiveis.filter((grupo) => marcados.has(grupo.jid)).length;
  const todosVisiveisMarcados = visiveis.length > 0 && marcadosVisiveis === visiveis.length;
  const parteMarcada = marcadosVisiveis > 0 && !todosVisiveisMarcados;

  function alternar(grupo: GrupoUazapi, monitorar: boolean) {
    // Marca na hora e desfaz se o servidor recusar.
    setMarcados((atual) => {
      const proximo = new Set(atual);
      if (monitorar) proximo.add(grupo.jid);
      else proximo.delete(grupo.jid);
      return proximo;
    });
    setSalvando(grupo.jid);
    setErroSalvar(null);

    startTransition(async () => {
      const resultado = await alternarGrupoMonitorado(grupo.jid, grupo.nome, monitorar);

      if (!resultado.ok) {
        setMarcados((atual) => {
          const proximo = new Set(atual);
          if (monitorar) proximo.delete(grupo.jid);
          else proximo.add(grupo.jid);
          return proximo;
        });
        setErroSalvar(
          `Não foi possível ${monitorar ? "adicionar" : "remover"} ${grupo.nome ?? grupo.jid}: ${resultado.erro}`,
        );
      }
      setSalvando(null);
    });
  }

  /**
   * "Marcar todos" age so no que esta visivel: com a busca filtrando, marca o
   * subconjunto na tela, nao os 91 da lista inteira.
   */
  function alternarTodos(monitorar: boolean) {
    // So o que realmente muda de estado vai para o servidor.
    const alvos = visiveis.filter((grupo) => marcados.has(grupo.jid) !== monitorar);
    if (alvos.length === 0) return;

    const jids = alvos.map((grupo) => grupo.jid);

    setMarcados((atual) => {
      const proximo = new Set(atual);
      for (const jid of jids) {
        if (monitorar) proximo.add(jid);
        else proximo.delete(jid);
      }
      return proximo;
    });
    setSalvandoTodos(true);
    setErroSalvar(null);

    startTransition(async () => {
      const resultado = await alternarGruposMonitorados(
        alvos.map((grupo) => ({ jid: grupo.jid, nome: grupo.nome })),
        monitorar,
      );

      if (!resultado.ok) {
        // O lote e uma requisicao so: se falhou, nada foi gravado - desfaz tudo.
        setMarcados((atual) => {
          const proximo = new Set(atual);
          for (const jid of jids) {
            if (monitorar) proximo.delete(jid);
            else proximo.add(jid);
          }
          return proximo;
        });
        setErroSalvar(
          `Não foi possível ${monitorar ? "adicionar" : "remover"} ${alvos.length} grupo(s): ${resultado.erro}`,
        );
      } else if (resultado.ignorados.length > 0) {
        // Os validos foram gravados; so os recusados voltam ao estado anterior.
        setMarcados((atual) => {
          const proximo = new Set(atual);
          for (const jid of resultado.ignorados) {
            if (monitorar) proximo.delete(jid);
            else proximo.add(jid);
          }
          return proximo;
        });
        setErroSalvar(
          `${resultado.ignorados.length} grupo(s) com JID inválido foram ignorados: ${resultado.ignorados.join(", ")}`,
        );
      }
      setSalvandoTodos(false);
    });
  }

  const jaBuscou = grupos !== null || erroBusca !== null;

  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => buscar(false)}
          disabled={carregando !== null}
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {carregando?.motivo === "buscar" ? "Buscando..." : "Buscar grupos do WhatsApp"}
        </button>

        {jaBuscou ? (
          <button
            type="button"
            onClick={() => buscar(true)}
            disabled={carregando !== null}
            className="rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100 disabled:opacity-50"
          >
            {carregando?.motivo === "atualizar" ? "Atualizando..." : "Atualizar lista"}
          </button>
        ) : null}

        {grupos !== null ? (
          <span className="text-xs text-slate-500">
            {filtrando
              ? `${visiveis.length} de ${grupos.length} visível(is)${termo ? " após busca" : ""}`
              : `${grupos.length} grupo(s)`}{" "}
            · {marcados.size} monitorado(s)
          </span>
        ) : null}
      </div>

      {erroBusca ? (
        <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{erroBusca}</p>
      ) : null}

      {erroSalvar ? (
        <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{erroSalvar}</p>
      ) : null}

      {grupos !== null ? (
        grupos.length === 0 ? (
          <p className="mt-3 rounded border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
            A instância não retornou nenhum grupo. Se o grupo é novo, use &quot;Atualizar
            lista&quot;.
          </p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                placeholder="Filtrar por nome ou JID"
                aria-label="Filtrar grupos por nome ou JID"
                className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />

              <select
                value={tipo}
                onChange={(evento) => setTipo(evento.target.value as FiltroTipo)}
                aria-label="Filtrar por tipo"
                className="shrink-0 rounded border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                {(Object.keys(ROTULOS_TIPO) as FiltroTipo[]).map((valor) => (
                  <option key={valor} value={valor}>
                    {ROTULOS_TIPO[valor]}
                  </option>
                ))}
              </select>

              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={todosVisiveisMarcados}
                  ref={(elemento) => {
                    // Indeterminate so existe no DOM - React nao tem prop para ele.
                    if (elemento) elemento.indeterminate = parteMarcada;
                  }}
                  disabled={visiveis.length === 0 || salvandoTodos || salvando !== null}
                  onChange={(evento) => alternarTodos(evento.target.checked)}
                  className="h-5 w-5 shrink-0 accent-slate-900"
                />
                {salvandoTodos ? (
                  <span className="text-slate-400">salvando...</span>
                ) : (
                  <span>Marcar todos{filtrando ? ` (${visiveis.length} visível(is))` : ""}</span>
                )}
              </label>
            </div>

            {visiveis.length === 0 ? (
              <p className="mt-3 rounded border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
                Nenhum grupo corresponde
                {termo ? ` a "${busca.trim()}"` : ""}
                {tipo !== "todos" ? ` ao filtro "${ROTULOS_TIPO[tipo]}"` : ""}.
              </p>
            ) : (
              <ul className="mt-3 max-h-96 divide-y divide-slate-200 overflow-y-auto rounded border border-slate-200">
                {visiveis.map((grupo) => (
                  <li key={grupo.jid}>
                    <label className="flex cursor-pointer items-start gap-3 p-3 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={marcados.has(grupo.jid)}
                        disabled={salvando === grupo.jid || salvandoTodos}
                        onChange={(evento) => alternar(grupo, evento.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 accent-slate-900"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium">
                            {grupo.nome ?? "(sem nome)"}
                          </span>
                          {grupo.isComunidade ? (
                            <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
                              Comunidade
                            </span>
                          ) : null}
                          {grupo.comunidadePaiJid !== null ? (
                            <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">
                              Subgrupo
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate font-mono text-xs text-slate-500">
                          {grupo.jid}
                        </span>
                        {grupo.totalParticipantes !== undefined || grupo.ownerIsAdmin === false ? (
                          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-500">
                            {grupo.totalParticipantes !== undefined ? (
                              <span>{grupo.totalParticipantes} participantes</span>
                            ) : null}
                            {grupo.ownerIsAdmin === false ? (
                              <span className="text-amber-700">
                                o número admin não é administrador deste grupo
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                      {salvando === grupo.jid ? (
                        <span className="shrink-0 text-xs text-slate-400">salvando...</span>
                      ) : null}
                    </label>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-2 text-xs text-slate-500">
              Marcar ou desmarcar salva na hora. Grupo novo não apareceu? Use &quot;Atualizar
              lista&quot;.
            </p>
          </>
        )
      ) : null}
    </section>
  );
}
