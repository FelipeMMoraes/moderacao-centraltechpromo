<img src="public/logo.png" alt="Central Tech Promo" width="96" align="right" />

# Central Tech Promo — moderação de grupos

Painel de moderação automática de grupos de WhatsApp (via uazapi): apaga mensagens e remove
quem posta sem autorização nos grupos monitorados, registra tudo no Log e avisa por WhatsApp
quando há ataque/rajada.

Next.js 14 · Supabase (Postgres) · Vercel · uazapi.

```
WhatsApp -> uazapi -> POST /api/webhook/uazapi -> Supabase (grupo monitorado? número permitido?)
                                               -> uazapi (apagar mensagem + remover participante)
                                               -> wa_moderacao_log (aba Log) -> alerta por WhatsApp
```

**Painel:** `Grupos` (quais grupos moderar), `Números` (quem pode postar), `Log` (histórico,
rajadas agrupadas) e `Configurações` (só admin: contas e áreas de cada uma).

> **Atenção:** com a lista de **Números vazia**, todo participante que postar num grupo
> monitorado é removido. Cadastre os números antes de marcar os grupos.

---

## 1. Supabase

1. Crie um projeto novo.
2. Abra **SQL Editor**, cole todo o [`supabase/setup.sql`](supabase/setup.sql) e rode.
   Cria `wa_grupos_monitorados`, `wa_numeros_permitidos`, `wa_moderacao_log` e `painel_usuarios`,
   com RLS ligado e sem policies. É idempotente (pode rodar de novo sem perder dados).
3. Em **Project Settings → API**, copie a URL e a **service role key**.

## 2. Vercel

1. Importe o repositório na Vercel (framework detectado sozinho).
2. Em **Settings → Environment Variables** (Production), cadastre as variáveis do
   [`.env.example`](.env.example):

| Variável | Obrigatória | Para que serve |
|---|---|---|
| `UAZAPI_BASE_URL` | sim | `https://SEU-SUBDOMINIO.uazapi.com`, sem barra no final |
| `UAZAPI_ADMIN_TOKEN` | sim | Token da **instância** do número admin dos grupos |
| `SUPABASE_URL` | sim | URL do projeto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | sim | Service role key (só servidor) |
| `ADMIN_PANEL_PASSWORD` | sim | Senha do usuário `admin` do painel |
| `SESSION_SECRET` | sim | Assina o cookie de sessão. Mín. 32 caracteres: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `WEBHOOK_SECRET` | recomendada | Exigido em `?secret=` na URL do webhook. Vazio = webhook aberto |
| `MODERACAO_DRY_RUN` | não | `true` = só registra o que *faria*, sem apagar/remover |
| `WEBHOOK_DEBUG_LOG` | não | `true` = grava o payload cru no Log |
| `ALERT_PHONE_NUMBER` | não | Número (só dígitos, com DDI) que recebe os alertas. Vazio = sem alerta |
| `PANEL_BASE_URL` | não | Link "Ver detalhes" do alerta; só se usar domínio próprio |
| `CRON_SECRET` | recomendada | Protege `/api/cron/alertas`. Vazio = cron desligado (503) |

3. **Cron:** o [`vercel.json`](vercel.json) já registra `/api/cron/alertas` uma vez por dia
   (`0 6 * * *`, 03:00 de Brasília) — compatível com o plano Hobby. Com `CRON_SECRET` definida, a
   Vercel envia o segredo sozinha. No plano Pro dá para trocar para `* * * * *` (a cauda das
   rajadas vira alerta em ~1 min; no Hobby ela sai no próximo evento ou na execução diária).
4. Faça o deploy. Teste: `GET https://SEU-APP.vercel.app/api/webhook/uazapi` deve responder JSON.

## 3. uazapi

Configure o webhook **da instância** do número admin (não o global):

```bash
curl -X POST https://SEU-SUBDOMINIO.uazapi.com/webhook \
  -H "token: SEU_UAZAPI_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://SEU-APP.vercel.app/api/webhook/uazapi?secret=SEU_WEBHOOK_SECRET",
    "events": ["messages"],
    "excludeMessages": ["wasSentByApi", "isGroupNo"]
  }'
```

O `?secret=` precisa ser igual ao `WEBHOOK_SECRET`. Confira com `GET /webhook` (mesmo header);
erros de entrega aparecem em `GET /webhook/errors`. O número admin precisa ser **admin dos grupos**.

## 4. Primeiro teste (dry run) e ligar

1. Deixe `MODERACAO_DRY_RUN=true` (e, se quiser ver o payload, `WEBHOOK_DEBUG_LOG=true`).
2. Entre no painel com usuário `admin` + `ADMIN_PANEL_PASSWORD`.
3. Em **Números**, cadastre quem pode postar. Em **Grupos**, clique em *Buscar grupos do
   WhatsApp* e marque os grupos a moderar.
4. De um número **não** autorizado, mande uma mensagem num grupo monitorado.
5. Em **Log** deve aparecer `simulacao (dry run)` — nada foi apagado nem removido.
6. Para ligar: na Vercel mude `MODERACAO_DRY_RUN=false` (e `WEBHOOK_DEBUG_LOG=false`) e faça
   **Redeploy** (variáveis só valem após novo deploy). Repita o teste: agora vale.

Teste do cron na mão: `curl "https://SEU-APP.vercel.app/api/cron/alertas?secret=SEU_CRON_SECRET"`.

---

## Contas do painel

- `admin` + `ADMIN_PANEL_PASSWORD`: acesso a tudo e a única que abre **Configurações**.
- Demais contas: criadas em Configurações (tabela `painel_usuarios`), com áreas `grupos`,
  `numeros` e/ou `log`. Desativar, trocar senha ou mudar áreas vale na próxima requisição.
- Trocar o `SESSION_SECRET` derruba todas as sessões, inclusive a do admin.

## Desenvolvimento

```bash
npm install
cp .env.example .env.local   # preencha
npm run dev                  # http://localhost:3000
npm run typecheck && npm test && npm run build
npm run inspect:groups       # resposta crua de /group/list da uazapi
```

O logo fica em `public/logo.png` (e o ícone da aba em `app/icon.png`); o nome exibido, em
[`lib/marca.ts`](lib/marca.ts).
