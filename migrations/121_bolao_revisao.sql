-- Bolão (revisão): entradas do bolão contam no limite diário de perda; e-mail dos palpites só para quem vê usuários;
-- acumulado sem corrida com a criação do próximo bolão (trava única, sempre antes das linhas de pools); jogo cancelado devolve na hora; placar só vale se bater com o resultado.
CREATE OR REPLACE FUNCTION public._check_play(p_user uuid, p_stake numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare l public.user_limits; v_loss numeric;
begin
  l := public._limits(p_user);
  if l.user_id is null then return; end if;
  if l.self_excluded_until > now() then
    raise exception 'Conta em pausa até %', to_char(l.self_excluded_until at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');
  end if;
  if l.loss_day is not null then
    select coalesce(-sum(amount), 0) into v_loss from public.transactions
     where user_id = p_user and status = 'done' and type in ('bet','casino_bet','win','cashout','casino_win','bet_refund','pool','pool_win','pool_refund')
       and created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
    if v_loss + p_stake > l.loss_day then
      raise exception 'Limite diário de perda atingido (R$ %)', l.loss_day;
    end if;
  end if;
end $$;

create or replace function public._pool_carry(p_entry numeric, p_amount numeric, p_except bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if coalesce(p_amount, 0) <= 0 then return null; end if;
  perform pg_advisory_xact_lock(hashtext('pool-carry'));
  select id into v_id from public.pools where status = 'open' and entry = p_entry and starts_at > now() and id <> coalesce(p_except, 0)
   order by starts_at limit 1 for update;
  if v_id is not null then
    update public.pools set carry = carry + p_amount where id = v_id;
  else
    insert into public.pool_jackpot (entry, amount) values (p_entry, p_amount)
    on conflict (entry) do update set amount = public.pool_jackpot.amount + excluded.amount;
  end if;
  return v_id;
end $$;

create or replace function public.admin_pool_create(p_match bigint, p_entry numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare m public.matches; v_carry numeric := 0; v_id bigint;
begin
  perform public._require_perm('sports.manage');
  if p_entry is null or p_entry < 1 or p_entry > 1000 then raise exception 'Valor de entrada inválido'; end if;
  select * into m from public.matches where id = p_match;
  if m.id is null then raise exception 'Jogo não encontrado'; end if;
  if m.status <> 'open' or m.starts_at <= now() + interval '5 minutes' then raise exception 'Esse jogo já começou ou não está aberto'; end if;
  if exists (select 1 from public.pools where match_id = m.id and entry = p_entry and status = 'open') then
    raise exception 'Já existe um bolão de R$ % para esse jogo', p_entry;
  end if;
  perform pg_advisory_xact_lock(hashtext('pool-carry'));
  delete from public.pool_jackpot where entry = p_entry returning amount into v_carry;
  insert into public.pools (match_id, home, away, league, starts_at, home_logo, away_logo, entry, house_pct, carry, created_by)
  values (m.id, m.home, m.away, m.league, m.starts_at, m.home_logo, m.away_logo, p_entry,
          coalesce((public._setting('pool_house_pct'))::text::numeric, 30), coalesce(v_carry, 0), auth.uid())
  returning id into v_id;
  perform public._audit('pool.create', 'pool', v_id::text, null, null,
    jsonb_build_object('match', m.id, 'jogo', m.home || ' x ' || m.away, 'entry', p_entry, 'carry', coalesce(v_carry, 0)));
  return v_id;
end $$;

create or replace function public.admin_pool_entries(p_pool bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_perm('sports.view');
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'user_id', e.user_id, 'name', public._short_name(pr), 'email', case when public.has_perm('users.view') then pr.email end,
      'h', e.score_home, 'a', e.score_away, 'prize', e.prize, 'at', e.created_at) order by e.created_at)
    from public.pool_entries e join public.profiles pr on pr.id = e.user_id where e.pool_id = p_pool), '[]'::jsonb);
end $$;

create or replace function public.pool_settle() returns int
language plpgsql security definer set search_path = public as $$
declare p public.pools; m public.matches; e record; v_n int := 0; v_win int; v_prize numeric; v_each numeric; v_to bigint;
  v_title text; v_body text;
begin
  perform pg_advisory_xact_lock(hashtext('pool-carry'));
  for p in select * from public.pools x where status = 'open'
             and (starts_at < now() or exists (select 1 from public.matches mm where mm.id = x.match_id and mm.status = 'canceled'))
           order by id for update skip locked loop
    select * into m from public.matches where id = p.match_id;
    if m.id is null then
      if p.starts_at < now() - interval '1 day' then perform public._pool_refund(p.id, 'jogo removido'); v_n := v_n + 1; end if;
      continue;
    end if;
    if m.status = 'canceled' then perform public._pool_refund(p.id, 'jogo cancelado ou adiado'); v_n := v_n + 1; continue; end if;
    if m.status <> 'settled' then continue; end if;
    -- igual ao settle_match: o placar só vale se bate com o resultado (liquidação manual pode deixar placar parcial ou vazio)
    if m.score_home is null or m.score_away is null or m.result is distinct from
       (case when m.score_home > m.score_away then 'home' when m.score_home < m.score_away then 'away' else 'draw' end) then
      if p.starts_at < now() - interval '12 hours' then perform public._pool_refund(p.id, 'placar final não confirmado'); v_n := v_n + 1; end if;
      continue;
    end if;
    v_prize := public._pool_prize(p);
    select count(*) into v_win from public.pool_entries where pool_id = p.id and score_home = m.score_home and score_away = m.score_away;
    v_each := case when v_win > 0 then floor(v_prize / v_win * 100) / 100 end;
    v_to := null;
    if v_win > 0 then
      for e in select * from public.pool_entries where pool_id = p.id and score_home = m.score_home and score_away = m.score_away loop
        update public.pool_entries set prize = v_each where id = e.id;
        perform public._move(e.user_id, v_each, 'pool_win', format('Prêmio do bolão #%s: %s %s x %s %s', p.id, p.home, m.score_home, m.score_away, p.away));
      end loop;
      for e in select user_id, count(*) as n from public.pool_entries where pool_id = p.id and prize > 0 group by user_id loop
        v_title := 'Você acertou o placar do bolão! 🏆';
        v_body := format('%s %s x %s %s. Você ganhou %s no bolão e o valor já está no seu saldo.', p.home, m.score_home, m.score_away, p.away,
          'R$ ' || replace(to_char(v_each * e.n, 'FM999999990.00'), '.', ','));
        insert into public.notifications (user_id, title, body) values (e.user_id, v_title, v_body);
        insert into public.push_outbox (user_id, title, body) values (e.user_id, v_title, v_body);
      end loop;
    else
      v_to := public._pool_carry(p.entry, v_prize, p.id);
    end if;
    update public.pools set status = 'settled', settled_at = now(), score_home = m.score_home, score_away = m.score_away,
           winners = v_win, prize = v_prize, prize_each = v_each, carried_to = v_to where id = p.id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then perform public._call_push_send(); end if;
  return v_n;
end $$;

create or replace function public.admin_pool_cancel(p_pool bigint, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform public._require_perm('sports.manage');
  if length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Escreva o motivo'; end if;
  -- trava única do acumulado, sempre antes das linhas de pools (mesma ordem da apuração e da criação)
  perform pg_advisory_xact_lock(hashtext('pool-carry'));
  if not exists (select 1 from public.pools where id = p_pool and status = 'open') then raise exception 'Esse bolão não está aberto'; end if;
  v_n := public._pool_refund(p_pool, trim(p_reason));
  perform public._audit('pool.cancel', 'pool', p_pool::text, trim(p_reason), null, jsonb_build_object('refunds', v_n));
  return v_n;
end $$;

revoke all on function public._pool_carry(numeric, numeric, bigint), public.pool_settle() from public, anon, authenticated;
notify pgrst, 'reload schema';
