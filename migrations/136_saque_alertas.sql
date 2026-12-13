-- Saque: alertas de irregularidade (fila do admin e e-mail do pedido)
create or replace function public._email_base(p_email text) returns text language sql immutable as $$
  select regexp_replace(lower(split_part(coalesce(p_email, ''), '@', 1)), '[^a-z]', '', 'g')
$$;

create or replace function public._withdraw_flags(p_tx bigint) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare t public.transactions; p public.profiles; r public.profiles; f text[] := '{}'; v text; v_dep numeric; v_bonus numeric;
begin
  select * into t from public.transactions where id = p_tx and type = 'withdraw';
  if not found then return f; end if;
  select * into p from public.profiles where id = t.user_id;
  select * into r from public.profiles where id = p.referred_by;
  if t.pix_key is not null then
    if r.id is not null and (t.pix_key in (r.cpf, lower(r.email))
        or exists (select 1 from public.transactions o where o.user_id = r.id and o.type = 'withdraw' and o.pix_key = t.pix_key)) then
      f := f || format('Saque para a chave PIX do padrinho (%s)', coalesce(nullif(r.full_name, ''), r.email));
    end if;
    select string_agg(distinct coalesce(nullif(o.full_name, ''), o.email), ', ') into v from public.profiles o
      where o.id <> p.id and o.id is distinct from r.id and (t.pix_key in (o.cpf, lower(o.email))
        or exists (select 1 from public.transactions x where x.user_id = o.id and x.type = 'withdraw' and x.pix_key = t.pix_key));
    if v is not null then f := f || ('Chave PIX de outra conta: ' || v); end if;
    if coalesce(t.pix_key_type, '') <> 'cpf' then
      f := f || format('Chave %s, não é o CPF: confira no banco se o nome é %s', t.pix_key_type, coalesce(nullif(p.full_name, ''), p.email));
    end if;
  end if;
  if r.id is not null and length(public._email_base(r.email)) >= 5 and length(public._email_base(p.email)) >= 5
     and (strpos(public._email_base(r.email), public._email_base(p.email)) > 0 or strpos(public._email_base(p.email), public._email_base(r.email)) > 0) then
    f := f || format('E-mail parecido com o do padrinho (%s)', r.email);
  end if;
  select string_agg(distinct o.email, ', ') into v from public.profiles o
    where o.referred_by = p.id and length(public._email_base(p.email)) >= 5 and length(public._email_base(o.email)) >= 5
      and (strpos(public._email_base(o.email), public._email_base(p.email)) > 0 or strpos(public._email_base(p.email), public._email_base(o.email)) > 0);
  if v is not null then f := f || ('Indicou e-mail parecido com o dele: ' || v); end if;
  select string_agg(distinct coalesce(nullif(o.full_name, ''), o.email)
      || case when o.id = p.referred_by then ' (padrinho)' when o.referred_by = p.id then ' (indicado)' else '' end, ', ') into v
    from public.profiles o
    where o.id <> p.id and o.email not like '%@conta.excluida'
      and (o.last_ip in (select public._user_ips(p.id)) or exists (select 1 from public.device_logs d where d.user_id = o.id and d.ip in (select public._user_ips(p.id))));
  if v is not null then f := f || ('IP igual a: ' || v); end if;
  select coalesce(sum(amount), 0) into v_dep from public.transactions where user_id = p.id and type = 'deposit' and status = 'done';
  if v_dep <= 20 and abs(t.amount) >= greatest(3 * v_dep, 20) then
    f := f || format('Depositou só %s no total e saca %s', public._brl(v_dep), public._brl(abs(t.amount)));
  end if;
  select coalesce(sum(amount), 0) into v_bonus from public.user_bonuses
    where user_id = p.id and source like 'indicacao:%' and created_at > now() - interval '7 days';
  if v_bonus >= 40 then f := f || format('Ganhou %s em bônus de indicação nos últimos 7 dias', public._brl(v_bonus)); end if;
  if p.referral_banned then f := f || 'Está fora do Indique e ganhe'::text; end if;
  return f;
end $$;
revoke execute on function public._withdraw_flags(bigint) from public, anon, authenticated;

create or replace function public.admin_withdraw_flags(p_ids bigint[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_perm('finance.view');
  return coalesce((select jsonb_object_agg(id, public._withdraw_flags(id)) from unnest(p_ids) id), '{}');
end $$;
revoke execute on function public.admin_withdraw_flags(bigint[]) from public, anon;
grant execute on function public.admin_withdraw_flags(bigint[]) to authenticated, service_role;

create or replace function public._withdraw_email(p_tx bigint)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_to text := trim(coalesce(public._setting('withdraw_alert_email') #>> '{}', '')); t public.transactions; p public.profiles; v_flags text[];
begin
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
