-- 106: Total de Faltas (foNNN) e Total de Laterais (thNNN), Mais/Menos.
-- Nenhuma fonte tem odd desses mercados: a odd é do modelo do site. Média de cada time nos últimos jogos (365Scores:
-- faltas cometidas/sofridas e laterais a favor/contra), distribuição binomial negativa (variância = phi x média) e margem
-- stat_model_margin. Só antes do jogo; ao vivo o cashout recalcula pelo que já saiu (365Scores) e pelo tempo que falta.
-- Liquidação pelo total final do 365Scores; sem o dado a seleção é anulada.
alter table public.matches
  add column if not exists fouls_home int, add column if not exists fouls_away int,
  add column if not exists throwins_home int, add column if not exists throwins_away int,
  add column if not exists fo_lh numeric, add column if not exists fo_la numeric,
  add column if not exists th_lh numeric, add column if not exists th_la numeric,
  add column if not exists model_at timestamptz, add column if not exists stats365_at timestamptz;

-- médias por time no 365Scores (cache do sync-odds, modo "model")
create table if not exists public.team_stat365 (
  team_id int primary key,
  name text,
  n int not null default 0,
  fouls_for numeric, fouls_against numeric, throw_for numeric, throw_against numeric,
  updated_at timestamptz not null default now()
);
alter table public.team_stat365 enable row level security;

insert into public.settings (key, value, label) values
  ('stat_model_margin', '12'::jsonb, 'Margem (%) das odds de Faltas e Laterais (odd calculada pelo site)'),
  ('stat_model_phi', '1.3'::jsonb, 'Dispersão do modelo de Faltas e Laterais (variância = phi x média) — não editar')
on conflict (key) do nothing;

alter table public.bet_selections drop constraint if exists bet_selections_market_pick;
alter table public.bet_selections add constraint bet_selections_market_pick CHECK ((((market = '1x2'::text) AND (pick = ANY (ARRAY['home'::text, 'draw'::text, 'away'::text]))) OR ((market = ANY (ARRAY['ou15'::text, 'ou25'::text, 'ou35'::text])) AND (pick = ANY (ARRAY['over'::text, 'under'::text]))) OR ((market = 'btts'::text) AND (pick = ANY (ARRAY['yes'::text, 'no'::text]))) OR ((market = 'dc'::text) AND (pick = ANY (ARRAY['1x'::text, '12'::text, 'x2'::text]))) OR ((market = 'dnb'::text) AND (pick = ANY (ARRAY['home'::text, 'away'::text]))) OR ((market = 'c1x2'::text) AND (pick = ANY (ARRAY['home'::text, 'draw'::text, 'away'::text]))) OR ((market ~ '^co[0-9]{1,2}5$'::text) AND (pick = ANY (ARRAY['over'::text, 'under'::text]))) OR ((market ~ '^k[0-9]?5$'::text) AND (pick = ANY (ARRAY['over'::text, 'under'::text]))) OR ((market = ANY (ARRAY['s1x2'::text, 't1x2'::text, 'ht1x2'::text])) AND (pick = ANY (ARRAY['home'::text, 'draw'::text, 'away'::text]))) OR ((market = ANY (ARRAY['btts1'::text, 'btts2'::text])) AND (pick = ANY (ARRAY['yes'::text, 'no'::text]))) OR ((market ~ '^(ou|hto|gh|ga|ch|ca|kh|ka|sh|sa)[0-9]{1,3}5$'::text) AND (pick = ANY (ARRAY['over'::text, 'under'::text]))) OR ((market ~ '^[st][0-9]{1,3}5$'::text) AND (pick = ANY (ARRAY['over'::text, 'under'::text]))) OR ((market ~ '^(fo|th)[0-9]{1,3}5$'::text) AND (pick = ANY (ARRAY['over'::text, 'under'::text]))) OR ((market = 'eg'::text) AND (pick ~ '^g[0-6]$'::text)) OR ((market = 'cs'::text) AND (pick ~ '^s[0-6][0-6]$'::text)) OR ((market = 'bb'::text) AND (pick ~ '^[a-z0-9]+:[a-z0-9]+(\|[a-z0-9]+:[a-z0-9]+){1,12}$'::text)) OR ((market ~ '^hc[mp][0-9]{1,3}5$'::text) AND (pick = ANY (ARRAY['home'::text, 'away'::text]))) OR ((market = 'boost'::text) AND (pick = ANY (ARRAY['home'::text, 'away'::text]))))) NOT VALID;

