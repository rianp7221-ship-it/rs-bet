-- indicação só libera com depósito (e apostas resolvidas) de R$ 20, igual ao ranking (antes R$ 10)
update public.settings set value = '20', updated_at = now() where key = 'referral_min_deposit';
