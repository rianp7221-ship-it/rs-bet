-- Cash out do "empate anula": no empate a perna só devolve a aposta (antes era cotado como se pagasse o prêmio)
CREATE OR REPLACE FUNCTION public.cashout_quote(p_bet bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_b public.bets; v_factor numeric := 1; r record; v_live boolean := false; v_val numeric; v_reason text; v_odd numeric; v_prov text;
  v_oh numeric; v_od numeric; v_oa numeric; v_sum numeric; v_pw numeric;
  v_min numeric := coalesce((public._setting('cashout_min'))::text::numeric, 0);
begin
  select * into v_b from public.bets where id = p_bet and user_id = auth.uid();
  if not found or v_b.status <> 'pending' or v_b.freebet_id is not null then return null; end if;
  if exists (select 1 from public.bet_selections where bet_id = p_bet and boosted) then
    return jsonb_build_object('value', null, 'suspended', true, 'reason', 'Odd turbinada: sem cash out', 'boost', true);
  end if;
  for r in select s.status, s.match_id, s.market, s.pick, s.odd as sel_odd, m.status as m_status, m.starts_at, public._co_odd(m, s.market, s.pick) as now_odd,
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
          -- anulada devolve o valor apostado na perna (odd 1), não o prêmio
          v_live := true; v_factor := v_factor / case when v_prov = 'won' then 1.03 else r.sel_odd end; continue;
        end if;
      end if;
      -- perna "mais de" que já bateu (ex.: Barcelona mais de 2,5 com 3 gols): a fonte tira a linha do ao vivo, mas ela já está ganha
      if r.m_status = 'live' and public._leg_already_won(r.mrow, r.market, r.pick)
         and (r.reason is null or r.reason in ('Mercado suspenso nas casas', 'Mercado travado na fonte', 'Odds desatualizadas na fonte', 'Sem odds ao vivo')) then
        v_live := true; continue;
      end if;
      v_reason := r.reason; v_odd := r.now_odd;
      if coalesce(r.market, '1x2') = '1x2' and r.odd365 >= 1
         and (v_reason is null and (v_odd is null or v_odd <= 1)
              or v_reason in ('Mercado suspenso nas casas', 'Mercado travado na fonte', 'Odds desatualizadas na fonte', 'Sem odds ao vivo')) then
        v_reason := null; v_odd := greatest(r.odd365, 1.01);
      end if;
      if v_reason is not null then return jsonb_build_object('value', null, 'suspended', true, 'reason', v_reason, 'match', r.match_id); end if;
      v_live := v_live or r.m_status = 'live' or r.starts_at <= now();
      -- empate anula: no empate só devolve a aposta; vale chance de vitória x odd apostada + chance de empate x 1 (pelo 1x2 atual)
      if r.market = 'dnb' then
        v_oh := public._co_odd(r.mrow, '1x2', 'home'); v_od := public._co_odd(r.mrow, '1x2', 'draw'); v_oa := public._co_odd(r.mrow, '1x2', 'away');
        if v_oh is null or v_od is null or v_oa is null or least(v_oh, v_od, v_oa) <= 1 then
          return jsonb_build_object('value', null, 'suspended', true, 'reason', 'Mercado indisponível', 'match', r.match_id);
        end if;
        v_sum := 1 / v_oh + 1 / v_od + 1 / v_oa;
        v_pw := case when r.pick = 'home' then 1 / v_oh else 1 / v_oa end / v_sum;
        v_factor := v_factor * (v_pw * r.sel_odd + (1 / v_od) / v_sum) / r.sel_odd;
        continue;
      end if;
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
end $function$;
