-- Bolão: admin tira do site o bolão que quiser ("Tirar do site" / "Voltar pro site")
alter table public.pools add column if not exists hidden boolean not null default false;

CREATE OR REPLACE FUNCTION public.pools_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(x order by x.done, x.starts_at, x.entry), '[]'::jsonb) from (
    select p.id, p.match_id, p.home, p.away, p.league, p.starts_at, p.home_logo, p.away_logo, p.entry, p.house_pct, p.carry, p.status,
           p.score_home, p.score_away, p.winners, p.prize_each,
           p.status <> 'open' as done,
           (p.status = 'open' and p.starts_at > now() and m.status = 'open') as can_join,
           m.status as m_status, m.score_home as live_home, m.score_away as live_away,
           coalesce(p.prize, public._pool_prize(p)) as prize,
           (select count(*) from public.pool_entries e where e.pool_id = p.id) as entries,
           (select count(distinct user_id) from public.pool_entries e where e.pool_id = p.id) as players,
           coalesce((select jsonb_agg(jsonb_build_object('h', e.score_home, 'a', e.score_away, 'prize', e.prize) order by e.id)
              from public.pool_entries e where e.pool_id = p.id and e.user_id = auth.uid()), '[]'::jsonb) as mine,
           case when p.status = 'settled' then coalesce((select jsonb_agg(distinct public._short_name(pr))
              from public.pool_entries e join public.profiles pr on pr.id = e.user_id where e.pool_id = p.id and e.prize > 0), '[]'::jsonb) end as winner_names,
           coalesce((public._setting('pool_max_entries'))::text::int, 5) as max_entries
      from public.pools p left join public.matches m on m.id = p.match_id
     where not p.hidden and (p.status = 'open' or p.settled_at > now() - interval '2 days')
  ) x
$function$;

CREATE OR REPLACE FUNCTION public.admin_pools()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public._require_perm('sports.view');
  return coalesce((select jsonb_agg(x order by x.status = 'open' desc, x.starts_at desc) from (
    select p.id, p.match_id, p.home, p.away, p.league, p.starts_at, p.entry, p.house_pct, p.carry, p.status,
           p.score_home, p.score_away, p.winners, p.prize_each, p.settled_at, p.hidden,
           count(e.id) as entries, count(distinct e.user_id) as players,
           count(e.id) * p.entry as collected,
           coalesce(p.prize, public._pool_prize(p)) as prize,
           round(count(e.id) * p.entry * p.house_pct / 100, 2) as house
      from public.pools p left join public.pool_entries e on e.pool_id = p.id
     where p.status = 'open' or p.created_at > now() - interval '60 days'
     group by p.id) x), '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('jackpot', coalesce((select jsonb_object_agg(entry, amount) from public.pool_jackpot where amount > 0), '{}'::jsonb)));
end $function$;

create or replace function public.admin_pool_hide(p_pool bigint, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
declare p public.pools;
begin
  perform public._require_perm('sports.manage');
  select * into p from public.pools where id = p_pool for update;
  if not found then raise exception 'Bolão não encontrado'; end if;
  if p_hidden and p.status = 'open' and exists (select 1 from public.pool_entries where pool_id = p.id) then
    raise exception 'Bolão aberto com palpites: cancele antes para devolver as entradas';
  end if;
  update public.pools set hidden = p_hidden where id = p.id;
  perform public._audit('pool.hide', 'pool', p.id::text, null, jsonb_build_object('hidden', p.hidden), jsonb_build_object('hidden', p_hidden));
end $$;
revoke all on function public.admin_pool_hide(bigint, boolean) from public, anon;
grant execute on function public.admin_pool_hide(bigint, boolean) to authenticated;
