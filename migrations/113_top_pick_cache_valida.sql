-- "Mais apostado do dia": o cache só vale se o jogo ainda estiver aberto, sem suspensão e com odd; senão calcula na hora.
create or replace function public.top_pick_today() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_set(c.val, '{odd}', to_jsonb(public._sel_odd(m, c.val->>'market', c.val->>'pick')))
       from public.rpc_cache c join public.matches m on m.id = (c.val->>'match')::bigint
      where c.key = 'top_pick' and c.at > now() - interval '10 minutes'
        and m.status = 'open' and m.starts_at > now() and public._suspension(m) is null
        and coalesce(public._sel_odd(m, c.val->>'market', c.val->>'pick'), 0) > 1),
    public._top_pick_calc())
$$;
grant execute on function public.top_pick_today() to anon, authenticated;
