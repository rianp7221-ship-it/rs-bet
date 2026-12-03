-- Freebet no 1º depósito: quem se cadastrou e nunca depositou recebe a oferta (sino, push e e-mail);
-- ao concluir o 1º depósito de pelo menos first_deposit_min, a freebet entra sozinha (1 vez por conta).
insert into public.settings (key, value, label) values
  ('first_deposit_min', '10', 'Depósito mínimo (R$) para liberar a freebet de 1º depósito')
on conflict (key) do nothing;

create table if not exists public.first_deposit_offers (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  amount numeric not null check (amount > 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  granted_at timestamptz
);
alter table public.first_deposit_offers enable row level security;

-- Cria a oferta para todos os cadastrados sem depósito concluído e avisa. Retorna quantos receberam.
create or replace function public.first_deposit_campaign(p_amount numeric, p_days int default 7) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_amt text := replace(to_char(p_amount, 'FM999990.00'), '.', ',');
  v_min text := replace(to_char(coalesce((public._setting('first_deposit_min'))::text::numeric, 10), 'FM999990.00'), '.', ',');
  v_title text := 'Freebet de R$ ' || v_amt || ' no seu 1º depósito';
  v_body text := format('Faça seu primeiro depósito de R$ %s ou mais em até %s dias e ganhe uma freebet de R$ %s na hora, para usar no bilhete que quiser.', v_min, p_days, v_amt);
  r record; n int := 0;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Valor inválido'; end if;
  for r in
    select p.id, p.email, p.username from public.profiles p
    where not coalesce(p.is_admin, false) and p.staff_role is null and not coalesce(p.blocked, false)
      and not exists (select 1 from public.transactions t where t.user_id = p.id and t.type = 'deposit' and t.status = 'done')
      and not exists (select 1 from public.user_limits l where l.user_id = p.id and l.self_excluded_until > now())
      and not exists (select 1 from public.first_deposit_offers o where o.user_id = p.id)
  loop
    insert into public.first_deposit_offers (user_id, amount, expires_at) values (r.id, p_amount, now() + make_interval(days => p_days));
    insert into public.notifications (user_id, title, body) values (r.id, v_title, v_body);
    insert into public.push_outbox (user_id, title, body) values (r.id, v_title, v_body);
    if r.email like '%@%' then
      insert into public.email_outbox (to_email, subject, body, ref)
      values (r.email, v_title,
        format(E'Oi%s!\n\nSua conta na Real Sports já está pronta, só falta o primeiro depósito. E para começar bem, separamos um presente: %s.\n\n%s\n\nO depósito é por PIX e cai na hora. A freebet tem odd mínima %s e o lucro vai para o saldo, sem rollover.\n\nDepositar agora: https://realsports.online\n\n+18 | Jogue com responsabilidade.\n',
          coalesce(' ' || nullif(r.username, ''), ''), lower(v_title), v_body, coalesce((public._setting('freebet_min_odd'))::text, '1.5')),
        'primeiro-deposito:' || r.id)
      on conflict (ref) do nothing;
    end if;
    n := n + 1;
  end loop;
  if n > 0 then perform public._call_push_send(); end if;
  return n;
end $$;
revoke all on function public.first_deposit_campaign(numeric, int) from public, anon, authenticated;

create or replace function public._first_deposit_reward() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.first_deposit_offers;
begin
  if new.type <> 'deposit' or new.status <> 'done' or (tg_op = 'UPDATE' and old.status = 'done') then return new; end if;
  if new.amount < coalesce((public._setting('first_deposit_min'))::text::numeric, 10) then return new; end if;
  update public.first_deposit_offers set granted_at = now()
  where user_id = new.user_id and granted_at is null and expires_at > now()
    and not exists (select 1 from public.transactions t where t.user_id = new.user_id and t.type = 'deposit' and t.status = 'done' and t.id <> new.id)
  returning * into o;
  if found then
    perform public._grant_reward(new.user_id, 'freebet', o.amount,
      'Freebet de R$ ' || replace(to_char(o.amount, 'FM999990.00'), '.', ',') || ' do 1º depósito', 'primeiro-deposito');
  end if;
  return new;
end $$;
drop trigger if exists first_deposit_reward on public.transactions;
create trigger first_deposit_reward after insert or update of status on public.transactions
  for each row execute function public._first_deposit_reward();
