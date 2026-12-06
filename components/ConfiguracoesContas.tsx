"use client";

import { useState } from "react";

import { AREAS, DEFINICOES_AREAS, ROTULOS_SECAO, type Area, type SecaoMenu } from "@/lib/areas";
import type { ContaPainel } from "@/lib/contas";

/**
 * Tela de Configuracoes (so admin): contas do painel e as areas de cada uma.
 *
 * Tudo aqui e so interface - quem valida e decide e a API
 * (/api/configuracoes/contas, so admin, validacao no servidor). Confirmacoes sao
 * na propria tela (sem alert/confirm do navegador).
 */

const SECOES: SecaoMenu[] = ["whatsapp"];
const FUSO = "America/Sao_Paulo";
const SENHA_MINIMO = 8;

type Resposta<T> = { ok: true; corpo: T } | { ok: false; erro: string };

async function chamarApi<T>(url: string, init?: RequestInit): Promise<Resposta<T>> {
  try {
    const resposta = await fetch(url, {
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const corpo = (await resposta.json().catch(() => null)) as (T & { ok?: unknown; erro?: unknown }) | null;
    if (!corpo || typeof corpo !== "object") {
      return { ok: false, erro: "Resposta inesperada do servidor. Se a sessão expirou, recarregue a página." };
    }
    if (!resposta.ok || corpo.ok !== true) {
      return { ok: false, erro: typeof corpo.erro === "string" ? corpo.erro : "Não foi possível concluir. Tente de novo." };
    }
    return { ok: true, corpo };
  } catch {
    return { ok: false, erro: "Falha de conexão. Tente de novo." };
  }
}

function formatarData(iso: string | null): string {
  if (!iso) return "Nunca";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: FUSO }).format(new Date(iso));
}

