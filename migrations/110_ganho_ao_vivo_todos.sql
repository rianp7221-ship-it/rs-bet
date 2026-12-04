-- Seleção que já bateu vira ganha na hora, em todo mercado em que o resultado já está garantido com o jogo rolando:
-- "Mais de" (gols, escanteios, cartões, chutes, faltas, laterais, gols do 1º tempo), ambas marcam "Sim" (jogo, 1º e 2º tempo)
-- e, depois do intervalo, os mercados do 1º tempo (vencedor, "Menos de", ambas marcam "Não").
-- Criar Aposta: ganha quando todas as pernas já bateram. O bilhete é pago quando não sobra seleção pendente.
create or replace function public._live_hit(m public.matches, p_market text, p_pick text) returns boolean
language sql stable set search_path = public as $$
  select coalesce(case
    when p_market = 'bb' then (select bool_and(public._live_hit(m, split_part(l, ':', 1), split_part(l, ':', 2)))
                               from unnest(string_to_array(p_pick, '|')) l)
    when p_market = 'btts' then p_pick = 'yes' and m.score_home > 0 and m.score_away > 0
    when p_market = 'btts1' then (p_pick = 'yes' and m.ht_home > 0 and m.ht_away > 0)
      or (p_pick = 'no' and ht.done and not (m.ht_home > 0 and m.ht_away > 0))
    when p_market = 'btts2' then p_pick = 'yes' and (m.period = '2H' or m.period ~* '^(2º|segundo)') and m.score_home - m.ht_home > 0 and m.score_away - m.ht_away > 0
    when p_market = 'ht1x2' then ht.done and p_pick = case when m.ht_home > m.ht_away then 'home' when m.ht_home < m.ht_away then 'away' else 'draw' end
    when p_market ~ '^hto[0-9]+$' then (p_pick = 'over' or ht.done) and public._ou_outcome(p_market, p_pick, m.ht_home + m.ht_away) = 'won'
    when p_pick = 'over' then public._ou_outcome(p_market, 'over', case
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
    end) = 'won'
  end, false)
  from (select m.ht_home is not null and m.ht_away is not null
          and (m.period in ('HT', '2H', 'ET', 'BT', 'P') or m.period ~* '^(intervalo|2º|segundo|prorroga|pênaltis)')) as ht(done)
$$;

create or replace function public.settle_live_overs() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; r record;
begin
  with upd as (
    update public.bet_selections s set status = 'won'
    from public.matches m, public.bets b
    where m.id = s.match_id and b.id = s.bet_id and b.status = 'pending'
      and m.status = 'live' and s.status = 'pending' and public._live_hit(m, s.market, s.pick)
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
revoke all on function public._live_hit(public.matches, text, text) from public, anon, authenticated;
