-- Robô de saques: paga qualquer chave (cpf, e-mail, telefone, aleatória) e qualquer nível de revisão/alerta,
-- menos dupla aprovação, respeitando withdraw_auto_max por saque e robo_saque_max_dia por dia. Alertas ficam para conferência manual depois.
CREATE OR REPLACE FUNCTION public._withdraw_auto_ok(p_level text, p_amount numeric)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((public._setting('withdraw_auto'))::text::boolean, false)
     and abs(p_amount) <= coalesce((public._setting('withdraw_auto_max'))::text::numeric, 0)
     and p_level is distinct from 'dupla'
$function$;

CREATE OR REPLACE FUNCTION public.robo_saque_proximo()
 RETURNS TABLE(id bigint, valor numeric, nome text, primeiro_nome text, chave text, tipo text, codigo text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare t public.transactions; p public.profiles; v_nome text; v_hoje numeric;
  v_max numeric := coalesce((public._setting('robo_saque_max_dia'))::text::numeric, 0);
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Sem permissão'; end if;
  -- sem resposta do robô em 10 min: pode ter pago ou não; sai da fila, pausa e avisa para conferir no extrato
  for t in update public.transactions x set payout_status = 'failed',
             payout_error = 'Robô não confirmou em 10 min: confira no extrato da Efí antes de pagar'
           where x.type = 'withdraw' and x.payout_status = 'sending' and x.payout_at < now() - interval '10 minutes'
           returning x.* loop
    perform public._robo_pausar('Robô não confirmou o saque #' || t.id);
    perform public._robo_aviso('robo:sem-resposta:' || t.id, format(
      E'⚠️ *Robô não confirmou o saque #%s* (%s).\nPode ter pago ou não: confira no extrato da Efí ANTES de pagar.\nRobô pausado.',
      t.id, public._brl(abs(t.amount))));
  end loop;
  if coalesce((public._setting('robo_saque_pausado'))::text::boolean, false) then return; end if;
  if exists (select 1 from public.transactions x where x.type = 'withdraw' and x.payout_status = 'sending') then return; end if;
  select coalesce(-sum(x.amount), 0) into v_hoje from public.transactions x
   where x.type = 'withdraw' and x.payout_status = 'sent' and x.payout_id like 'robo:%'
     and x.reviewed_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  for t in select x.* from public.transactions x
            where x.type = 'withdraw' and x.status = 'pending' and x.payout_status = 'queued' and x.pix_key is not null
              and x.pix_key_type in ('cpf', 'email', 'telefone', 'aleatoria')
            order by x.created_at for update skip locked loop
    if t.review_level = 'dupla' then
      update public.transactions set payout_status = null, payout_error = 'Precisa de 2 aprovadores: fica para pagar manual' where transactions.id = t.id;
      continue;
    end if;
    if v_hoje + abs(t.amount) > v_max then continue; end if;
    select * into p from public.profiles where profiles.id = t.user_id;
    v_nome := coalesce(nullif(p.full_name, ''), p.username);
    update public.transactions set payout_status = 'sending', payout_at = now(), payout_error = null where transactions.id = t.id;
    return query select t.id, abs(t.amount), v_nome, split_part(trim(v_nome), ' ', 1), t.pix_key, t.pix_key_type,
      public._pix_brcode(t.pix_key, t.pix_key_type, abs(t.amount), v_nome);
    return;
  end loop;
end $function$;
