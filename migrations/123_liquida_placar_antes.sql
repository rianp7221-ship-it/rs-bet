-- Jogo encerrado com aposta em escanteios/cartões/chutes/faltas/laterais: a liquidação completa espera a 365Scores estabilizar
-- (STATS_STABLE_MS no sync-odds). Enquanto isso, os mercados de placar já são liquidados, para Resultado Final, gols etc. pagarem no apito.
create or replace function public.settle_match_score(p_match bigint, p_result text)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_m public.matches; v_win text; v_ids bigint[]; v_id bigint;
  c_stat constant text := '^(c1x2|co[0-9]+|k[0-9]+|s([0-9]+|1x2)|t([0-9]+|1x2)|(ch|ca|kh|ka|sh|sa|fo|th)[0-9]+)$';
begin
  perform public._require_perm('sports.manage');
  if p_result not in ('home','draw','away') then raise exception 'Resultado inválido'; end if;
  select * into v_m from public.matches where id = p_match and status <> 'settled';
  if not found or v_m.score_home is null or v_m.score_away is null then return 0; end if;
  if (case when v_m.score_home > v_m.score_away then 'home' when v_m.score_home < v_m.score_away then 'away' else 'draw' end) <> p_result then return 0; end if;
  v_win := case when v_m.ht_home > v_m.ht_away then 'home' when v_m.ht_home < v_m.ht_away then 'away' when v_m.ht_home = v_m.ht_away then 'draw' end;
  with u as (
    update public.bet_selections set status = case
        when market = '1x2' then case when pick = p_result then 'won' else 'lost' end
        when market = 'bb' then public._bb_outcome(v_m, pick)
        when market in ('ou05','ou45','ou55') then public._ou_outcome(market, pick, v_m.score_home + v_m.score_away)
        when market = 'ht1x2' then case when v_win is null then 'canceled' when v_win = pick then 'won' else 'lost' end
        when market ~ '^hto[0-9]' then public._ou_outcome(market, pick, v_m.ht_home + v_m.ht_away)
        when market = 'btts1' then case when v_win is null then 'canceled'
          when ((v_m.ht_home > 0 and v_m.ht_away > 0) = (pick = 'yes')) then 'won' else 'lost' end
        when market = 'btts2' then case when v_win is null then 'canceled'
          when ((v_m.score_home - v_m.ht_home > 0 and v_m.score_away - v_m.ht_away > 0) = (pick = 'yes')) then 'won' else 'lost' end
        else public._sel_outcome(market, pick, v_m.score_home, v_m.score_away) end
     where match_id = p_match and status = 'pending' and market !~ c_stat
       and (market <> 'bb' or not exists (select 1 from unnest(string_to_array(pick, '|')) l where split_part(l, ':', 1) ~ c_stat))
    returning bet_id)
  select array_agg(distinct bet_id) into v_ids from u;
  foreach v_id in array coalesce(v_ids, '{}') loop
    if exists (select 1 from public.bets where id = v_id and status = 'pending') then perform public._resolve_bet(v_id); end if;
  end loop;
  return coalesce(array_length(v_ids, 1), 0);
end $$;
revoke all on function public.settle_match_score(bigint, text) from public, anon, authenticated;
grant execute on function public.settle_match_score(bigint, text) to authenticated, service_role;
