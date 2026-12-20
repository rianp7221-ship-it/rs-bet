-- Tira o mercado de laterais (th*) do site: o modelo não gera mais as linhas e os jogos abertos perdem as que já tinham.
-- Apostas de laterais já feitas continuam e são apuradas normalmente.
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
    mm := coalesce((select jsonb_object_agg(k, v) from jsonb_each(public._model_markets(new)) e(k, v) where k !~ '^th[0-9]'), '{}'::jsonb);
    if mm <> '{}'::jsonb then new.markets := new.markets || mm; end if;
  end if;
  select * into ls from public.league_stats where league = new.league;
  if ls.corners and ls.cards and ls.shots then return new; end if;
  new.markets := coalesce((select jsonb_object_agg(k, v) from jsonb_each(new.markets) e(k, v)
    where case public._bb_family(k) when 'c' then coalesce(ls.corners, false) when 'k' then coalesce(ls.cards, false)
                                    when 's' then coalesce(ls.shots, false) else true end), '{}'::jsonb);
  return new;
end $$;

update public.matches set markets = markets
 where status = 'open' and exists (select 1 from jsonb_object_keys(markets) k where k ~ '^th[0-9]');
