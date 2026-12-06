/**
 * GET /api/cron/alertas - varre as moderacoes que ainda nao viraram alerta.
 *
 * O webhook ja alerta na hora do primeiro evento de uma rajada. O resto da rajada
 * fica pendente (para nao virar uma mensagem por evento) e e esta rota que fecha a
 * conta, mandando um unico alerta de ataque coordenado com tudo que sobrou.
 *
 * Autenticacao: CRON_SECRET, no header `Authorization: Bearer` que a Vercel envia
 * ou em ?secret= para testar na mao. Fora do middleware do painel (nao ha cookie
 * numa chamada de cron), entao sem o segredo a rota fica DESLIGADA - nunca aberta.
 */

import { NextResponse } from "next/server";

import { processarAlertas } from "@/lib/alertas";
import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function autorizado(request: Request, esperado: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  if (header === `Bearer ${esperado}`) return true;
  return new URL(request.url).searchParams.get("secret") === esperado;
}

export async function GET(request: Request) {
  const esperado = env.cronSecret;
  if (!esperado) {
    return NextResponse.json(
      { ok: false, erro: "CRON_SECRET nao configurado; a rota de cron esta desligada." },
      { status: 503 },
    );
  }

  if (!autorizado(request, esperado)) {
    return NextResponse.json({ ok: false, erro: "segredo invalido" }, { status: 401 });
  }

  // false: aqui a janela nao vale: o objetivo e justamente varrer o que ela adiou.
  const resultado = await processarAlertas(false);
  return NextResponse.json({ ok: true, ...resultado });
}
