-- Todas as odds pagam odd_cut_pct% do lucro da linha (padrão 90%: 1,90 -> 1,81), menos o vencedor do jogo (1x2 / boost).
-- Laterais 60% e Chutes no Gol 75% seguem. A mesma conta está no sports.js (oddCut), que lê o percentual em bb_params().
insert into public.settings (key, value) values ('odd_cut_pct', '90'::jsonb) on conflict (key) do nothing;

create or replace function public.bb_params() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('margin', coalesce((public._setting('bb_margin') #>> '{}')::numeric, 10),
                            'cut', coalesce((public._setting('odd_cut_pct') #>> '{}')::numeric, 90))
$$;

-- odd da linha sem o corte (teto odd_max aplicado): base do cash out, que segue a odd das casas como no ao vivo (cashout_odds)
create or replace function public._sel_odd_raw(m public.matches, p_market text, p_pick text) returns numeric
language sql stable set search_path = public as $$
  select case when o is not null and c > 1 then least(o, c) else o end
    from (select case when coalesce(p_market, '1x2') in ('1x2', 'boost') then
                   case p_pick when 'home' then m.odd_home when 'draw' then m.odd_draw when 'away' then m.odd_away end
                 else nullif((m.markets -> p_market ->> p_pick), '')::numeric end o,
                 coalesce((public._setting('odd_max'))::text::numeric, 0) c) t
$$;

create or replace function public._sel_odd_base(m public.matches, p_market text, p_pick text) returns numeric
language sql stable set search_path = public as $$
  select case when p_market = 'bb' then public._bb_odd(m, p_pick)
         when p_market ~ '^(fo|th)[0-9]' and (m.status <> 'open' or m.starts_at <= now()) then null
         else (select case when o is null then null
                           when f < 1 then greatest(1.01, round(floor((1 + (o - 1) * f) * 100) / 100, 2))
                           else o end
                 from (select public._sel_odd_raw(m, p_market, p_pick) o,
                              case when coalesce(p_market, '1x2') in ('1x2', 'boost') then 1
                                   when p_market ~ '^th[0-9]' then 0.6 when p_market ~ '^t(1x2|[0-9]+)$' then 0.75
                                   else least(1, coalesce((public._setting('odd_cut_pct') #>> '{}')::numeric, 90) / 100) end f) t)
         end
$$;

-- cash out pela odd sem corte: o corte reduz o que se paga em aposta nova, não infla o cash out de bilhete antigo
create or replace function public._co_odd(m public.matches, p_market text, p_pick text) returns numeric
language sql stable set search_path = public as $$
  select case when p_market = 'bb' and m.status = 'live' then public._bb_live_odd(m, p_pick)
              when p_market ~ '^(fo|th)[0-9]' and (m.status = 'live' or m.starts_at <= now()) then public._model_live_odd(m, p_market, p_pick)
              when p_market = 'bb' then public._sel_odd_base(m, p_market, p_pick)
              else coalesce(nullif(m.cashout_odds ->> (coalesce(p_market, '1x2') || ':' || p_pick), '')::numeric,
                            public._sel_odd_raw(m, p_market, p_pick)) end
$$;
