-- Laterais com odds bem mais baixas, Chutes no Gol mais baixas e fim dos mercados de chutes totais (s1x2, sNNN, shNN, saNN).
-- Apostas já feitas continuam e são apuradas normalmente.
create or replace function public._stat_markets() returns trigger
language plpgsql set search_path = public as $$
declare ls public.league_stats; mm jsonb;
begin
  if new.markets is null then return new; end if;
  new.markets := coalesce((select jsonb_object_agg(k, v) from jsonb_each(new.markets) e(k, v)
    where k !~ '^(fo|th)[0-9]' and k !~ '^(s1x2|s[0-9]+|sh[0-9]+|sa[0-9]+)$'), '{}'::jsonb);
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

-- linha que não existe fica sem odd (antes least(null, odd_max) devolvia o teto);
-- laterais pagam 60% do lucro da linha e Chutes no Gol 75% (mesma conta no sports.js: oddCut)
create or replace function public._sel_odd_base(m public.matches, p_market text, p_pick text) returns numeric
language sql stable set search_path = public as $$
  select case when p_market = 'bb' then public._bb_odd(m, p_pick)
         when p_market ~ '^(fo|th)[0-9]' and (m.status <> 'open' or m.starts_at <= now()) then null
         else (select case when o is null then null
                           when f < 1 then greatest(1.01, round(floor((1 + (o - 1) * f) * 100) / 100, 2))
                           else o end
                 from (select case when o is not null and c > 1 then least(o, c) else o end o,
                              case when p_market ~ '^th[0-9]' then 0.6 when p_market ~ '^t(1x2|[0-9]+)$' then 0.75 else 1 end f
                         from (select case when coalesce(p_market, '1x2') in ('1x2', 'boost') then
                                        case p_pick when 'home' then m.odd_home when 'draw' then m.odd_draw when 'away' then m.odd_away end
                                      else nullif((m.markets -> p_market ->> p_pick), '')::numeric end o,
                                      coalesce((public._setting('odd_max'))::text::numeric, 0) c) t) t2)
         end
$$;

update public.matches set markets = markets where status in ('open', 'live') and markets is not null;
