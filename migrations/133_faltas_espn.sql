-- faltas conferidas com a ESPN: settle_match_stats recebe o que ainda espera (p_hold) e liquida faltas/laterais fora dele
drop function if exists public.settle_match_stats(bigint, text);
create or replace function public.settle_match_stats(p_match bigint, p_result text, p_hold text default '^(fo|th)[0-9]+$')
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_m public.matches; v_ids bigint[]; v_id bigint;
begin
  perform public._require_perm('sports.manage');
  if p_result not in ('home','draw','away') then raise exception 'Resultado inválido'; end if;
  select * into v_m from public.matches where id = p_match and status <> 'settled';
  if not found or v_m.score_home is null or v_m.score_away is null then return 0; end if;
  if (case when v_m.score_home > v_m.score_away then 'home' when v_m.score_home < v_m.score_away then 'away' else 'draw' end) <> p_result then return 0; end if;
  with u as (
    update public.bet_selections set status = case
        when market = 'c1x2' or market ~ '^co[0-9]' then public._corner_outcome(market, pick, v_m.corners_home, v_m.corners_away)
        when market ~ '^k[0-9]' then public._card_outcome(market, pick, v_m.cards_home, v_m.cards_away)
        when market ~ '^s([0-9]+|1x2)$' then public._stat_outcome(market, pick, v_m.shots_home, v_m.shots_away)
        when market ~ '^t([0-9]+|1x2)$' then public._stat_outcome(market, pick, v_m.sot_home, v_m.sot_away)
        when market ~ '^(ch|ca|kh|ka|sh|sa)[0-9]+$' then public._ou_outcome(market, pick,
           case left(market, 2) when 'ch' then v_m.corners_home when 'ca' then v_m.corners_away when 'kh' then v_m.cards_home
                                when 'ka' then v_m.cards_away when 'sh' then v_m.shots_home else v_m.shots_away end)
        when market ~ '^fo[0-9]+$' then public._ou_outcome(market, pick, v_m.fouls_home + v_m.fouls_away)
        when market ~ '^th[0-9]+$' then public._ou_outcome(market, pick, v_m.throwins_home + v_m.throwins_away)
        else public._bb_outcome(v_m, pick) end
     where match_id = p_match and status = 'pending'
       and (market = 'c1x2' or market ~ '^(co|k)[0-9]' or market ~ '^(s|t)([0-9]+|1x2)$' or market ~ '^(ch|ca|kh|ka|sh|sa|fo|th)[0-9]+$' or market = 'bb')
       and (market <> 'bb' or not exists (select 1 from unnest(string_to_array(pick, '|')) l where split_part(l, ':', 1) ~ p_hold))
       and (market = 'bb' or market !~ p_hold)
    returning bet_id)
  select array_agg(distinct bet_id) into v_ids from u;
  foreach v_id in array coalesce(v_ids, '{}') loop
    if exists (select 1 from public.bets where id = v_id and status = 'pending') then perform public._resolve_bet(v_id); end if;
  end loop;
  return coalesce(array_length(v_ids, 1), 0);
end $$;
revoke all on function public.settle_match_stats(bigint, text, text) from public, anon, authenticated;
grant execute on function public.settle_match_stats(bigint, text, text) to authenticated, service_role;
