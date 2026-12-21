-- Faixa de ganhadores do futebol: bilhetes ganhos (R$ 10+) de hoje, depois de ontem, depois de anteontem.
-- Em cada dia, até 2 bilhetes por pessoa, intercalados (o maior de cada um primeiro) para o mesmo nome não aparecer em sequência
CREATE OR REPLACE FUNCTION public.sports_winners()
 RETURNS TABLE(who text, game text, win numeric, odd numeric, at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select who, game, win, odd, at from (
    select initcap(split_part(trim(p.full_name), ' ', 1)) || coalesce(' ' || upper(left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1)) || '.', '') who,
      (select m.home || ' x ' || m.away from bet_selections s join matches m on m.id = s.match_id where s.bet_id = b.id order by s.odd desc limit 1) game,
      b.potential win, b.total_odd odd, b.settled_at at, (b.settled_at at time zone 'America/Sao_Paulo')::date d,
      row_number() over (partition by b.user_id, (b.settled_at at time zone 'America/Sao_Paulo')::date order by b.potential desc) rk
    from bets b join profiles p on p.id = b.user_id
    where b.status = 'won' and b.potential >= 10 and coalesce(p.full_name, '') <> ''
      and (b.settled_at at time zone 'America/Sao_Paulo')::date >= (now() at time zone 'America/Sao_Paulo')::date - 2) x
  where rk <= 2
  order by d desc, rk, win desc
  limit 60
$function$;
