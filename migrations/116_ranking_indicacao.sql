-- Ranking semanal de indicação: de segunda 00h a domingo 23h59 (Brasília), conta os amigos que se cadastraram
-- pelo link na semana e depositaram pelo menos referral_rank_min_deposit. Na segunda 00h05 os 3 primeiros
-- (com pelo menos referral_rank_min_friends) ganham freebet, com aviso no sino, push e e-mail. [] desliga.
insert into public.settings (key, value, label) values
  ('referral_rank_prizes', '[50, 30, 20]', 'Ranking semanal de indicação: freebet (R$) do 1º, 2º e 3º ([] desliga)'),
  ('referral_rank_min_friends', '3', 'Ranking semanal de indicação: mínimo de amigos com depósito para ganhar'),
  ('referral_rank_min_deposit', '20', 'Ranking semanal de indicação: depósito mínimo (R$) para o amigo contar')
on conflict (key) do nothing;

create table if not exists public.referral_rank_winners (
  week_start date not null,
  pos int not null,
  user_id uuid references public.profiles(id) on delete set null,
  friends int not null,
  prize numeric not null,
  reward_id bigint,
  created_at timestamptz not null default now(),
  primary key (week_start, pos)
);
alter table public.referral_rank_winners enable row level security;

create or replace function public._week_start(p_at timestamptz default now()) returns timestamptz
language sql stable set search_path = public as $$
  select date_trunc('week', p_at at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
$$;

create or replace function public._short_name(p public.profiles) returns text
language sql stable set search_path = public as $$
  select case when array_length(w, 1) > 1 then initcap(w[1]) || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.'
              else initcap(coalesce(w[1], 'Cliente')) end
  from (select regexp_split_to_array(trim(coalesce(nullif(p.full_name, ''), p.username, '')), '\s+') as w) x
$$;

-- ranking da semana que começa em p_start: indicador, amigos com depósito e quando atingiu (desempate)
create or replace function public._referral_rank(p_start timestamptz)
returns table (user_id uuid, friends int, reached_at timestamptz)
language sql stable security definer set search_path = public as $$
  with f as (
    select p.referred_by, (
      select min(d.created_at) from (
        select t.created_at, sum(t.amount) over (order by t.created_at, t.id) as acc
        from public.transactions t
        where t.user_id = p.id and t.type = 'deposit' and t.status = 'done' and t.created_at < p_start + interval '7 days'
      ) d where d.acc >= coalesce((public._setting('referral_rank_min_deposit'))::text::numeric, 20)) as q_at
    from public.profiles p
    where p.referred_by is not null and p.referred_by <> p.id and not coalesce(p.blocked, false)
      and p.created_at >= p_start and p.created_at < p_start + interval '7 days'
  )
  select f.referred_by, count(*)::int, max(f.q_at)
  from f join public.profiles r on r.id = f.referred_by
  where f.q_at is not null and not coalesce(r.is_admin, false) and r.staff_role is null and not coalesce(r.blocked, false)
  group by f.referred_by
  order by count(*) desc, max(f.q_at)
$$;
revoke execute on function public._referral_rank(timestamptz) from public, anon, authenticated;

create or replace function public.referral_ranking() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_start timestamptz := public._week_start(); v_me uuid := auth.uid(); v_top jsonb; v_my jsonb; v_last jsonb;
  v_prizes jsonb := coalesce(public._setting('referral_rank_prizes'), '[]'::jsonb);
begin
  if jsonb_array_length(v_prizes) = 0 then return null; end if;
  with r as (select k.*, row_number() over (order by k.friends desc, k.reached_at) as pos from public._referral_rank(v_start) k)
  select coalesce(jsonb_agg(jsonb_build_object('pos', r.pos, 'name', public._short_name(p), 'friends', r.friends, 'me', coalesce(r.user_id = v_me, false)) order by r.pos)
           filter (where r.pos <= 10), '[]'::jsonb),
         (array_agg(jsonb_build_object('pos', r.pos, 'friends', r.friends)) filter (where r.user_id = v_me))[1]
    into v_top, v_my
  from r join public.profiles p on p.id = r.user_id;
  select coalesce(jsonb_agg(jsonb_build_object('pos', w.pos, 'name', coalesce(public._short_name(p), 'Cliente'), 'friends', w.friends, 'prize', w.prize) order by w.pos), '[]'::jsonb)
    into v_last
  from public.referral_rank_winners w left join public.profiles p on p.id = w.user_id
  where w.week_start = (v_start - interval '7 days')::date;
  return jsonb_build_object('start', v_start, 'end', v_start + interval '7 days', 'prizes', v_prizes,
    'min_friends', coalesce((public._setting('referral_rank_min_friends'))::text::int, 3),
    'min_deposit', coalesce((public._setting('referral_rank_min_deposit'))::text::numeric, 20),
    'top', v_top, 'me', v_my, 'last', v_last, 'logged', v_me is not null);
end $$;
grant execute on function public.referral_ranking() to anon, authenticated;

-- fecha a semana anterior e paga os 3 primeiros (uma vez por semana). Retorna quantos ganharam.
create or replace function public.referral_rank_close() returns int
language plpgsql security definer set search_path = public as $$
declare v_start timestamptz := public._week_start() - interval '7 days'; v_week date := v_start::date;
  v_prizes jsonb := coalesce(public._setting('referral_rank_prizes'), '[]'::jsonb);
  v_min int := coalesce((public._setting('referral_rank_min_friends'))::text::int, 3);
  r record; v_prize numeric; v_title text; v_body text; v_rw bigint; v_pos int := 0;
begin
  if jsonb_array_length(v_prizes) = 0 then return 0; end if;
  if exists (select 1 from public.referral_rank_winners where week_start = v_week) then return 0; end if;
  for r in select k.*, p.email, p.username from public._referral_rank(v_start) k join public.profiles p on p.id = k.user_id
           where k.friends >= v_min limit jsonb_array_length(v_prizes) loop
    v_pos := v_pos + 1;
    v_prize := (v_prizes->>(v_pos - 1))::numeric;
    continue when coalesce(v_prize, 0) <= 0;
    v_title := 'Freebet de R$ ' || replace(to_char(v_prize, 'FM999990.00'), '.', ',') || ' do ' || v_pos || 'º lugar no ranking de indicação';
    v_body := format('Você ficou em %sº no ranking da semana com %s amigos que depositaram. Sua freebet já está no bilhete. Continue convidando: o ranking recomeça hoje.', v_pos, r.friends);
    v_rw := public._grant_reward(r.user_id, 'freebet', v_prize, v_title, 'ranking-indicacao:' || v_week);
    insert into public.referral_rank_winners (week_start, pos, user_id, friends, prize, reward_id) values (v_week, v_pos, r.user_id, r.friends, v_prize, v_rw);
    insert into public.push_outbox (user_id, title, body) values (r.user_id, v_title, v_body);
    if r.email like '%@%' then
      insert into public.email_outbox (to_email, subject, body, ref)
      values (r.email, v_title,
        format(E'Oi%s!\n\n%s\n\nA freebet tem odd mínima %s, vale por %s dias e o lucro vai para o saldo, sem rollover.\n\nApostar agora: https://realsports.online\n\n+18 | Jogue com responsabilidade.\n',
          coalesce(' ' || nullif(r.username, ''), ''), v_body, coalesce((public._setting('freebet_min_odd'))::text, '1.5'),
          coalesce((public._setting('reward_days'))::text, '7')),
        'ranking-indicacao:' || v_week || ':' || v_pos)
      on conflict (ref) do nothing;
    end if;
  end loop;
  if v_pos > 0 then perform public._call_push_send(); end if;
  return v_pos;
end $$;
revoke all on function public.referral_rank_close() from public, anon, authenticated;

-- segunda 00h05 (Brasília)
select cron.schedule('referral-rank-close', '5 3 * * 1', $$select public.referral_rank_close()$$);
notify pgrst, 'reload schema';
