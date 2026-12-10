-- Escanteios, cartões, chutes, faltas e laterais só abrem se o próprio jogo está no 365Scores.
-- A liga ter números não basta: jogo fora da 365 (e sem estatística na API-Football) acaba devolvido.
alter table public.matches add column if not exists no365 boolean not null default false;

create or replace function public._stat_markets() returns trigger
language plpgsql set search_path = public as $$
declare ls public.league_stats; mm jsonb;
begin
  if new.markets is null then return new; end if;
  new.markets := coalesce((select jsonb_object_agg(k, v) from jsonb_each(new.markets) e(k, v) where k !~ '^(fo|th)[0-9]'), '{}'::jsonb);
  if new.no365 then
    new.markets := coalesce((select jsonb_object_agg(k, v) from jsonb_each(new.markets) e(k, v)
      where coalesce(public._bb_family(k), '') not in ('c', 'k', 's')), '{}'::jsonb);
    return new;
  end if;
  if new.status = 'open' and new.starts_at > now() and new.sport = 'Futebol' then
    mm := public._model_markets(new);
    if mm <> '{}'::jsonb then new.markets := new.markets || mm; end if;
  end if;
  select * into ls from public.league_stats where league = new.league;
  if ls.corners and ls.cards and ls.shots then return new; end if;
  new.markets := coalesce((select jsonb_object_agg(k, v) from jsonb_each(new.markets) e(k, v)
    where case public._bb_family(k) when 'c' then coalesce(ls.corners, false) when 'k' then coalesce(ls.cards, false)
                                    when 's' then coalesce(ls.shots, false) else true end), '{}'::jsonb);
  return new;
end $$;
drop trigger if exists a0_stat_markets on public.matches;
create trigger a0_stat_markets before insert or update of markets, fo_lh, fo_la, th_lh, th_la, no365 on public.matches
  for each row execute function public._stat_markets();
