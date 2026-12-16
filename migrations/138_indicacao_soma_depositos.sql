-- Indicação: o mínimo vale pela soma dos depósitos do indicado (2 x R$ 10 = R$ 20), não só pelo 1º depósito.
-- Só para indicados cadastrados a partir desta mudança; os antigos seguem a regra do 1º depósito.
create or replace function public._referral_check(p_user uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare p public.profiles; v_min numeric := coalesce((public._setting('referral_min_deposit'))::text::numeric, 0); v_dep numeric; v_bet numeric;
begin
  select * into p from public.profiles where id = p_user;
  if p.referred_by is null or p.referred_by = p.id then return; end if;
  if exists (select 1 from public.profiles where id = p.referred_by and referral_banned) then return; end if;
  if exists (select 1 from public.user_bonuses where source = 'indicacao:' || p.id) then return; end if;
  if p.created_at >= timestamptz '2026-12-16 01:25:00+00' then
    select sum(amount) into v_dep from public.transactions where user_id = p.id and type = 'deposit' and status = 'done';
  else
    select amount into v_dep from public.transactions where user_id = p.id and type = 'deposit' and status = 'done' order by created_at, id limit 1;
  end if;
  if v_dep is null or v_dep < v_min then return; end if;
  select coalesce(sum(stake), 0) into v_bet from public.bets where user_id = p.id and freebet_id is null and status in ('won','lost');
  v_bet := v_bet + coalesce((select -sum(amount) from public.transactions where user_id = p.id and type = 'casino_bet' and status = 'done'), 0);
  if v_bet < v_min then return; end if;
  perform public._grant_bonus(p.referred_by, null, 'indicacao', coalesce((public._setting('referral_reward'))::text::numeric, 0),
    coalesce((public._setting('referral_rollover'))::text::numeric, 1), 1.5, 30, 'indicação de ' || coalesce(p.username, 'amigo'), 'indicacao:' || p.id);
end $function$;
