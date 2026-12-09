-- Robô do suporte (Edge Function support-bot): guarda pergunta e resposta para auditoria e limite de uso.
-- Só o servidor (service_role) lê e grava; o navegador não acessa a tabela.
create table if not exists public.support_chats (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  answer text,
  escalated boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists support_chats_user_idx on public.support_chats (user_id, created_at desc);
alter table public.support_chats enable row level security;
revoke all on public.support_chats from anon, authenticated;
