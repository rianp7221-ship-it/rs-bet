-- faixa de ganhadores do futebol: 3 dias
create or replace function public.sports_winners()
returns table(who text, game text, win numeric, odd numeric, at timestamptz)
language sql stable security definer set search_path = public as $$
  select who, game, win, odd, at from (
    select distinct on (b.user_id) initcap(split_part(trim(p.full_name), ' ', 1)) || coalesce(' ' || upper(left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1)) || '.', '') who,
      (select m.home || ' x ' || m.away from bet_selections s join matches m on m.id = s.match_id where s.bet_id = b.id order by s.odd desc limit 1) game,
      b.potential win, b.total_odd odd, b.settled_at at
    from bets b join profiles p on p.id = b.user_id
    where b.status = 'won' and b.settled_at > now() - interval '3 days' and b.potential >= 20 and coalesce(p.full_name, '') <> ''
    order by b.user_id, b.potential desc) x
  order by win desc limit 30
$$;
