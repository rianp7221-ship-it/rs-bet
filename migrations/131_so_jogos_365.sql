-- Só aparecem e aceitam aposta os jogos que estão no 365Scores (segunda fonte para conferir o resultado).
CREATE OR REPLACE FUNCTION public._bet_quote(p_selections jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_sel jsonb; v_m public.matches; v_odd numeric; v_total numeric := 1; v_live boolean := false; v_scores jsonb := '{}';
  v_omin numeric := coalesce((public._setting('bet_odd_min'))::text::numeric, 0);
  v_omax numeric := coalesce((public._setting('bet_total_odd_max'))::text::numeric, 0);
begin
  for v_sel in select * from jsonb_array_elements(p_selections) loop
    select * into v_m from public.matches where id = (v_sel->>'match_id')::bigint;
    if not found or v_m.status not in ('open','live') or v_m.no365 then return jsonb_build_object('error', 'Jogo indisponível para apostas'); end if;
    if public._suspension(v_m) is not null then
      return jsonb_build_object('error', format('Apostas suspensas em %s x %s (%s)', v_m.home, v_m.away, public._suspension(v_m)));
    end if;
    v_odd := public._sel_odd(v_m, coalesce(v_sel->>'market', '1x2'), v_sel->>'pick');
    if v_odd is null or v_odd <= 1 then return jsonb_build_object('error', format('Palpite indisponível em %s x %s', v_m.home, v_m.away)); end if;
    if v_omin > 0 and v_odd < v_omin then
      return jsonb_build_object('error', format('Odd mínima por palpite: %s (%s x %s)', replace(to_char(v_omin, 'FM999990.00'), '.', ','), v_m.home, v_m.away));
    end if;
    v_total := v_total * v_odd;
    v_live := v_live or v_m.status = 'live' or v_m.starts_at <= now();
    v_scores := v_scores || jsonb_build_object(v_m.id::text, coalesce(v_m.score_home, 0) + coalesce(v_m.score_away, 0));
  end loop;
  if v_omax > 0 then v_total := least(v_total, v_omax); end if;
  return jsonb_build_object('total', round(v_total, 2), 'live', v_live, 'scores', v_scores);
end $function$;

CREATE OR REPLACE FUNCTION public.top_pick_today()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (select jsonb_set(c.val, '{odd}', to_jsonb(public._sel_odd(m, c.val->>'market', c.val->>'pick')))
       from public.rpc_cache c join public.matches m on m.id = (c.val->>'match')::bigint
      where c.key = 'top_pick' and c.at > now() - interval '10 minutes'
        and m.status = 'open' and not m.no365 and m.starts_at > now() and public._suspension(m) is null
        and coalesce(public._sel_odd(m, c.val->>'market', c.val->>'pick'), 0) > 1),
    public._top_pick_calc())
$function$;

CREATE OR REPLACE FUNCTION public._top_pick_calc()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with sel as (
    select s.match_id, s.market, s.pick, count(*) n from public.bet_selections s join public.bets b on b.id = s.bet_id
     where b.created_at >= now() - interval '24 hours' and b.status <> 'canceled' and s.market = '1x2'
     group by 1, 2, 3),
  top as (
    select sel.*, sum(n) over (partition by sel.match_id, sel.market) tot, sum(n) over (partition by sel.match_id) mtot
      from sel join public.matches m on m.id = sel.match_id
     where m.status = 'open' and not m.no365 and m.starts_at > now() and public._suspension(m) is null
       and coalesce(public._sel_odd(m, sel.market, sel.pick), 0) > 1)
  select jsonb_build_object('match', m.id, 'home', m.home, 'away', m.away, 'league', m.league, 'starts_at', m.starts_at,
           'home_logo', m.home_logo, 'away_logo', m.away_logo, 'market', t.market, 'pick', t.pick, 'bets', t.mtot,
           'pct', round(100.0 * t.n / t.tot), 'odd', public._sel_odd(m, t.market, t.pick))
    from top t join public.matches m on m.id = t.match_id
   order by t.mtot desc, t.n desc limit 1
$function$;

