create or replace function public.casino_top10()
returns table(id text, name text, image text, provider text, pf_code text, n bigint)
language sql stable security definer set search_path = public as $$
  select * from (
    select distinct on (c.pf_code) c.id, c.name, c.image, c.provider, c.pf_code, t.n
    from (select game_code, count(*) n from casino_tx where created_at > now() - interval '7 days' group by 1) t
    join casino_catalog c on c.pf_code = t.game_code and c.active and coalesce(c.image, '') <> ''
    order by c.pf_code, c.provider
  ) x order by n desc limit 10
$$;
create or replace function public.casino_winners()
returns table(who text, game text, image text, win numeric, mult numeric, at timestamptz)
language sql stable security definer set search_path = public as $$
  select initcap(split_part(trim(p.full_name), ' ', 1)) || coalesce(' ' || upper(left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1)) || '.', ''),
         g.name, g.image, t.win, round(t.win / nullif(t.bet, 0), 1), t.created_at
  from casino_tx t
  join profiles p on p.id = t.user_id
  join lateral (select c.name, c.image from casino_catalog c where c.pf_code = t.game_code and c.active order by c.provider limit 1) g on true
  where t.created_at > now() - interval '24 hours' and not coalesce(t.refunded, false)
    and t.win >= 10 and t.bet > 0 and t.win >= t.bet * 5 and coalesce(p.full_name, '') <> ''
  order by t.win desc limit 20
$$;
revoke all on function public.casino_top10(), public.casino_winners() from public;
grant execute on function public.casino_top10(), public.casino_winners() to anon, authenticated;
