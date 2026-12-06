import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { env } from "./env.ts";

let cached: SupabaseClient | null = null;

/**
 * Client com a service role key: ignora RLS e nunca deve ser exposto ao browser.
 * Instanciado sob demanda para que o build nao quebre sem env vars.
 */
export function supabase(): SupabaseClient {
  if (!cached) {
    cached = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        /*
         * Sem isto o Data Cache do Next memoriza cada consulta por URL e o painel
         * passa a mostrar dados velhos - o log nunca atualiza e o webhook continua
         * enxergando a lista de grupos de antes. Todo acesso ao banco e ao vivo.
         */
        fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
      },
    });
  }
  return cached;
}

export type GrupoMonitorado = {
  id: number;
  group_jid: string;
  nome: string | null;
  criado_em: string;
};

export type NumeroPermitido = {
  id: number;
  numero: string;
  nome: string | null;
  criado_em: string;
};

export type AcaoModeracao =
  | "mensagem_apagada"
  | "participante_removido"
  | "erro"
  | "dry_run"
  | "debug_payload";

export type ModeracaoLog = {
  id: number;
  group_jid: string;
  numero: string;
  mensagem_texto: string | null;
  acao: AcaoModeracao;
  detalhe: string | null;
  criado_em: string;
};
