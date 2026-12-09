-- Ao vivo: % fixo sobre a odd da fonte em todos os mercados (-5 = 5% menor). O Gerenciar odds continua só no pré-jogo.
insert into public.settings (key, value, label)
values ('odds_live_pct', '-5', 'Ao vivo: % sobre a odd da fonte em todos os mercados (-5 = 5% abaixo)')
on conflict (key) do nothing;
