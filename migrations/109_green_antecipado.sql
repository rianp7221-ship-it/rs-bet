-- Green antecipado: "Mais de" que já bateu ao vivo vira ganha na hora (o número só sobe),
-- e o bilhete é pago assim que todas as seleções estiverem ganhas, sem esperar o fim do jogo.
-- Vale para gols (total, por time e ambas marcam "sim"), escanteios, cartões, chutes, chutes no gol, faltas e laterais.
create or replace function public.settle_live_overs() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; r record;
begin
  with hit as (
    select s.id, s.bet_id from public.bet_selections s
    join public.matches m on m.id = s.match_id
    join public.bets b on b.id = s.bet_id and b.status = 'pending'
    where m.status = 'live' and s.status = 'pending'
      and ((s.pick = 'over' and public._ou_outcome(s.market, 'over', case
              when s.market ~ '^ou[0-9]+$' then m.score_home + m.score_away
              when s.market ~ '^gh[0-9]+$' then m.score_home
              when s.market ~ '^ga[0-9]+$' then m.score_away
              when s.market ~ '^co[0-9]+$' then m.corners_home + m.corners_away
              when s.market ~ '^ch[0-9]+$' then m.corners_home
              when s.market ~ '^ca[0-9]+$' then m.corners_away
              when s.market ~ '^k[0-9]+$'  then m.cards_home + m.cards_away
              when s.market ~ '^kh[0-9]+$' then m.cards_home
              when s.market ~ '^ka[0-9]+$' then m.cards_away
              when s.market ~ '^s[0-9]+$'  then m.shots_home + m.shots_away
              when s.market ~ '^sh[0-9]+$' then m.shots_home
              when s.market ~ '^sa[0-9]+$' then m.shots_away
              when s.market ~ '^t[0-9]+$'  then m.sot_home + m.sot_away
              when s.market ~ '^fo[0-9]+$' then m.fouls_home + m.fouls_away
              when s.market ~ '^th[0-9]+$' then m.throwins_home + m.throwins_away
            end) = 'won')
        or (s.market = 'btts' and s.pick = 'yes' and m.score_home > 0 and m.score_away > 0))
  ), upd as (
    update public.bet_selections s set status = 'won' from hit where s.id = hit.id returning s.bet_id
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

select cron.unschedule('green-antecipado') where exists (select 1 from cron.job where jobname = 'green-antecipado');
select cron.schedule('green-antecipado', '20 seconds', 'select public.settle_live_overs()');
