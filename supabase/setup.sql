-- Central Tech Promo :: moderacao de grupos de WhatsApp - schema completo
--
-- Para um projeto Supabase NOVO e vazio: cole tudo no SQL Editor e rode uma vez.
-- E idempotente (create ... if not exists / add column if not exists): rodar de
-- novo nao apaga nem altera dado nenhum.
--
-- Todas as tabelas sao acessadas apenas pelo backend com a service role key, que
-- ignora RLS. RLS fica ligado SEM policies para que a anon key nao leia nem
-- escreva nada caso a URL do projeto vaze.


-- ---------------------------------------------------------------- moderacao

-- Grupos em que a moderacao esta ligada.
create table if not exists wa_grupos_monitorados (
  id bigint generated always as identity primary key,
  group_jid text unique not null,
  nome text,
  criado_em timestamptz default now()
);

-- Numeros autorizados a postar nos grupos monitorados.
create table if not exists wa_numeros_permitidos (
  id bigint generated always as identity primary key,
  numero text unique not null, -- so digitos, ex: 5521987654321
  nome text,
  criado_em timestamptz default now()
);

-- Historico de tudo o que a moderacao fez (aba "Log").
create table if not exists wa_moderacao_log (
  id bigint generated always as identity primary key,
  group_jid text not null,
  numero text not null,
  mensagem_texto text,
  acao text not null, -- 'mensagem_apagada' | 'participante_removido' | 'erro' | 'dry_run' | 'debug_payload'
  detalhe text,
  criado_em timestamptz default now(),
  -- Marca as linhas que ja entraram em algum alerta enviado por WhatsApp. E o
  -- unico estado compartilhado entre o webhook e o cron de alertas: estado em
  -- memoria nao sobrevive ao reinicio de uma funcao serverless.
  alertado boolean not null default false
);

-- Caso a tabela ja exista de uma execucao anterior sem a coluna.
alter table wa_moderacao_log
  add column if not exists alertado boolean not null default false;

-- Indices para as consultas do webhook (lookup por jid) e do painel (log por data).
create index if not exists wa_moderacao_log_criado_em_idx on wa_moderacao_log (criado_em desc);
create index if not exists wa_moderacao_log_group_jid_idx on wa_moderacao_log (group_jid);

-- Indice parcial: a fila de alertas pendentes e curta, o historico inteiro nao entra.
create index if not exists wa_moderacao_log_pendentes_idx
  on wa_moderacao_log (criado_em desc)
  where alertado = false;

alter table wa_grupos_monitorados enable row level security;
alter table wa_numeros_permitidos enable row level security;
alter table wa_moderacao_log enable row level security;


-- ---------------------------------------------------------- contas do painel

-- A conta "admin" NAO mora aqui: ela e o usuario fixo "admin" + ADMIN_PANEL_PASSWORD
-- (variavel de ambiente), tem acesso a tudo e e a unica que abre Configuracoes.
-- Esta tabela guarda as DEMAIS contas, criadas pela tela /configuracoes.
create table if not exists painel_usuarios (
  id bigint generated always as identity primary key,
  nome text not null,
  -- Login: minusculas, sem espaco, 3 a 32 caracteres (mesma regra de
  -- lib/contas-validacao.ts). "admin" e reservado pra conta da env.
  usuario text not null unique
    constraint painel_usuarios_usuario_formato check (usuario ~ '^[a-z0-9._-]{3,32}$' and usuario <> 'admin'),
  -- "scrypt$<log2 N>$<r>$<p>$<salt>$<hash>" (lib/senha.ts) - salt aleatorio por
  -- usuario. A senha em texto puro nunca e gravada, e o hash nunca vai pro cookie.
  senha_hash text not null,
  -- Chaves fixas no codigo (AREAS em lib/areas.ts): grupos, numeros, log. Sem
  -- CHECK da lista de proposito: o codigo ja descarta chave que nao conhece
  -- (nunca vira permissao), e uma area nova no codigo nao exige mexer aqui.
  areas text[] not null default '{}',
  -- Desativada = nao loga, e as sessoes abertas caem na proxima requisicao.
  ativo boolean not null default true,
  -- Vai no cookie de sessao e e conferida a CADA requisicao (lib/acesso.ts).
  -- Trocar senha e desativar incrementam: toda sessao aberta da conta cai na hora.
  sessao_versao integer not null default 1,
  ultimo_login timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table painel_usuarios enable row level security;
