-- Green ao vivo espera o VAR: não liquida com o jogo suspenso (gol, VAR, pênalti, mercado travado)
-- nem antes de o placar ficar 3 minutos sem mudar.
alter table public.matches add column if not exists score_changed_at timestamptz;

create or replace function public._score_changed() returns trigger language plpgsql as $$
begin
  if (new.score_home, new.score_away) is distinct from (old.score_home, old.score_away) then new.score_changed_at := now(); end if;
  return new;
end $$;
drop trigger if exists b_score_changed on public.matches;
create trigger b_score_changed before update of score_home, score_away on public.matches
  for each row execute function public._score_changed();

create or replace function public.settle_live_overs() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; r record;
begin
  with upd as (
    update public.bet_selections s set status = 'won'
    from public.matches m, public.bets b
    where m.id = s.match_id and b.id = s.bet_id and b.status = 'pending'
      and m.status = 'live' and s.status = 'pending'
      and coalesce(m.suspended_until, '-infinity') < now()
      and coalesce(m.score_changed_at, '-infinity') < now() - interval '3 minutes'
      and public._live_hit(m, s.market, s.pick)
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
