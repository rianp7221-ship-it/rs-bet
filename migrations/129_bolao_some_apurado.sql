-- bolão apurado ou cancelado some da lista do cliente (admin continua vendo tudo)
CREATE OR REPLACE FUNCTION public.pools_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(x order by x.done, x.starts_at, x.entry), '[]'::jsonb) from (
    select p.id, p.match_id, p.home, p.away, p.league, p.starts_at, p.home_logo, p.away_logo, p.entry, p.house_pct, p.carry, p.guaranteed, p.status,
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
           coalesce((public._setting('pool_max_entries'))::text::int, 5) as max_entries,
           exists (select 1 from public.pool_free_tickets t where t.pool_id = p.id and t.user_id = auth.uid() and t.used_at is null) as free_ticket,
           (p.id = coalesce((public._setting('pool_free_pool'))::text::bigint, 0)) as free_promo,
           coalesce((public._setting('pool_free_min'))::text::numeric, 20) as free_min
      from public.pools p left join public.matches m on m.id = p.match_id
     where not p.hidden and p.status = 'open'
  ) x
$function$;
