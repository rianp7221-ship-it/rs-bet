-- Aviso de pedido de saque também no WhatsApp (Evolution API na VPS, enviado pelo ops-tick).
-- Número de destino em settings.withdraw_alert_whatsapp (só dígitos, com DDI); vazio = desligado.
create table if not exists public.whatsapp_outbox (
  id bigserial primary key,
  to_number text not null,
  body text not null,
  ref text unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  error text
);
alter table public.whatsapp_outbox enable row level security;

insert into public.settings (key, value) values ('withdraw_alert_whatsapp', '""'::jsonb) on conflict (key) do nothing;

create or replace function public.whatsapp_claim(p_limit integer)
returns setof public.whatsapp_outbox language sql security definer set search_path = public as $$
  update public.whatsapp_outbox w set attempts = attempts + 1
   where w.id in (select id from public.whatsapp_outbox where sent_at is null and attempts < 5 and created_at > now() - interval '1 day'
                   order by id limit p_limit for update skip locked)
  returning w.*
$$;

create or replace function public.whatsapp_result(p_id bigint, p_ok boolean, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.whatsapp_outbox set sent_at = case when p_ok then now() end, error = p_error where id = p_id
$$;
revoke all on function public.whatsapp_claim(integer), public.whatsapp_result(bigint, boolean, text) from public, anon, authenticated;

create or replace function public._withdraw_whatsapp(p_tx bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_to text := regexp_replace(coalesce(public._setting('withdraw_alert_whatsapp') #>> '{}', ''), '\D', '', 'g');
  t public.transactions; p public.profiles; v_flags text[];
begin
  if v_to = '' then return; end if;
  select * into t from public.transactions where id = p_tx and type = 'withdraw';
  if not found then return; end if;
  select * into p from public.profiles where id = t.user_id;
  v_flags := coalesce(public._withdraw_flags(p_tx), '{}');
  insert into public.whatsapp_outbox (to_number, body, ref)
  values (v_to,
    format(E'💸 *Pedido de saque #%s*\nNome: %s\nValor: %s\nChave Pix (%s): %s%s',
      t.id, coalesce(nullif(p.full_name, ''), p.username, '-'), public._brl(abs(t.amount)),
      coalesce(t.pix_key_type, '-'), coalesce(t.pix_key, '-'),
      case when cardinality(v_flags) > 0 then E'\n⚠️ ' || array_to_string(v_flags, E'\n⚠️ ') else '' end),
    'wd:' || t.id)
  on conflict (ref) do nothing;
end $$;

CREATE OR REPLACE FUNCTION public._withdraw_email(p_tx bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_to text := trim(coalesce(public._setting('withdraw_alert_email') #>> '{}', '')); t public.transactions; p public.profiles; v_flags text[];
begin
  perform public._withdraw_whatsapp(p_tx);
  if v_to = '' then return; end if;
  select * into t from public.transactions where id = p_tx and type = 'withdraw';
  if not found then return; end if;
  select * into p from public.profiles where id = t.user_id;
  v_flags := coalesce(public._withdraw_flags(p_tx), '{}');
  insert into public.email_outbox (to_email, subject, body, ref)
  values (v_to,
    format('%sPedido de saque de %s no Real Sports (#%s)', case when cardinality(v_flags) > 0 then '⚠️ ' else '' end, public._brl(abs(t.amount)), t.id),
    format(E'Novo pedido de saque.\n\nJogador: %s (%s)\nValor: %s\nChave PIX (%s): %s\nAnálise: %s%s\nSaldo restante: %s\nData: %s\n%s\nAprovar ou recusar: https://realsports.online/admin.html\n',
      coalesce(nullif(p.full_name, ''), p.username, '-'), coalesce(p.email, t.user_id::text), public._brl(abs(t.amount)),
      coalesce(t.pix_key_type, '-'), coalesce(t.pix_key, '-'), coalesce(t.review_level, '-'),
      coalesce(' (' || t.review_notes || ')', ''), public._brl(coalesce(p.balance, 0)),
      to_char(t.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
      case when cardinality(v_flags) > 0 then E'\n⚠️ Alertas:\n- ' || array_to_string(v_flags, E'\n- ') || E'\n' else '' end),
    'wd:' || t.id)
  on conflict (ref) do nothing;
end $function$;
revoke all on function public._withdraw_whatsapp(bigint), public._withdraw_email(bigint) from public, anon, authenticated;
