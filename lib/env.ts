/**
 * Leitura centralizada das variaveis de ambiente.
 *
 * Nada aqui roda no client: todos os consumidores sao server components,
 * server actions, route handlers ou o middleware.
 */

import { normalizarNumero } from "./phone.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Variavel de ambiente ${name} nao definida. Copie .env.example para .env.local e preencha.`,
    );
  }
  return value;
}

function flag(name: string): boolean {
  return (process.env[name] ?? "").trim().toLowerCase() === "true";
}

export const env = {
  get uazapiBaseUrl(): string {
    // Tolera barra no final para nao gerar URLs com "//".
    return required("UAZAPI_BASE_URL").replace(/\/+$/, "");
  },
  get uazapiAdminToken(): string {
    return required("UAZAPI_ADMIN_TOKEN");
  },
  get supabaseUrl(): string {
    return required("SUPABASE_URL");
  },
  get supabaseServiceRoleKey(): string {
    return required("SUPABASE_SERVICE_ROLE_KEY");
  },
  /** Senha da conta "admin" do painel (usuario fixo "admin", fora do banco - ver lib/login.ts). */
  get adminPanelPassword(): string {
    return required("ADMIN_PANEL_PASSWORD");
  },
  /**
   * Segredo que ASSINA o cookie de sessao (HMAC-SHA256 - ver lib/sessao.ts). Nao e
   * senha de ninguem: trocar o valor derruba todas as sessoes abertas (inclusive as
   * do admin). Minimo de 32 caracteres. Nao lanca aqui: vazio/curto faz a
   * verificacao de sessao falhar FECHADA (login recusado, painel com 503).
   */
  get sessionSecret(): string {
    return (process.env.SESSION_SECRET ?? "").trim();
  },
  /** Vazio = rota de webhook aberta (a uazapi nao assina o payload). */
  get webhookSecret(): string {
    return (process.env.WEBHOOK_SECRET ?? "").trim();
  },
  get webhookDebugLog(): boolean {
    return flag("WEBHOOK_DEBUG_LOG");
  },
  get moderacaoDryRun(): boolean {
    return flag("MODERACAO_DRY_RUN");
  },
  /**
   * Numero que recebe os alertas de bypass. Vazio = alerta desligado.
   *
   * Opcional de proposito: uma instalacao que ja rodava sem esta variavel nao pode
   * parar de moderar so porque o alerta nao foi configurado.
   */
  get alertPhoneNumber(): string {
    return normalizarNumero(process.env.ALERT_PHONE_NUMBER ?? "");
  },
  /**
   * Base do painel, para o link "ver detalhes" no alerta. Na Vercel e deduzido
   * sozinho; vazio = o alerta sai sem o link.
   */
  get painelBaseUrl(): string {
    const explicito = (process.env.PANEL_BASE_URL ?? "").trim().replace(/\/+$/, "");
    if (explicito) return explicito;

    const vercel = (
      process.env.VERCEL_PROJECT_PRODUCTION_URL ??
      process.env.VERCEL_URL ??
      ""
    ).trim();
    return vercel ? `https://${vercel}` : "";
  },
  /** Segredo do cron de alertas. Vazio = a rota de cron fica desligada. */
  get cronSecret(): string {
    return (process.env.CRON_SECRET ?? "").trim();
  },
};
