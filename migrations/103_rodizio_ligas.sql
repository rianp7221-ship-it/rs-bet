-- 103: ligas sem jogo nas próximas 6 h atualizam em rodízio (6 ligas por minuto, ~1 volta por hora)
-- a varredura de ~400 ligas numa execução só estourava o limite de recursos da Edge Function (546) e parava no começo
select cron.unschedule('sync-odds-rotate') where exists (select 1 from cron.job where jobname = 'sync-odds-rotate');
select cron.schedule('sync-odds-rotate', '* * * * *', $$select public._call_sync_odds('rotate')$$);