function ordenarPorNome(contas: ContaPainel[]): ContaPainel[] {
  return [...contas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function ConfiguracoesContas({ contasIniciais, erroInicial }: { contasIniciais: ContaPainel[]; erroInicial: string | null }) {
  const [contas, setContas] = useState<ContaPainel[]>(ordenarPorNome(contasIniciais));
  const [criando, setCriando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  function substituir(conta: ContaPainel) {
    setContas((atual) => ordenarPorNome(atual.map((c) => (c.id === conta.id ? conta : c))));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E8EF] bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2EB7DF]/15 text-[#2EB7DF]">
            <IconeContas />
          </span>
          <div>
            <h1 className="text-lg font-semibold leading-tight text-[#1A2233] sm:text-xl">Configurações</h1>
            <p className="text-xs text-[#6B7280]">Contas de acesso ao painel e o que cada uma pode ver</p>
          </div>
        </div>
        {criando ? null : (
          <button
            type="button"
            onClick={() => {
              setCriando(true);
              setAviso(null);
            }}
            className="rounded-full bg-[#2EB7DF] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1C9FC7]"
          >
            Nova conta
          </button>
        )}
      </div>

      {erroInicial ? <Banner tipo="erro" mensagem={erroInicial} /> : null}
      {aviso ? <Banner tipo="ok" mensagem={aviso} /> : null}

      {criando ? (
        <FormNovaConta
          onCancelar={() => setCriando(false)}
          onCriada={(conta) => {
            setContas((atual) => ordenarPorNome([...atual, conta]));
            setCriando(false);
            setAviso(`Conta "${conta.usuario}" criada.`);
          }}
        />
      ) : null}

      <div className="overflow-hidden rounded-xl border border-[#E3E8EF] bg-white shadow-sm">
        <div className="border-b border-[#E3E8EF] p-4">
          <h2 className="text-sm font-semibold text-[#1A2233]">
            Contas <span className="ml-1 font-normal text-[#9CA3AF]">{contas.length + 1}</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Desativar, apagar, trocar senha ou mudar áreas vale na próxima ação da pessoa — não precisa esperar ela sair.
          </p>
        </div>

        <LinhaAdmin />
        {contas.map((conta) => (
          <LinhaConta
            key={conta.id}
            conta={conta}
            onAlterada={(nova, mensagem) => {
              substituir(nova);
              setAviso(mensagem);
            }}
            onApagada={() => {
              setContas((atual) => atual.filter((c) => c.id !== conta.id));
              setAviso(`Conta "${conta.usuario}" apagada.`);
            }}
          />
        ))}
        {contas.length === 0 && !erroInicial ? (
          <p className="border-t border-[#E3E8EF] p-6 text-center text-sm text-[#6B7280]">
            Nenhuma conta criada ainda. Use &ldquo;Nova conta&rdquo; para dar acesso a alguém.
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ linhas */

function LinhaAdmin() {
  return (
    <div className="flex flex-col gap-2 border-b border-[#E3E8EF] px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium text-[#1A2233]">
          Administrador
          <span className="rounded-full bg-[#F4F6F9] px-2 py-0.5 font-mono text-[11px] text-[#6B7280]">admin</span>
        </p>
        <p className="mt-0.5 text-xs text-[#6B7280]">Todas as áreas e Configurações · senha da variável ADMIN_PANEL_PASSWORD</p>
      </div>
      <span className="w-fit rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">Ativa</span>
      <span className="text-xs text-[#9CA3AF]">Fixa — não pode ser editada</span>
    </div>
  );
}

type Painel = "areas" | "senha" | "apagar" | null;

function LinhaConta({
  conta,
  onAlterada,
  onApagada,
}: {
  conta: ContaPainel;
  onAlterada: (conta: ContaPainel, mensagem: string) => void;
  onApagada: () => void;
}) {
  const [painel, setPainel] = useState<Painel>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function abrir(qual: Painel) {
    setPainel((atual) => (atual === qual ? null : qual));
    setErro(null);
  }

  async function alterar(corpo: Record<string, unknown>, mensagem: string) {
    setOcupado(true);
    setErro(null);
    const resultado = await chamarApi<{ conta: ContaPainel }>(`/api/configuracoes/contas/${conta.id}`, {
      method: "PATCH",
      body: JSON.stringify(corpo),
    });
    setOcupado(false);
    if (!resultado.ok) {
      setErro(resultado.erro);
      return false;
    }
    setPainel(null);
    onAlterada(resultado.corpo.conta, mensagem);
    return true;
  }

  async function apagar() {
    setOcupado(true);
    setErro(null);
    const resultado = await chamarApi<{ ok: true }>(`/api/configuracoes/contas/${conta.id}`, { method: "DELETE" });
    setOcupado(false);
    if (!resultado.ok) {
      setErro(resultado.erro);
      return;
    }
    onApagada();
  }

  return (
    <div className="border-b border-[#E3E8EF] px-4 py-3 last:border-b-0">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[#1A2233]">
            <span className="truncate">{conta.nome}</span>
            <span className="rounded-full bg-[#F4F6F9] px-2 py-0.5 font-mono text-[11px] text-[#6B7280]">{conta.usuario}</span>
            {conta.ativo ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">Ativa</span>
            ) : (
              <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-700">Desativada</span>
            )}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {conta.areas.length === 0 ? (
              <span className="text-xs text-[#9CA3AF]">Sem nenhuma área</span>
            ) : (
              conta.areas.map((area) => (
                <span key={area} className="rounded-full border border-[#E3E8EF] px-2 py-0.5 text-[11px] text-[#6B7280]">
                  {DEFINICOES_AREAS[area].rotulo}
                </span>
              ))
            )}
          </div>
          <p className="mt-1 text-[11px] text-[#9CA3AF]">Último login: {formatarData(conta.ultimo_login)}</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <BotaoAcao ativo={painel === "areas"} onClick={() => abrir("areas")} disabled={ocupado}>
            Editar áreas
          </BotaoAcao>
          <BotaoAcao ativo={painel === "senha"} onClick={() => abrir("senha")} disabled={ocupado}>
            Trocar senha
          </BotaoAcao>
          <BotaoAcao
            onClick={() =>
              alterar(
                { acao: "ativo", ativo: !conta.ativo },
                conta.ativo ? `Conta "${conta.usuario}" desativada.` : `Conta "${conta.usuario}" reativada.`,
              )
            }
            disabled={ocupado}
          >
            {conta.ativo ? "Desativar" : "Ativar"}
          </BotaoAcao>
          <BotaoAcao perigo ativo={painel === "apagar"} onClick={() => abrir("apagar")} disabled={ocupado}>
            Apagar
          </BotaoAcao>
        </div>
      </div>

      {erro ? (
        <div className="mt-2">
          <Banner tipo="erro" mensagem={erro} />
        </div>
      ) : null}

      {painel === "areas" ? (
        <PainelAreas
          inicial={conta.areas}
          ocupado={ocupado}
          onCancelar={() => setPainel(null)}
          onSalvar={(areas) => alterar({ acao: "areas", areas }, `Áreas de "${conta.usuario}" atualizadas.`)}
        />
      ) : null}

      {painel === "senha" ? (
        <PainelSenha
          ocupado={ocupado}
          onCancelar={() => setPainel(null)}
          onSalvar={(senha) => alterar({ acao: "senha", senha }, `Senha de "${conta.usuario}" trocada. As sessões abertas dessa conta foram encerradas.`)}
        />
      ) : null}

      {painel === "apagar" ? (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3">
          <p className="text-sm text-red-700">
            Apagar a conta <strong>{conta.usuario}</strong>? A pessoa perde o acesso na hora e isso não pode ser desfeito.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={apagar}
              disabled={ocupado}
              className="rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
            >
              {ocupado ? "Apagando..." : "Apagar definitivamente"}
            </button>
            <button type="button" onClick={() => setPainel(null)} className="px-3 py-1.5 text-xs text-[#6B7280] hover:text-[#1A2233]">
              Cancelar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- formularios */

function FormNovaConta({ onCancelar, onCriada }: { onCancelar: () => void; onCriada: (conta: ContaPainel) => void }) {
  const [nome, setNome] = useState("");
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [areas, setAreas] = useState<Area[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function criar(evento: React.FormEvent) {
    evento.preventDefault();
    setOcupado(true);
    setErro(null);
    const resultado = await chamarApi<{ conta: ContaPainel }>("/api/configuracoes/contas", {
      method: "POST",
      body: JSON.stringify({ nome, usuario, senha, areas }),
    });
    setOcupado(false);
    if (!resultado.ok) {
      setErro(resultado.erro);
      return;
    }
    onCriada(resultado.corpo.conta);
  }

  return (
    <form onSubmit={criar} className="rounded-xl border border-[#E3E8EF] bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-[#1A2233]">Nova conta</h2>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
        <Campo rotulo="Nome">
          <input value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} className={CLASSE_INPUT} />
        </Campo>
        <Campo rotulo="Usuário" ajuda="Minúsculas, sem espaço (ex.: joao.silva)">
          <input
            value={usuario}
            onChange={(e) => setUsuario(e.target.value.toLowerCase().replace(/\s/g, ""))}
            required
            minLength={3}
            maxLength={32}
            pattern="[a-z0-9._\-]{3,32}"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            className={`${CLASSE_INPUT} font-mono`}
          />
        </Campo>
        <Campo rotulo="Senha" ajuda={`Mínimo de ${SENHA_MINIMO} caracteres`}>
          <input
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
            minLength={SENHA_MINIMO}
            autoComplete="new-password"
            className={CLASSE_INPUT}
          />
        </Campo>
      </div>

      <p className="mb-2 mt-4 text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">Áreas</p>
      <SeletorAreas marcadas={areas} onMudar={setAreas} />

      {erro ? (
        <div className="mt-3">
          <Banner tipo="erro" mensagem={erro} />
        </div>
      ) : null}

      <div className="mt-4 flex gap-2">
        <button
          type="submit"
          disabled={ocupado}
          className="rounded-full bg-[#2EB7DF] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1C9FC7] disabled:opacity-50"
        >
          {ocupado ? "Criando..." : "Criar conta"}
        </button>
        <button type="button" onClick={onCancelar} className="px-3 py-1.5 text-xs text-[#6B7280] hover:text-[#1A2233]">
          Cancelar
        </button>
      </div>
    </form>
  );
}

function PainelAreas({
  inicial,
  ocupado,
  onCancelar,
  onSalvar,
}: {
  inicial: Area[];
  ocupado: boolean;
  onCancelar: () => void;
  onSalvar: (areas: Area[]) => void;
}) {
  const [areas, setAreas] = useState<Area[]>(inicial);
  return (
    <div className="mt-3 rounded-xl border border-[#E3E8EF] bg-[#F4F6F9] p-3">
      <SeletorAreas marcadas={areas} onMudar={setAreas} />
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onSalvar(areas)}
          disabled={ocupado}
          className="rounded-full bg-[#2EB7DF] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1C9FC7] disabled:opacity-50"
        >
          {ocupado ? "Salvando..." : "Salvar áreas"}
        </button>
        <button type="button" onClick={onCancelar} className="px-3 py-1.5 text-xs text-[#6B7280] hover:text-[#1A2233]">
          Cancelar
        </button>
      </div>
    </div>
  );
}

function PainelSenha({ ocupado, onCancelar, onSalvar }: { ocupado: boolean; onCancelar: () => void; onSalvar: (senha: string) => void }) {
  const [senha, setSenha] = useState("");
  return (
    <form
      onSubmit={(evento) => {
        evento.preventDefault();
        onSalvar(senha);
      }}
      className="mt-3 flex flex-col gap-2 rounded-xl border border-[#E3E8EF] bg-[#F4F6F9] p-3 sm:flex-row sm:items-end"
    >
      <Campo rotulo="Nova senha" ajuda={`Mínimo de ${SENHA_MINIMO} caracteres. Encerra as sessões abertas da conta.`}>
        <input
          type="password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          required
          minLength={SENHA_MINIMO}
          autoComplete="new-password"
          className={`${CLASSE_INPUT} bg-white`}
        />
      </Campo>
      <div className="flex gap-2 sm:pb-5">
        <button
          type="submit"
          disabled={ocupado}
          className="rounded-full bg-[#2EB7DF] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1C9FC7] disabled:opacity-50"
        >
          {ocupado ? "Salvando..." : "Trocar senha"}
        </button>
        <button type="button" onClick={onCancelar} className="px-3 py-1.5 text-xs text-[#6B7280] hover:text-[#1A2233]">
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** Checkboxes agrupados como no menu (secao WhatsApp). */
function SeletorAreas({ marcadas, onMudar }: { marcadas: Area[]; onMudar: (areas: Area[]) => void }) {
  const conjunto = new Set(marcadas);

  function alternar(area: Area) {
    const novo = new Set(conjunto);
    if (novo.has(area)) novo.delete(area);
    else novo.add(area);
    onMudar(AREAS.filter((a) => novo.has(a)));
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:max-w-xs">
      {SECOES.map((secao) => (
        <fieldset key={secao} className="rounded-lg border border-[#E3E8EF] bg-white p-3">
          <legend className="px-1 text-xs font-semibold text-[#1A2233]">{ROTULOS_SECAO[secao]}</legend>
          <div className="space-y-1.5">
            {AREAS.filter((area) => DEFINICOES_AREAS[area].secao === secao).map((area) => (
              <label key={area} className="flex items-start gap-2 text-sm text-[#1A2233]">
                <input
                  type="checkbox"
                  checked={conjunto.has(area)}
                  onChange={() => alternar(area)}
                  className="mt-0.5 h-4 w-4 accent-[#2EB7DF]"
                />
                <span>{DEFINICOES_AREAS[area].rotulo}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ pecas */

const CLASSE_INPUT =
  "mt-1 w-full rounded-lg border border-[#E3E8EF] bg-[#F4F6F9] px-3 py-1.5 text-sm text-[#1A2233] outline-none focus:border-[#2EB7DF]";

function Campo({ rotulo, ajuda, children }: { rotulo: string; ajuda?: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 flex-1 text-xs">
      <span className="font-medium text-[#6B7280]">{rotulo}</span>
      {children}
      {ajuda ? <span className="mt-1 block text-[11px] text-[#9CA3AF]">{ajuda}</span> : null}
    </label>
  );
}

function BotaoAcao({
  children,
  onClick,
  disabled,
  ativo,
  perigo,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  ativo?: boolean;
  perigo?: boolean;
}) {
  const cor = perigo
    ? ativo
      ? "border-red-600 bg-red-600 text-white"
      : "border-red-200 text-red-700 hover:bg-red-50"
    : ativo
      ? "border-[#2EB7DF] bg-[#2EB7DF] text-white"
      : "border-[#E3E8EF] text-[#1A2233] hover:bg-[#F4F6F9]";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${cor}`}
    >
      {children}
    </button>
  );
}

function Banner({ tipo, mensagem }: { tipo: "erro" | "ok"; mensagem: string }) {
  const cor = tipo === "erro" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return (
    <div role={tipo === "erro" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm ${cor}`}>
      {mensagem}
    </div>
  );
}

function IconeContas() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
      <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth={1.8} />
      <path d="M5 20c.7-3.6 3.5-6 7-6s6.3 2.4 7 6" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}
