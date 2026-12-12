-- Palpite grátis no bolão: depósito concluído de pelo menos pool_free_min libera 1 palpite grátis no bolão pool_free_pool
-- (1 por conta e por bolão). Palpite grátis não entra no arrecadado e não é devolvido em dinheiro se o bolão for cancelado.
insert into public.settings (key, value, label) values
  ('pool_free_pool', '0', 'Bolão (id) que ganha palpite grátis por depósito (0 = desligado)'),
  ('pool_free_min', '20', 'Depósito mínimo (R$) para ganhar o palpite grátis no bolão')
on conflict (key) do nothing;

alter table public.pool_entries add column if not exists free boolean not null default false;

create table if not exists public.pool_free_tickets (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pool_id bigint not null references public.pools(id) on delete cascade,
  granted_at timestamptz not null default now(),
  used_at timestamptz,
  unique (user_id, pool_id)
);
alter table public.pool_free_tickets enable row level security;

create or replace function public._pool_collected(p public.pools) returns numeric
language sql stable set search_path = public as $$
  select round(p.carry + (select count(*) from public.pool_entries e where e.pool_id = p.id and not e.free) * p.entry * (100 - p.house_pct) / 100, 2)
$$;

create or replace function public._pool_free_reward() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.pools; v_pool bigint := coalesce((public._setting('pool_free_pool'))::text::bigint, 0); v_title text; v_body text;
begin
  if v_pool <= 0 or new.type <> 'deposit' or new.status <> 'done' or (tg_op = 'UPDATE' and old.status = 'done') then return new; end if;
  if new.amount < coalesce((public._setting('pool_free_min'))::text::numeric, 20) then return new; end if;
  select * into p from public.pools where id = v_pool and status = 'open' and starts_at > now();
  if p.id is null then return new; end if;
  insert into public.pool_free_tickets (user_id, pool_id) values (new.user_id, p.id) on conflict do nothing;
  if found then
    v_title := 'Você ganhou um palpite grátis no bolão! 🎁';
    v_body := format('Bolão %s x %s com prêmio de %s. Abra o Bolão na Início e dê seu palpite sem pagar nada.', p.home, p.away,
      'R$ ' || replace(to_char(public._pool_prize(p), 'FM999999990.00'), '.', ','));
    insert into public.notifications (user_id, title, body) values (new.user_id, v_title, v_body);
    insert into public.push_outbox (user_id, title, body) values (new.user_id, v_title, v_body);
  end if;
  return new;
end $$;
drop trigger if exists pool_free_reward on public.transactions;
create trigger pool_free_reward after insert or update of status on public.transactions
  for each row execute function public._pool_free_reward();

create or replace function public.pool_join(p_pool bigint, p_home int, p_away int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := public._me(); p public.pools; m public.matches; v_n int; v_ticket bigint;
  v_max int := coalesce((public._setting('pool_max_entries'))::text::int, 5);
begin
  if p_home is null or p_away is null or p_home not between 0 and 20 or p_away not between 0 and 20 then raise exception 'Placar inválido'; end if;
  select * into p from public.pools where id = p_pool for update;
  if p.id is null or p.status <> 'open' then raise exception 'Esse bolão não está aberto'; end if;
  select * into m from public.matches where id = p.match_id;
  if m.id is null or m.status <> 'open' or m.starts_at <= now() or p.starts_at <= now() then raise exception 'Entradas encerradas: o jogo já começou'; end if;
  select count(*) into v_n from public.pool_entries where pool_id = p.id and user_id = v_user;
  if v_n >= v_max then raise exception 'Você já tem % palpites nesse bolão', v_max; end if;
  if exists (select 1 from public.pool_entries where pool_id = p.id and user_id = v_user and score_home = p_home and score_away = p_away) then
    raise exception 'Você já apostou esse placar nesse bolão';
  end if;
  update public.pool_free_tickets set used_at = now() where user_id = v_user and pool_id = p.id and used_at is null returning id into v_ticket;
  if v_ticket is null then
    perform public._check_play(v_user, p.entry);
    perform public._move(v_user, -p.entry, 'pool', format('Bolão #%s: %s %s x %s %s', p.id, p.home, p_home, p_away, p.away));
  end if;
  insert into public.pool_entries (pool_id, user_id, score_home, score_away, free) values (p.id, v_user, p_home, p_away, v_ticket is not null);
  return jsonb_build_object('ok', true, 'free', v_ticket is not null, 'prize', public._pool_prize(p));
end $$;

create or replace function public._pool_refund(p_id bigint, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare p public.pools; e record; v_n int := 0;
begin
  select * into p from public.pools where id = p_id for update;
  if p.id is null or p.status <> 'open' then return 0; end if;
  for e in select * from public.pool_entries where pool_id = p.id and not free loop
    perform public._move(e.user_id, p.entry, 'pool_refund', format('Bolão #%s cancelado: %s x %s', p.id, p.home, p.away));
    v_n := v_n + 1;
  end loop;
  for e in select user_id, bool_and(free) as all_free from public.pool_entries where pool_id = p.id group by user_id loop
    insert into public.notifications (user_id, title, body) values (e.user_id, 'Bolão cancelado' || case when e.all_free then '' else ': entrada devolvida' end,
      format('O bolão %s x %s foi cancelado (%s).%s', p.home, p.away, p_reason,
        case when e.all_free then ' Seu palpite era grátis, então não houve cobrança.' else ' O valor da sua entrada voltou para o saldo.' end));
  end loop;
  perform public._pool_carry(p.entry, p.carry, p.id);
  update public.pools set status = 'canceled', settled_at = now() where id = p.id;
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
           coalesce((public._setting('pool_max_entries'))::text::int, 5) as max_entries,
           exists (select 1 from public.pool_free_tickets t where t.pool_id = p.id and t.user_id = auth.uid() and t.used_at is null) as free_ticket,
           (p.id = coalesce((public._setting('pool_free_pool'))::text::bigint, 0)) as free_promo,
           coalesce((public._setting('pool_free_min'))::text::numeric, 20) as free_min
      from public.pools p left join public.matches m on m.id = p.match_id
     where not p.hidden and (p.status = 'open' or p.settled_at > now() - interval '2 days')
  ) x
$function$;

notify pgrst, 'reload schema';
