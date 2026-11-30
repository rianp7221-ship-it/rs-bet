-- aviso que abre na tela do cliente (não só no sino) até ele tocar em "Entendi"
alter table public.notifications add column if not exists popup boolean not null default false;

create or replace function public.admin_send_notification(p_user uuid, p_title text, p_body text, p_popup boolean)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  perform public._require_perm('users.message');
  if length(coalesce(trim(p_title), '')) < 3 then raise exception 'Escreva um título'; end if;
  insert into public.notifications (user_id, title, body, created_by, popup)
  select id, trim(p_title), nullif(trim(p_body), ''), auth.uid(), coalesce(p_popup, false) from public.profiles
  where (p_user is null and not blocked) or id = p_user;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.push_outbox (user_id, title, body) values (p_user, trim(p_title), nullif(trim(p_body), ''));
    perform public._call_push_send();
  end if;
  perform public._audit('usuario.mensagem', 'profile', coalesce(p_user::text, 'todos'), null, null,
                        jsonb_build_object('titulo', p_title, 'texto', p_body, 'destinatarios', v_n, 'na_tela', coalesce(p_popup, false)));
  return v_n;
end $$;
revoke all on function public.admin_send_notification(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_send_notification(uuid, text, text, boolean) to authenticated;

create or replace function public.notification_seen(p_id bigint)
returns void language sql security definer set search_path to 'public' as $$
  update public.notifications set read_at = now() where id = p_id and user_id = auth.uid() and read_at is null
$$;
revoke all on function public.notification_seen(bigint) from public, anon;
grant execute on function public.notification_seen(bigint) to authenticated;

create or replace function public._rt_user_notif()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.user_id is not null then
    perform realtime.send(jsonb_build_object('id', new.id, 'title', new.title, 'popup', new.popup), 'notif', 'user:' || new.user_id, true);
  end if;
  return null;
end $$;
