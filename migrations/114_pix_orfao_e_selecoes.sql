-- 1) Depósito que ficou "pendente" para sempre: o PIX não chegou a ser gerado (gateway recusou/caiu)
--    ou já venceu há mais de 1 dia sem o reconcile fechar. Vira "rejected", igual aos PIX expirados.
create or replace function public._expire_orphan_deposits() returns int
language sql security definer set search_path = public as $$
  with u as (
    update public.transactions
       set status = 'rejected', reviewed_at = now(),
           review_notes = case when provider_id is null then 'PIX não gerado' else 'PIX expirado' end
     where type = 'deposit' and status = 'pending'
       and ((provider_id is null and created_at < now() - interval '1 hour')
         or coalesce(expires_at, created_at) < now() - interval '1 day')
    returning 1)
  select count(*)::int from u
$$;
select cron.unschedule('expire-orphan-deposits') where exists (select 1 from cron.job where jobname = 'expire-orphan-deposits');
select cron.schedule('expire-orphan-deposits', '*/10 * * * *', 'select public._expire_orphan_deposits()');
select public._expire_orphan_deposits();

-- 2) Seleção de jogo cancelado em bilhete já resolvido continuava "pendente" no histórico.
update public.bet_selections s set status = 'canceled'
  from public.matches m, public.bets b
 where m.id = s.match_id and b.id = s.bet_id
   and s.status = 'pending' and m.status = 'canceled' and b.status <> 'pending';
