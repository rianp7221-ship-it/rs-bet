-- Usuários: filtro "mesmo IP" (contas que usaram um IP de outra conta) e busca por qualquer IP já usado no login.
-- Indicação: padrinho tirado do "Indique e ganhe" (fraude) não ganha mais bônus nem entra no ranking.
alter table public.profiles add column if not exists referral_banned boolean not null default false;
create index if not exists device_logs_ip_idx on public.device_logs (ip);

create or replace function public._referral_check(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_min numeric := coalesce((public._setting('referral_min_deposit'))::text::numeric, 0); v_dep numeric; v_bet numeric;
begin
  select * into p from public.profiles where id = p_user;
  if p.referred_by is null or p.referred_by = p.id then return; end if;
  if exists (select 1 from public.profiles where id = p.referred_by and referral_banned) then return; end if;
  if exists (select 1 from public.user_bonuses where source = 'indicacao:' || p.id) then return; end if;
  select amount into v_dep from public.transactions where user_id = p.id and type = 'deposit' and status = 'done' order by created_at, id limit 1;
  if v_dep is null or v_dep < v_min then return; end if;
  select coalesce(sum(stake), 0) into v_bet from public.bets where user_id = p.id and freebet_id is null and status in ('won','lost');
  v_bet := v_bet + coalesce((select -sum(amount) from public.transactions where user_id = p.id and type = 'casino_bet' and status = 'done'), 0);
  if v_bet < v_min then return; end if;
  perform public._grant_bonus(p.referred_by, null, 'indicacao', coalesce((public._setting('referral_reward'))::text::numeric, 0),
    coalesce((public._setting('referral_rollover'))::text::numeric, 1), 1.5, 30, 'indicação de ' || coalesce(p.username, 'amigo'), 'indicacao:' || p.id);
end $$;
revoke execute on function public._referral_check(uuid) from public, anon, authenticated;

create or replace function public._referral_rank(p_start timestamptz)
returns table(user_id uuid, friends integer, reached_at timestamptz)
language sql stable security definer set search_path = public as $$
  with f as (
    select p.referred_by, (
      select min(d.created_at) from (
        select t.created_at, sum(t.amount) over (order by t.created_at, t.id) as acc
        from public.transactions t
        where t.user_id = p.id and t.type = 'deposit' and t.status = 'done' and t.created_at < p_start + interval '7 days'
      ) d where d.acc >= coalesce((public._setting('referral_rank_min_deposit'))::text::numeric, 20)) as q_at
    from public.profiles p
    where p.referred_by is not null and p.referred_by <> p.id and not coalesce(p.blocked, false)
      and p.created_at >= p_start and p.created_at < p_start + interval '7 days'
  )
  select f.referred_by, count(*)::int, max(f.q_at)
  from f join public.profiles r on r.id = f.referred_by
  where f.q_at is not null and not coalesce(r.is_admin, false) and r.staff_role is null and not coalesce(r.blocked, false) and not r.referral_banned
  group by f.referred_by
  order by count(*) desc, max(f.q_at)
$$;

create or replace function public.admin_set_referral_ban(p_user uuid, p_ban boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_old boolean;
begin
  perform public._require_perm('users.block');
  if p_ban and length(coalesce(trim(p_reason), '')) < 5 then raise exception 'Informe o motivo'; end if;
  select referral_banned into v_old from public.profiles where id = p_user for update;
  if not found then raise exception 'Usuário não encontrado'; end if;
  update public.profiles set referral_banned = p_ban where id = p_user;
  perform public._audit(case when p_ban then 'usuario.indicacao_bloquear' else 'usuario.indicacao_liberar' end, 'profile', p_user::text, p_reason,
                        jsonb_build_object('referral_banned', v_old), jsonb_build_object('referral_banned', p_ban));
end $$;
revoke execute on function public.admin_set_referral_ban(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_referral_ban(uuid, boolean, text) to authenticated, service_role;

-- IPs de cada conta: os do histórico de login e o último acesso
create or replace function public._user_ips(p_user uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select ip from public.device_logs where user_id = p_user and nullif(ip, '') is not null
  union select last_ip from public.profiles where id = p_user and nullif(last_ip, '') is not null
$$;
revoke execute on function public._user_ips(uuid) from public, anon, authenticated;

drop function if exists public.admin_search_users(text, text, text, numeric, numeric, text, int, int, text);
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
    where (p_q is null or p_q = '' or p.email ilike '%' || p_q || '%' or p.username ilike '%' || p_q || '%' or p.id::text = p_q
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
    select id, email, username, balance, blocked, risk_level, country, staff_role, referral_banned,
      is_admin, created_at, last_login_at, last_ip, deposits, bets_count, coalesce(excluded, false) as excluded, same_ip,
      row_number() over (order by case when p_same_ip then last_ip end asc nulls last,
        case when p_order = 'nome' then lower(coalesce(nullif(trim(username), ''), email)) end asc nulls last,
        case when p_order = 'saldo' then balance end desc nulls last, created_at desc) as rn
    from f)
  select jsonb_build_object('total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) - 'is_admin' - 'rn' order by x.rn) from (select * from pg
                     order by rn limit least(p_limit, 200) offset p_offset) x), '[]'))
  into v;
  return v;
end $$;
revoke execute on function public.admin_search_users(text, text, text, numeric, numeric, text, int, int, text, boolean) from public, anon;
grant execute on function public.admin_search_users(text, text, text, numeric, numeric, text, int, int, text, boolean) to authenticated, service_role;
