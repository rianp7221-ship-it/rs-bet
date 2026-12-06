-- Menos CPU:
-- 1) green ao vivo: _live_hit recebe só o placar e as estatísticas (live_m), não a linha inteira de matches com o jsonb de mercados,
--    e só é chamado para mercados que podem bater antes do fim.
-- 2) "mais apostado do dia" (top_pick_today): calculado a cada 2 min pelo cron e servido do cache.
do $$ begin
  if not exists (select 1 from pg_type where typname = 'live_m' and typnamespace = 'public'::regnamespace) then
    create type public.live_m as (score_home int, score_away int, ht_home int, ht_away int, period text, corners_home int, corners_away int, cards_home int, cards_away int, shots_home int, shots_away int, sot_home int, sot_away int, fouls_home int, fouls_away int, throwins_home int, throwins_away int);
  end if;
end $$;

create or replace function public._live_hit(m public.live_m, p_market text, p_pick text) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  ht_done boolean := m.ht_home is not null and m.ht_away is not null
    and (m.period in ('HT', '2H', 'ET', 'BT', 'P') or m.period ~* '^(intervalo|2º|segundo|prorroga|pênaltis)');
  v int; l text;
begin
  if p_market = 'bb' then
    foreach l in array string_to_array(p_pick, '|') loop
      if not public._live_hit(m, split_part(l, ':', 1), split_part(l, ':', 2)) then return false; end if;
    end loop;
    return true;
  elsif p_market = 'btts' then return coalesce(p_pick = 'yes' and m.score_home > 0 and m.score_away > 0, false);
  elsif p_market = 'btts1' then
    return coalesce((p_pick = 'yes' and m.ht_home > 0 and m.ht_away > 0) or (p_pick = 'no' and ht_done and not (m.ht_home > 0 and m.ht_away > 0)), false);
  elsif p_market = 'btts2' then
    return coalesce(p_pick = 'yes' and (m.period = '2H' or m.period ~* '^(2º|segundo)') and m.score_home - m.ht_home > 0 and m.score_away - m.ht_away > 0, false);
  elsif p_market = 'ht1x2' then
    return coalesce(ht_done and p_pick = case when m.ht_home > m.ht_away then 'home' when m.ht_home < m.ht_away then 'away' else 'draw' end, false);
  elsif p_market ~ '^hto[0-9]+$' then
    return coalesce((p_pick = 'over' or ht_done) and public._ou_outcome(p_market, p_pick, m.ht_home + m.ht_away) = 'won', false);
  elsif p_pick <> 'over' then return false;
  end if;
  v := case
    when p_market ~ '^ou[0-9]+$' then m.score_home + m.score_away
    when p_market ~ '^gh[0-9]+$' then m.score_home
    when p_market ~ '^ga[0-9]+$' then m.score_away
    when p_market ~ '^co[0-9]+$' then m.corners_home + m.corners_away
    when p_market ~ '^ch[0-9]+$' then m.corners_home
    when p_market ~ '^ca[0-9]+$' then m.corners_away
    when p_market ~ '^k[0-9]+$'  then m.cards_home + m.cards_away
    when p_market ~ '^kh[0-9]+$' then m.cards_home
    when p_market ~ '^ka[0-9]+$' then m.cards_away
    when p_market ~ '^s[0-9]+$'  then m.shots_home + m.shots_away
    when p_market ~ '^sh[0-9]+$' then m.shots_home
    when p_market ~ '^sa[0-9]+$' then m.shots_away
    when p_market ~ '^t[0-9]+$'  then m.sot_home + m.sot_away
    when p_market ~ '^fo[0-9]+$' then m.fouls_home + m.fouls_away
    when p_market ~ '^th[0-9]+$' then m.throwins_home + m.throwins_away
  end;
  return v is not null and public._ou_outcome(p_market, 'over', v) = 'won';
end $$;

create or replace function public.settle_live_overs() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; r record;
begin
  with upd as (
    update public.bet_selections s set status = 'won'
    from public.matches m, public.bets b
    where m.id = s.match_id and b.id = s.bet_id and b.status = 'pending'
      and m.status = 'live' and s.status = 'pending'
      and (s.pick = 'over' or s.market in ('btts', 'btts1', 'btts2', 'ht1x2', 'bb') or s.market ~ '^hto[0-9]+$')
      and coalesce(m.suspended_until, '-infinity') < now()
      and coalesce(m.score_changed_at, '-infinity') < now() - interval '3 minutes'
      and public._live_hit(row(m.score_home, m.score_away, m.ht_home, m.ht_away, m.period, m.corners_home, m.corners_away, m.cards_home, m.cards_away, m.shots_home, m.shots_away, m.sot_home, m.sot_away, m.fouls_home, m.fouls_away, m.throwins_home, m.throwins_away)::public.live_m, s.market, s.pick)
    returning s.bet_id
  )
  select count(*) into v_n from upd;
  if v_n > 0 then
    for r in select distinct b.id from public.bets b join public.bet_selections s on s.bet_id = b.id
             where b.status = 'pending' and s.status = 'won' and not exists
               (select 1 from public.bet_selections x where x.bet_id = b.id and x.status = 'pending') loop
      perform public._resolve_bet(r.id);
    end loop;
  end if;
  return v_n;
end $$;
revoke all on function public.settle_live_overs() from public, anon, authenticated;
revoke all on function public._live_hit(public.live_m, text, text) from public, anon, authenticated;
drop function if exists public._live_hit(public.matches, text, text);

create table if not exists public.rpc_cache (key text primary key, val jsonb, at timestamptz not null default now());
alter table public.rpc_cache enable row level security;

do $$ begin
  if not exists (select 1 from pg_proc where proname = '_top_pick_calc' and pronamespace = 'public'::regnamespace) then
    alter function public.top_pick_today() rename to _top_pick_calc;
  end if;
end $$;
revoke all on function public._top_pick_calc() from public, anon, authenticated;

create or replace function public.refresh_top_pick() returns void
language sql security definer set search_path = public as $$
  insert into public.rpc_cache (key, val, at) values ('top_pick', public._top_pick_calc(), now())
  on conflict (key) do update set val = excluded.val, at = excluded.at;
$$;
revoke all on function public.refresh_top_pick() from public, anon, authenticated;

create or replace function public.top_pick_today() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when c.at > now() - interval '10 minutes' then c.val else public._top_pick_calc() end
    from (select (select val from public.rpc_cache where key = 'top_pick') val,
                 coalesce((select at from public.rpc_cache where key = 'top_pick'), '-infinity') at) c
$$;
grant execute on function public.top_pick_today() to anon, authenticated;

select public.refresh_top_pick();
select cron.unschedule('top-pick-cache') where exists (select 1 from cron.job where jobname = 'top-pick-cache');
select cron.schedule('top-pick-cache', '*/2 * * * *', 'select public.refresh_top_pick()');
