-- Alertas de risco desligados: nada novo é criado e os abertos são fechados.
create or replace function public._alert(p_kind text, p_sev text, p_user uuid, p_ref text, p_msg text)
returns void language plpgsql security definer set search_path = public as $$ begin return; end $$;
select cron.unschedule('scan-alerts') where exists (select 1 from cron.job where jobname = 'scan-alerts');
alter table public.alerts disable trigger rt_admin_alert;
update public.alerts set status = 'resolvido', resolved_at = now(), resolution = coalesce(resolution, 'Alertas desligados')
 where status <> 'resolvido';
alter table public.alerts enable trigger rt_admin_alert;

-- Reconciliação: divergência de saldo calculada na hora (antes contava alertas "saldo_divergente").
create or replace function public.admin_reconciliation(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_perm('finance.view');
  return jsonb_build_object(
    'days', coalesce((select jsonb_agg(to_jsonb(x) order by x.day) from (
       select (created_at at time zone 'America/Sao_Paulo')::date as day,
         coalesce(sum(amount) filter (where type = 'deposit'), 0) as deposits,
         count(*) filter (where type = 'deposit') as deposits_n,
         coalesce(-sum(amount) filter (where type = 'withdraw'), 0) as withdrawals,
         count(*) filter (where type = 'withdraw') as withdrawals_n,
         coalesce(sum(fee), 0) as fees,
         coalesce(sum(amount) filter (where type in ('deposit','withdraw')), 0) - coalesce(sum(fee), 0) as net
       from public.transactions where status = 'done' and type in ('deposit','withdraw') and created_at >= p_from and created_at < p_to
       group by 1) x), '[]'),
    'retained', (select coalesce(sum(balance), 0) from public.profiles),
    'pending_withdrawals', (select coalesce(-sum(amount), 0) from public.transactions where type = 'withdraw' and status = 'pending'),
    'pending_deposits', (select coalesce(sum(amount), 0) from public.transactions where type = 'deposit' and status = 'pending'),
    'ledger_diff', (select count(*) from public.profiles p
       left join (select user_id, sum(amount) filter (where status = 'done' or (type = 'withdraw' and status = 'pending')) s
                    from public.transactions group by user_id) t on t.user_id = p.id
      where p.balance <> coalesce(t.s, 0)));
end $$;
