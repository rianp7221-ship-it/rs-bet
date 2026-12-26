-- Escanteios/cartões/chutes: liga com 5+ jogos liquidados em 30 dias só oferece o mercado se 90% deles tiveram o número
-- (antes 1 jogo de amostra na 365Scores bastava, e ligas como a Second League Egito tinham só ~55% apurados).
with h as (
  select league, count(*) n,
    count(*) filter (where corners_home is not null) c,
    count(*) filter (where cards_home is not null) k,
    count(*) filter (where shots_home is not null and sot_home is not null) s
  from public.matches where status = 'settled' and sport = 'Futebol' and starts_at > now() - interval '30 days' group by 1)
update public.league_stats l
   set corners = h.c >= 0.9 * h.n, cards = h.k >= 0.9 * h.n, shots = h.s >= 0.9 * h.n, checked_at = now()
  from h where h.league = l.league and h.n >= 5;

update public.matches set markets = markets where status in ('open', 'live') and markets is not null;
