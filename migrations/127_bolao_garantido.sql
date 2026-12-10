-- Bolão com prêmio garantido: a banca completa o prêmio até `guaranteed` se o arrecadado for menor.
-- Ninguém acertou: acumula só o arrecadado (o garantido não passa para o próximo bolão).
alter table public.pools add column if not exists guaranteed numeric(14,2) not null default 0 check (guaranteed >= 0);

create or replace function public._pool_collected(p public.pools) returns numeric
language sql stable set search_path = public as $$
  select round(p.carry + (select count(*) from public.pool_entries e where e.pool_id = p.id) * p.entry * (100 - p.house_pct) / 100, 2)
$$;

create or replace function public._pool_prize(p public.pools) returns numeric
language sql stable set search_path = public as $$
  select greatest(public._pool_collected(p), coalesce(p.guaranteed, 0))
$$;
revoke all on function public._pool_collected(public.pools) from public, anon, authenticated;

create or replace function public.admin_pool_guarantee(p_pool bigint, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare p public.pools;
begin
  perform public._require_perm('sports.manage');
  if p_amount is null or p_amount < 0 or p_amount > 100000 then raise exception 'Valor garantido inválido'; end if;
  select * into p from public.pools where id = p_pool for update;
  if p.id is null or p.status <> 'open' then raise exception 'Esse bolão não está aberto'; end if;
  if p_amount < p.guaranteed and exists (select 1 from public.pool_entries where pool_id = p.id) then
    raise exception 'Bolão já tem palpites: o garantido não pode diminuir';
  end if;
  update public.pools set guaranteed = round(p_amount, 2) where id = p.id;
  perform public._audit('pool.guarantee', 'pool', p.id::text, null, jsonb_build_object('guaranteed', p.guaranteed), jsonb_build_object('guaranteed', round(p_amount, 2)));
end $$;
revoke all on function public.admin_pool_guarantee(bigint, numeric) from public, anon;
grant execute on function public.admin_pool_guarantee(bigint, numeric) to authenticated;

create or replace function public.pool_settle() returns int
language plpgsql security definer set search_path = public as $$
declare p public.pools; m public.matches; e record; v_n int := 0; v_win int; v_prize numeric; v_real numeric; v_each numeric; v_to bigint;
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
    v_real := public._pool_collected(p);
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
      -- ninguém acertou: acumula só o arrecadado; o garantido não passa para o próximo
      v_prize := v_real;
      v_to := public._pool_carry(p.entry, v_real, p.id);
    end if;
    update public.pools set status = 'settled', settled_at = now(), score_home = m.score_home, score_away = m.score_away,
           winners = v_win, prize = v_prize, prize_each = v_each, carried_to = v_to where id = p.id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then perform public._call_push_send(); end if;
  return v_n;
end $$;

CREATE OR REPLACE FUNCTION public.pools_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(x order by x.done, x.starts_at, x.entry), '[]'::jsonb) from (
    select p.id, p.match_id, p.home, p.away, p.league, p.starts_at, p.home_logo, p.away_logo, p.entry, p.house_pct, p.carry, p.guaranteed, p.status,
           p.score_home, p.score_away, p.winners, p.prize_each,
           p.status <> 'open' as done,
           (p.status = 'open' and p.starts_at > now() and m.status = 'open') as can_join,
           m.status as m_status, m.score_home as live_home, m.score_away as live_away,
           coalesce(p.prize, public._pool_prize(p)) as prize,
           (select count(*) from public.pool_entries e where e.pool_id = p.id) as entries,
           (select count(distinct user_id) from public.pool_entries e where e.pool_id = p.id) as players,
           coalesce((select jsonb_agg(jsonb_build_object('h', e.score_home, 'a', e.score_away, 'prize', e.prize) order by e.id)
              from public.pool_entries e where e.pool_id = p.id and e.user_id = auth.uid()), '[]'::jsonb) as mine,
           case when p.status = 'settled' then coalesce((select jsonb_agg(distinct public._short_name(pr))
              from public.pool_entries e join public.profiles pr on pr.id = e.user_id where e.pool_id = p.id and e.prize > 0), '[]'::jsonb) end as winner_names,
           coalesce((public._setting('pool_max_entries'))::text::int, 5) as max_entries
      from public.pools p left join public.matches m on m.id = p.match_id
     where not p.hidden and (p.status = 'open' or p.settled_at > now() - interval '2 days')
  ) x
$function$;

CREATE OR REPLACE FUNCTION public.admin_pools()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public._require_perm('sports.view');
  return coalesce((select jsonb_agg(x order by x.status = 'open' desc, x.starts_at desc) from (
    select p.id, p.match_id, p.home, p.away, p.league, p.starts_at, p.entry, p.house_pct, p.carry, p.guaranteed, p.status,
           p.score_home, p.score_away, p.winners, p.prize_each, p.settled_at, p.hidden,
           count(e.id) as entries, count(distinct e.user_id) as players,
           count(e.id) * p.entry as collected,
           coalesce(p.prize, public._pool_prize(p)) as prize,
           round(count(e.id) * p.entry * p.house_pct / 100, 2) as house
      from public.pools p left join public.pool_entries e on e.pool_id = p.id
     where p.status = 'open' or p.created_at > now() - interval '60 days'
     group by p.id) x), '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('jackpot', coalesce((select jsonb_object_agg(entry, amount) from public.pool_jackpot where amount > 0), '{}'::jsonb)));
end $function$;

revoke all on function public.pool_settle() from public, anon, authenticated;
notify pgrst, 'reload schema';
