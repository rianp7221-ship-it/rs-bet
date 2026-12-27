-- Admin › WhatsApp: o botão Enviar também libera a freebet de R$ 5 (7 dias, odd mínima 1,50), uma vez por cliente
drop function if exists public.admin_whatsapp_mark(uuid);
create function public.admin_whatsapp_mark(p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_granted boolean := false;
begin
  perform public._require_perm('users.view');
  insert into public.whatsapp_contacts (user_id, admin_id) values (p_user, auth.uid());
  perform pg_advisory_xact_lock(hashtext('wa-freebet:' || p_user));
  if not exists (select 1 from public.user_rewards where user_id = p_user and kind = 'freebet' and source like 'whatsapp:%')
     and not exists (select 1 from public.profiles where id = p_user and (blocked or email like '%@conta.excluida')) then
    perform public._require_perm('bonus.manage');
    insert into public.user_rewards (user_id, kind, title, amount, min_odd, status, source, expires_at)
    values (p_user, 'freebet', 'Freebet de R$ 5 do WhatsApp', 5, 1.50, 'disponivel', 'whatsapp:' || current_date, now() + interval '7 days');
    insert into public.notifications (user_id, title, body, popup)
    values (p_user, 'Você ganhou: Freebet de R$ 5 do WhatsApp', 'Use em Minha conta → Bônus ou no bilhete. Odd mínima 1.5, válida por 7 dias. O lucro vai para o saldo, sem rollover.', false);
    v_granted := true;
  end if;
  return jsonb_build_object('granted', v_granted);
end $$;
revoke all on function public.admin_whatsapp_mark(uuid) from public, anon;
grant execute on function public.admin_whatsapp_mark(uuid) to authenticated;
