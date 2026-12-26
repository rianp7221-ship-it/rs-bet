-- Celular com WhatsApp no cadastro (para avisos e campanhas). Guardado como 55 + DDD + número.
alter table public.profiles add column if not exists phone text;

create or replace function public._phone_ok(p text) returns text
language sql immutable set search_path to 'public' as $$
  select case when d ~ '^[1-9][1-9]9[0-9]{8}$' then '55' || d end
  from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^55(?=[0-9]{11}$)', '') d) x
$$;

create or replace function public.handle_new_user()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v_ref uuid; v_aff bigint;
  v_cpf text := public._cpf_ok(new.raw_user_meta_data->>'cpf');
  v_name text := nullif(regexp_replace(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), '\s+', ' ', 'g'), '');
  v_phone text := public._phone_ok(new.raw_user_meta_data->>'phone');
begin
  if v_cpf is null then raise exception 'CPF inválido'; end if;
  if exists (select 1 from public.profiles where cpf = v_cpf) then raise exception 'Este CPF já está em outra conta'; end if;
  if v_name is null or v_name !~ '\S+\s+\S+' then raise exception 'Informe o nome completo'; end if;
  if coalesce(new.raw_user_meta_data->>'ref', '') ~ '^[0-9a-f]{8}$' then
    select id into v_ref from public.profiles where left(id::text, 8) = new.raw_user_meta_data->>'ref' limit 1;
  end if;
  select id into v_aff from public.affiliates where code = lower(coalesce(new.raw_user_meta_data->>'aff', '')) and active;
  insert into public.profiles (id, email, username, is_admin, referred_by, affiliate_id, cpf, full_name, phone)
  values (new.id, new.email,
          coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), left(split_part(v_name, ' ', 1), 30)),
          lower(new.email) = 'rianp7221@gmail.com', v_ref, v_aff, v_cpf, left(v_name, 120), v_phone)
  on conflict (id) do nothing;
  return new;
end $function$;

create or replace function public.set_my_phone(p_phone text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare v_phone text := public._phone_ok(p_phone);
begin
  if v_phone is null then raise exception 'Celular inválido. Use DDD + número, ex.: (64) 99999-9999'; end if;
  update public.profiles set phone = v_phone where id = public._me();
  return v_phone;
end $$;
revoke all on function public.set_my_phone(text) from public, anon;
grant execute on function public.set_my_phone(text) to authenticated;
