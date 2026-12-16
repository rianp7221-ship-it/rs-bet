-- Ao vivo: a odd não pode saltar entre o pedido e a confirmação (7 s). Ex.: pedido @ 1,65 em escanteios
-- registrado @ 15 porque a fonte trocou a linha nesse intervalo. Subida de até 25% segue aceita (odd normal do ao vivo).
create or replace function public.place_bet_confirm(p_request bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_user uuid := public._me(); v_r public.bet_requests; v_q jsonb; v_why text; v_bet bigint;
  v_wait int := greatest(coalesce((public._setting('live_bet_delay'))::text::int, 7), 3);
begin
  select * into v_r from public.bet_requests where id = p_request and user_id = v_user for update;
  if not found or v_r.status <> 'waiting' then raise exception 'Pedido de aposta não encontrado'; end if;
  if v_r.created_at > now() - make_interval(secs => v_wait - 1) then raise exception 'Aguarde a confirmação da aposta'; end if;
  v_q := public._bet_quote(v_r.selections);
  if v_r.created_at < now() - interval '60 seconds' then v_why := 'Pedido expirado. Tente de novo.';
  elsif v_q ? 'error' then v_why := 'Aposta recusada: ' || (v_q->>'error');
  elsif v_q->'scores' <> v_r.scores then v_why := 'Aposta recusada: gol no jogo';
  elsif (v_q->>'total')::numeric < v_r.total_odd then v_why := format('Aposta recusada: a odd caiu para %s. Tente de novo.', v_q->>'total');
  elsif (v_q->>'total')::numeric > v_r.total_odd * 1.25 then v_why := format('Aposta recusada: a odd mudou para %s. Confira e tente de novo.', v_q->>'total');
  end if;
  if v_why is not null then
    update public.bet_requests set status = 'rejected', reason = v_why, done_at = now() where id = p_request;
    return null;
  end if;
  perform set_config('rs.live_ok', '1', true);
  v_bet := public.place_bet(v_r.selections, v_r.stake);
  perform set_config('rs.live_ok', '', true);
  -- a odd pode ter mudado entre a conferência e o registro: nunca aceitar abaixo do pedido nem um salto acima dele
  if (select total_odd from public.bets where id = v_bet) not between v_r.total_odd and v_r.total_odd * 1.25 then
    raise exception 'A odd mudou durante a confirmação. Tente de novo.';
  end if;
  update public.bet_requests set status = 'placed', bet_id = v_bet, done_at = now() where id = p_request;
  return v_bet;
end $function$;
