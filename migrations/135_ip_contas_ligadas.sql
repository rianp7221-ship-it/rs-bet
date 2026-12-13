-- Usuários: nome completo na lista e busca; lista as contas que dividem IP junto com a contagem
create or replace function public.admin_search_users(p_q text default null, p_status text default null, p_risk text default null,
  p_min_balance numeric default null, p_max_balance numeric default null, p_country text default null,
  p_limit int default 50, p_offset int default 0, p_order text default null, p_same_ip boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_ip boolean := coalesce(p_q, '') ~ '^[0-9a-fA-F.:]+$' and coalesce(p_q, '') ~ '[.:]';
begin
  perform public._require_perm('users.view');
  with base as (
    select p.*,
      (select coalesce(sum(amount), 0) from public.transactions t where t.user_id = p.id and t.type = 'deposit' and t.status = 'done') as deposits,
      (select count(*) from public.bets b where b.user_id = p.id) as bets_count,
      (select l.self_excluded_until > now() from public.user_limits l where l.user_id = p.id) as excluded,
      (select count(distinct o.id) from public.profiles o
        where o.id <> p.id and o.email not like '%@conta.excluida'
          and (o.last_ip in (select public._user_ips(p.id)) or exists (select 1 from public.device_logs d where d.user_id = o.id and d.ip in (select public._user_ips(p.id))))) as same_ip
    from public.profiles p
    where (p_q is null or p_q = '' or p.email ilike '%' || p_q || '%' or p.username ilike '%' || p_q || '%' or p.full_name ilike '%' || p_q || '%' or p.id::text = p_q
           or (v_ip and (p.last_ip = p_q or exists (select 1 from public.device_logs d where d.user_id = p.id and d.ip = p_q))))
      and (p_status is null or p_status = '' or (p_status = 'bloqueado' and p.blocked) or (p_status = 'ativo' and not p.blocked)
           or (p_status = 'equipe' and (p.is_admin or p.staff_role is not null)))
      and p.email not like '%@conta.excluida'
      and (p_risk is null or p_risk = '' or p.risk_level = p_risk)
      and (p_min_balance is null or p.balance >= p_min_balance)
      and (p_max_balance is null or p.balance <= p_max_balance)
      and (p_country is null or p_country = '' or p.country = upper(p_country))),
  f as (select * from base where not coalesce(p_same_ip, false) or same_ip > 0),
  pg as (
    select id, email, username, full_name, balance, blocked, risk_level, country, staff_role, referral_banned,
      is_admin, created_at, last_login_at, last_ip, deposits, bets_count, coalesce(excluded, false) as excluded, same_ip,
      row_number() over (order by case when p_same_ip then last_ip end asc nulls last,
        case when p_order = 'nome' then lower(coalesce(nullif(trim(full_name), ''), email)) end asc nulls last,
        case when p_order = 'saldo' then balance end desc nulls last, created_at desc) as rn
    from f)
  select jsonb_build_object('total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) - 'is_admin' - 'rn' || jsonb_build_object('same_ip_users', case when x.same_ip > 0 then
                       (select jsonb_agg(jsonb_build_object('id', o.id, 'email', o.email, 'username', o.username, 'full_name', o.full_name)) from (select o.id, o.email, o.username, o.full_name from public.profiles o
                         where o.id <> x.id and o.email not like '%@conta.excluida'
                           and (o.last_ip in (select public._user_ips(x.id)) or exists (select 1 from public.device_logs d where d.user_id = o.id and d.ip in (select public._user_ips(x.id))))
                         order by o.created_at limit 20) o) end) order by x.rn) from (select * from pg
                     order by rn limit least(p_limit, 200) offset p_offset) x), '[]'))
  into v;
  return v;
end $$;
revoke execute on function public.admin_search_users(text, text, text, numeric, numeric, text, int, int, text, boolean) from public, anon;
grant execute on function public.admin_search_users(text, text, text, numeric, numeric, text, int, int, text, boolean) to authenticated, service_role;