-- P(X > linha), X binomial negativa de média mu e variância phi x mu (phi <= 1: Poisson)
create or replace function public._nb_over(mu numeric, line numeric, phi numeric) returns double precision
language plpgsql immutable set search_path = public as $$
declare m double precision := mu; r double precision; q double precision; t double precision; c double precision; k int;
begin
  if mu is null or mu <= 0 then return null; end if;
  if line < 0 then return 1; end if;
  if phi is null or phi <= 1.0001 then t := exp(-m);
  else r := m / (phi - 1); q := m / (r + m); t := exp(r * ln(1 - q)); end if;
  c := t;
  for k in 1..floor(line)::int loop
    t := case when phi is null or phi <= 1.0001 then t * m / k else t * (k - 1 + r) / k * q end;
    c := c + t;
  end loop;
  return greatest(0, least(1, 1 - c));
end $$;

-- linhas de Faltas e Laterais com a odd do modelo (só com as médias dos dois times)
create or replace function public._model_markets(m public.matches) returns jsonb
language plpgsql stable set search_path = public as $$
declare res jsonb := '{}'::jsonb; f record; c numeric; ln numeric; po double precision; oo numeric; ou numeric; k int;
  mg numeric := coalesce((public._setting('stat_model_margin') #>> '{}')::numeric, 12);
  phi numeric := coalesce((public._setting('stat_model_phi') #>> '{}')::numeric, 1.3);
begin
  for f in select * from (values ('fo', m.fo_lh + m.fo_la, 2), ('th', m.th_lh + m.th_la, 3)) v(p, mu, step) loop
    if f.mu is null or f.mu < 5 then continue; end if;
    c := floor(f.mu) + 0.5;
    for k in -2..2 loop
      ln := c + k * f.step;
      po := public._nb_over(f.mu, ln, phi);
      if po is null or po <= 0.02 or po >= 0.98 then continue; end if;
      oo := floor((1 - mg / 100) / po * 100) / 100; ou := floor((1 - mg / 100) / (1 - po) * 100) / 100;
      if oo < 1.15 or ou < 1.15 or oo > 5 or ou > 5 then continue; end if;
      res := res || jsonb_build_object(f.p || (ln * 10)::int, jsonb_build_object('over', oo, 'under', ou));
    end loop;
  end loop;
  return res;
end $$;

-- ao vivo (só cashout): o que já saiu + o que falta pelo tempo restante; sem estatística recente do 365Scores = sem odd
create or replace function public._model_live_odd(m public.matches, p_market text, p_pick text) returns numeric
language plpgsql stable set search_path = public as $$
declare cur int; mu numeric; ln numeric; mins numeric; po double precision;
  phi numeric := coalesce((public._setting('stat_model_phi') #>> '{}')::numeric, 1.3);
begin
  if m.stats365_at is null or m.stats365_at < now() - interval '3 minutes' then return null; end if;
  if left(p_market, 2) = 'fo' then cur := m.fouls_home + m.fouls_away; mu := m.fo_lh + m.fo_la;
  else cur := m.throwins_home + m.throwins_away; mu := m.th_lh + m.th_la; end if;
  if cur is null or mu is null then return null; end if;
  ln := regexp_replace(p_market, '^[a-z]+', '')::numeric / 10;
  if cur > ln then return case when p_pick = 'over' then 1.001 end; end if;
  mins := case when m.period = 'HT' then 45 else least(coalesce(m.minute, 0), 94) end;
  po := public._nb_over(mu * (95 - mins) / 95, ln - cur, phi);
  if p_pick = 'under' then po := 1 - po; end if;
  if po < 0.002 then return null; end if;
  return greatest(round((1 / po)::numeric, 3), 1.001);
end $$;

-- antes do a_skip_noop: liga sem estatística perde escanteios/cartões/chutes; Faltas/Laterais entram só antes do jogo
create or replace function public._stat_markets() returns trigger
language plpgsql set search_path = public as $$
declare ls public.league_stats; mm jsonb;
begin
  if new.markets is null then return new; end if;
  new.markets := coalesce((select jsonb_object_agg(k, v) from jsonb_each(new.markets) e(k, v) where k !~ '^(fo|th)[0-9]'), '{}'::jsonb);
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
create trigger a0_stat_markets before insert or update of markets, fo_lh, fo_la, th_lh, th_la on public.matches
  for each row execute function public._stat_markets();

-- Faltas/Laterais: aposta só antes do jogo (a odd do modelo não sabe o que já aconteceu)
create or replace function public._sel_odd_base(m public.matches, p_market text, p_pick text)
returns numeric language sql stable set search_path = public as $$
  select case when p_market = 'bb' then public._bb_odd(m, p_pick)
         when p_market ~ '^(fo|th)[0-9]' and (m.status <> 'open' or m.starts_at <= now()) then null
         else (select case when c > 1 then least(o, c) else o end
                 from (select case when coalesce(p_market, '1x2') in ('1x2', 'boost') then
                                case p_pick when 'home' then m.odd_home when 'draw' then m.odd_draw when 'away' then m.odd_away end
                              else nullif((m.markets -> p_market ->> p_pick), '')::numeric end o,
                              coalesce((public._setting('odd_max'))::text::numeric, 0) c) t)
         end
$$;

create or replace function public._co_odd(m public.matches, p_market text, p_pick text) returns numeric
language sql stable set search_path to 'public' as $$
  select case when p_market = 'bb' and m.status = 'live' then public._bb_live_odd(m, p_pick)
              when p_market ~ '^(fo|th)[0-9]' and (m.status = 'live' or m.starts_at <= now()) then public._model_live_odd(m, p_market, p_pick)
              else coalesce(nullif(m.cashout_odds ->> (coalesce(p_market, '1x2') || ':' || p_pick), '')::numeric,
                            public._sel_odd_base(m, p_market, p_pick)) end
$$;

revoke execute on function public._nb_over(numeric, numeric, numeric), public._model_markets(public.matches),
  public._model_live_odd(public.matches, text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.settle_match(p_match bigint, p_result text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; v_m public.matches; v_mx public.matches; v_ok boolean; v_win text;
begin
  perform public._require_perm('sports.manage');
  if p_result not in ('home','draw','away') then raise exception 'Resultado inválido'; end if;
  update public.matches set status = 'settled', result = p_result where id = p_match and status <> 'settled' returning * into v_m;
  if not found then raise exception 'Jogo não encontrado ou já liquidado'; end if;
  update public.bet_selections set status = case when pick = p_result then 'won' else 'lost' end
   where match_id = p_match and status = 'pending' and market = '1x2';
  -- escanteios, cartões e chutes pelo total oficial; sem o dado => anulada
  update public.bet_selections set status = public._corner_outcome(market, pick, v_m.corners_home, v_m.corners_away)
   where match_id = p_match and status = 'pending' and (market = 'c1x2' or market ~ '^co[0-9]');
  update public.bet_selections set status = public._card_outcome(market, pick, v_m.cards_home, v_m.cards_away)
   where match_id = p_match and status = 'pending' and market ~ '^k[0-9]';
  update public.bet_selections set status = public._stat_outcome(market, pick, v_m.shots_home, v_m.shots_away)
   where match_id = p_match and status = 'pending' and market ~ '^s([0-9]+|1x2)$';
  update public.bet_selections set status = public._stat_outcome(market, pick, v_m.sot_home, v_m.sot_away)
   where match_id = p_match and status = 'pending' and market ~ '^t([0-9]+|1x2)$';
  -- placar coerente com o resultado (na liquidação manual pode não ser) e placar do 1º tempo
  v_ok := coalesce((case when v_m.score_home > v_m.score_away then 'home' when v_m.score_home < v_m.score_away then 'away' else 'draw' end) = p_result, false);
  v_win := case when v_m.ht_home > v_m.ht_away then 'home' when v_m.ht_home < v_m.ht_away then 'away' when v_m.ht_home = v_m.ht_away then 'draw' end;
  -- Criar Aposta: cada perna pelo seu dado (placar só se coerente com o resultado)
  v_mx := v_m;
  if not v_ok then v_mx.score_home := null; v_mx.score_away := null; end if;
  update public.bet_selections set status = public._bb_outcome(v_mx, pick)
   where match_id = p_match and status = 'pending' and market = 'bb';
  update public.bet_selections set status = public._ou_outcome(market, pick, case when v_ok then v_m.score_home + v_m.score_away end)
   where match_id = p_match and status = 'pending' and market in ('ou05','ou45','ou55');
  update public.bet_selections set status = case when v_win is null then 'canceled' when v_win = pick then 'won' else 'lost' end
   where match_id = p_match and status = 'pending' and market = 'ht1x2';
  update public.bet_selections set status = public._ou_outcome(market, pick, v_m.ht_home + v_m.ht_away)
   where match_id = p_match and status = 'pending' and market ~ '^hto[0-9]';
  update public.bet_selections set status = case when v_win is null then 'canceled'
           when ((v_m.ht_home > 0 and v_m.ht_away > 0) = (pick = 'yes')) then 'won' else 'lost' end
   where match_id = p_match and status = 'pending' and market = 'btts1';
  update public.bet_selections set status = case when v_win is null or not v_ok then 'canceled'
           when ((v_m.score_home - v_m.ht_home > 0 and v_m.score_away - v_m.ht_away > 0) = (pick = 'yes')) then 'won' else 'lost' end
   where match_id = p_match and status = 'pending' and market = 'btts2';
  update public.bet_selections set status = public._ou_outcome(market, pick,
           case left(market, 2) when 'ch' then v_m.corners_home when 'ca' then v_m.corners_away when 'kh' then v_m.cards_home
                                when 'ka' then v_m.cards_away when 'sh' then v_m.shots_home else v_m.shots_away end)
   where match_id = p_match and status = 'pending' and market ~ '^(ch|ca|kh|ka|sh|sa)[0-9]+$';
  -- faltas e laterais (odd do modelo do site) pelo total final do 365Scores; sem o dado => anulada
  update public.bet_selections set status = public._ou_outcome(market, pick, v_m.fouls_home + v_m.fouls_away)
   where match_id = p_match and status = 'pending' and market ~ '^fo[0-9]+$';
  update public.bet_selections set status = public._ou_outcome(market, pick, v_m.throwins_home + v_m.throwins_away)
   where match_id = p_match and status = 'pending' and market ~ '^th[0-9]+$';
  -- demais mercados pelo placar; sem placar coerente com o resultado (liquidação manual) => seleção anulada
  update public.bet_selections set status = public._sel_outcome(market, pick,
           case when (case when v_m.score_home > v_m.score_away then 'home' when v_m.score_home < v_m.score_away then 'away' else 'draw' end) = p_result
                then v_m.score_home end, v_m.score_away)
   where match_id = p_match and status = 'pending' and market <> '1x2';
  for r in select distinct s.bet_id from public.bet_selections s join public.bets b on b.id = s.bet_id
           where s.match_id = p_match and b.status = 'pending' loop
    perform public._resolve_bet(r.bet_id);
  end loop;
  perform public._audit('jogo.liquidar', 'match', p_match::text, null, null,
                        jsonb_build_object('jogo', v_m.home || ' x ' || v_m.away, 'resultado', p_result,
                                           'placar', v_m.score_home || '-' || v_m.score_away,
                                           'escanteios', v_m.corners_home || '-' || v_m.corners_away,
                                           'cartoes', v_m.cards_home || '-' || v_m.cards_away,
                                           'chutes', v_m.shots_home || '-' || v_m.shots_away,
                                           'chutes_gol', v_m.sot_home || '-' || v_m.sot_away,
                                           'faltas', v_m.fouls_home || '-' || v_m.fouls_away,
                                           'laterais', v_m.throwins_home || '-' || v_m.throwins_away,
                                           'intervalo', v_m.ht_home || '-' || v_m.ht_away));
end $function$;

-- médias dos times para o modelo: 10 jogos a cada 5 min (cada jogo é refeito a cada 12 h)
select cron.schedule('sync-odds-model', '*/5 * * * *', $$select public._call_sync_odds('model')$$);
