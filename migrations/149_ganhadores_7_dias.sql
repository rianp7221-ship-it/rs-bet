-- faixas de ganhadores: 7 dias, cassino a partir de R$ 5 e 3x (1 por cliente e jogo) e futebol junto no cassino
drop function if exists public.casino_winners();
create function public.casino_winners()
returns table(who text, game text, image text, win numeric, mult numeric, at timestamptz, kind text)
language sql stable security definer set search_path = public as $$
  with nm as (select p.id, initcap(split_part(trim(p.full_name), ' ', 1)) || coalesce(' ' || upper(left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1)) || '.', '') who
              from profiles p where coalesce(p.full_name, '') <> ''),
  c as (
    select distinct on (t.user_id, t.game_code) nm.who, g.name game, g.image, t.win, round(t.win / nullif(t.bet, 0), 1) mult, t.created_at at, 'casino'::text kind
    from casino_tx t join nm on nm.id = t.user_id
    join lateral (select c.name, c.image from casino_catalog c where c.pf_code = t.game_code and c.active order by c.provider limit 1) g on true
    where t.created_at > now() - interval '7 days' and not coalesce(t.refunded, false) and t.bet > 0 and t.win >= 5 and t.win >= t.bet * 3
    order by t.user_id, t.game_code, t.win desc),
  s as (
    select distinct on (b.user_id) nm.who,
      (select m.home || ' x ' || m.away from bet_selections x join matches m on m.id = x.match_id where x.bet_id = b.id order by x.odd desc limit 1) game,
      null::text image, b.potential win, b.total_odd mult, b.settled_at at, 'sport'::text kind
    from bets b join nm on nm.id = b.user_id
    where b.status = 'won' and b.settled_at > now() - interval '7 days' and b.potential >= 20
    order by b.user_id, b.potential desc)
  select * from (select * from c order by win desc limit 30) a
  union all select * from (select * from s order by win desc limit 15) b
$$;
create or replace function public.sports_winners()
returns table(who text, game text, win numeric, odd numeric, at timestamptz)
language sql stable security definer set search_path = public as $$
  select who, game, win, odd, at from (
    select distinct on (b.user_id) initcap(split_part(trim(p.full_name), ' ', 1)) || coalesce(' ' || upper(left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1)) || '.', '') who,
      (select m.home || ' x ' || m.away from bet_selections s join matches m on m.id = s.match_id where s.bet_id = b.id order by s.odd desc limit 1) game,
      b.potential win, b.total_odd odd, b.settled_at at
    from bets b join profiles p on p.id = b.user_id
    where b.status = 'won' and b.settled_at > now() - interval '7 days' and b.potential >= 20 and coalesce(p.full_name, '') <> ''
    order by b.user_id, b.potential desc) x
  order by win desc limit 30
$$;
revoke all on function public.casino_winners(), public.sports_winners() from public;
grant execute on function public.casino_winners(), public.sports_winners() to anon, authenticated;
