-- Admin › WhatsApp: clientes que cadastraram o celular
create or replace function public.admin_whatsapp_users()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_perm('users.view');
  return coalesce((select jsonb_agg(x order by x.last_deposit desc nulls last, x.created_at desc) from (
    select p.id, p.full_name, p.email, p.phone, p.created_at, p.blocked, p.balance,
      (select coalesce(sum(t.amount), 0) from public.transactions t where t.user_id = p.id and t.type = 'deposit' and t.status = 'done') as deposits,
      (select max(t.created_at) from public.transactions t where t.user_id = p.id and t.type = 'deposit' and t.status = 'done') as last_deposit,
      (select max(b.created_at) from public.bets b where b.user_id = p.id) as last_bet
    from public.profiles p
    where p.phone is not null and p.email not like '%@conta.excluida' and not p.is_admin and p.staff_role is null) x), '[]'::jsonb);
end $$;
revoke all on function public.admin_whatsapp_users() from public, anon;
grant execute on function public.admin_whatsapp_users() to authenticated;
