-- Alertas de risco desligados: nada novo é criado e os abertos são fechados.
create or replace function public._alert(p_kind text, p_sev text, p_user uuid, p_ref text, p_msg text)
returns void language plpgsql security definer set search_path = public as $$ begin return; end $$;
select cron.unschedule('scan-alerts') where exists (select 1 from cron.job where jobname = 'scan-alerts');
alter table public.alerts disable trigger rt_admin_alert;
update public.alerts set status = 'resolvido', resolved_at = now(), resolution = coalesce(resolution, 'Alertas desligados')
 where status <> 'resolvido';
alter table public.alerts enable trigger rt_admin_alert;
