-- Admin › WhatsApp: mensagem pronta enviada à mão pelo celular do admin (wa.me), com registro de quem já recebeu
create table if not exists public.whatsapp_contacts (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id),
  admin_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_contacts_user on public.whatsapp_contacts (user_id, created_at desc);
alter table public.whatsapp_contacts enable row level security;

create or replace function public.admin_whatsapp_mark(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_perm('users.view');
  insert into public.whatsapp_contacts (user_id, admin_id) values (p_user, auth.uid());
end $$;
revoke all on function public.admin_whatsapp_mark(uuid) from public, anon;
grant execute on function public.admin_whatsapp_mark(uuid) to authenticated;

create or replace function public.admin_whatsapp_users()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_perm('users.view');
  return coalesce((select jsonb_agg(x order by x.last_deposit desc nulls last, x.created_at desc) from (
    select p.id, p.full_name, p.email, p.phone, p.created_at, p.blocked, p.balance,
      (select coalesce(sum(t.amount), 0) from public.transactions t where t.user_id = p.id and t.type = 'deposit' and t.status = 'done') as deposits,
      (select max(t.created_at) from public.transactions t where t.user_id = p.id and t.type = 'deposit' and t.status = 'done') as last_deposit,
      (select max(b.created_at) from public.bets b where b.user_id = p.id) as last_bet,
      (select coalesce(sum(w.amount), 0) from public.user_rewards w where w.user_id = p.id and w.kind = 'freebet' and w.status = 'disponivel' and w.expires_at > now()) as freebet,
      greatest((select max(c.created_at) from public.whatsapp_contacts c where c.user_id = p.id),
               (select max(o.sent_at) from public.whatsapp_outbox o where o.to_number = p.phone and o.ref like 'freebet-wa-%')) as contacted_at,
      exists (select 1 from public.whatsapp_outbox o where o.to_number = p.phone and o.error like '%"exists":false%') as no_wa
    from public.profiles p
    where p.phone is not null and p.email not like '%@conta.excluida' and not p.is_admin and p.staff_role is null) x), '[]'::jsonb);
end $$;
