-- Múltipla com um jogo já encerrado esperando as estatísticas finais (STATS_STABLE_MS no sync-odds): o cash out não trava o
-- bilhete inteiro; a perna vale pela leitura do apito (placar e números da 365 já gravados no jogo), como em settle_match.
create or replace function public._provisional_outcome(m public.matches, p_market text, p_pick text)
returns text language plpgsql stable set search_path to 'public' as $$
declare v_res text := case when m.score_home > m.score_away then 'home' when m.score_home < m.score_away then 'away'
                          when m.score_home = m.score_away then 'draw' end;
  v_win text := case when m.ht_home > m.ht_away then 'home' when m.ht_home < m.ht_away then 'away' when m.ht_home = m.ht_away then 'draw' end;
begin
  if v_res is null then return null; end if;
  return case
    when p_market = '1x2' then case when p_pick = v_res then 'won' else 'lost' end
    when p_market = 'c1x2' or p_market ~ '^co[0-9]' then public._corner_outcome(p_market, p_pick, m.corners_home, m.corners_away)
    when p_market ~ '^k[0-9]' then public._card_outcome(p_market, p_pick, m.cards_home, m.cards_away)
    when p_market ~ '^s([0-9]+|1x2)$' then public._stat_outcome(p_market, p_pick, m.shots_home, m.shots_away)
    when p_market ~ '^t([0-9]+|1x2)$' then public._stat_outcome(p_market, p_pick, m.sot_home, m.sot_away)
    when p_market = 'bb' then public._bb_outcome(m, p_pick)
    when p_market in ('ou05','ou45','ou55') then public._ou_outcome(p_market, p_pick, m.score_home + m.score_away)
    when p_market = 'ht1x2' then case when v_win is null then 'canceled' when v_win = p_pick then 'won' else 'lost' end
    when p_market ~ '^hto[0-9]' then public._ou_outcome(p_market, p_pick, m.ht_home + m.ht_away)
    when p_market = 'btts1' then case when v_win is null then 'canceled'
      when ((m.ht_home > 0 and m.ht_away > 0) = (p_pick = 'yes')) then 'won' else 'lost' end
    when p_market = 'btts2' then case when v_win is null then 'canceled'
      when ((m.score_home - m.ht_home > 0 and m.score_away - m.ht_away > 0) = (p_pick = 'yes')) then 'won' else 'lost' end
    when p_market ~ '^(ch|ca|kh|ka|sh|sa)[0-9]+$' then public._ou_outcome(p_market, p_pick,
      case left(p_market, 2) when 'ch' then m.corners_home when 'ca' then m.corners_away when 'kh' then m.cards_home
                             when 'ka' then m.cards_away when 'sh' then m.shots_home else m.shots_away end)
    when p_market ~ '^fo[0-9]+$' then public._ou_outcome(p_market, p_pick, m.fouls_home + m.fouls_away)
    when p_market ~ '^th[0-9]+$' then public._ou_outcome(p_market, p_pick, m.throwins_home + m.throwins_away)
    else public._sel_outcome(p_market, p_pick, m.score_home, m.score_away) end;
end $$;
revoke all on function public._provisional_outcome(public.matches, text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cashout_quote(p_bet bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_b public.bets; v_factor numeric := 1; r record; v_live boolean := false; v_val numeric; v_reason text; v_odd numeric; v_prov text;
  v_min numeric := coalesce((public._setting('cashout_min'))::text::numeric, 0);
begin
  select * into v_b from public.bets where id = p_bet and user_id = auth.uid();
  if not found or v_b.status <> 'pending' or v_b.freebet_id is not null then return null; end if;
  if exists (select 1 from public.bet_selections where bet_id = p_bet and boosted) then
    return jsonb_build_object('value', null, 'suspended', true, 'reason', 'Odd turbinada: sem cash out', 'boost', true);
  end if;
  for r in select s.status, s.match_id, s.market, s.pick, m.status as m_status, m.starts_at, public._co_odd(m, s.market, s.pick) as now_odd,
                  public._suspension(m) as reason, m.suspend_reason as m_reason, m as mrow,
                  case when m.status = 'live' and m.odds365_at > now() - interval '20 seconds' then (m.odds365 ->> s.pick)::numeric end as odd365
           from public.bet_selections s join public.matches m on m.id = s.match_id where s.bet_id = p_bet loop
    if r.status = 'lost' then return null; end if;
    if r.status = 'pending' then
      if r.m_status not in ('open','live') then return null; end if;
      -- jogo encerrado esperando as estatísticas finais: vale a leitura do apito (ganha = odd 1,03; perdida = sem cash out)
      if r.m_status = 'live' and r.m_reason = 'Aguardando estatísticas' then
        v_prov := public._provisional_outcome(r.mrow, r.market, r.pick);
        if v_prov = 'lost' then return null; end if;
        if v_prov in ('won', 'canceled') then
          v_live := true; v_factor := v_factor / case when v_prov = 'won' then 1.03 else 1 end; continue;
        end if;
      end if;
      v_reason := r.reason; v_odd := r.now_odd;
      if coalesce(r.market, '1x2') = '1x2' and r.odd365 >= 1
         and (v_reason is null and (v_odd is null or v_odd <= 1)
              or v_reason in ('Mercado suspenso nas casas', 'Mercado travado na fonte', 'Odds desatualizadas na fonte', 'Sem odds ao vivo')) then
        v_reason := null; v_odd := greatest(r.odd365, 1.01);
      end if;
      if v_reason is not null then return jsonb_build_object('value', null, 'suspended', true, 'reason', v_reason, 'match', r.match_id); end if;
      v_live := v_live or r.m_status = 'live' or r.starts_at <= now();
      if v_odd is null or v_odd <= 1 then
        return jsonb_build_object('value', null, 'suspended', true, 'reason', 'Mercado indisponível', 'match', r.match_id);
      end if;
      v_factor := v_factor / v_odd;
    end if;
  end loop;
  v_val := least(round(v_b.potential * v_factor * case when v_live then 0.92 else 0.95 end, 2), v_b.potential);
  if v_min > 0 and v_val < v_min then
    return jsonb_build_object('value', null, 'suspended', true, 'reason', 'Abaixo do mínimo', 'now', v_val, 'min', v_min);
  end if;
  return jsonb_build_object('value', v_val, 'suspended', false, 'live', v_live);
end $function$

;
