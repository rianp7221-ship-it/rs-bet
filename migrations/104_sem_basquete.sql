-- 104: basquete fora do site. Sem jogos novos (cron sync-odds-basket desligado), jogos abertos sem aposta pendente cancelados
-- e nenhuma aposta nova em basquete. O sync-odds-basket-live segue só para liquidar os bilhetes que já existem (desligado na 105).
select cron.unschedule('sync-odds-basket') where exists (select 1 from cron.job where jobname = 'sync-odds-basket');

update public.matches m set status = 'canceled'
 where m.sport = 'Basquete' and m.status in ('open', 'live')
   and not exists (select 1 from public.bet_selections s where s.match_id = m.id and s.status = 'pending');

create or replace function public._no_basket_bets() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.matches where id = new.match_id and sport = 'Basquete') then
    raise exception 'Basquete indisponível para apostas';
  end if;
  return new;
end $$;
drop trigger if exists no_basket_bets on public.bet_selections;
create trigger no_basket_bets before insert on public.bet_selections for each row execute function public._no_basket_bets();
