-- 105: último bilhete de basquete (#9542) cancelado com devolução; sem nada pendente, o basquete sai de vez
select cron.unschedule('sync-odds-basket-live') where exists (select 1 from cron.job where jobname = 'sync-odds-basket-live');

update public.matches m set status = 'canceled'
 where m.sport = 'Basquete' and m.status in ('open', 'live')
   and not exists (select 1 from public.bet_selections s join public.bets b on b.id = s.bet_id
                    where s.match_id = m.id and s.status = 'pending' and b.status = 'pending');
