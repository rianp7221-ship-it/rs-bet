-- Faltas/Laterais: margem 20% e nenhuma linha com odd acima de stat_model_odd_max (2,20)
insert into public.settings (key, value) values ('stat_model_odd_max', '2.2'::jsonb)
on conflict (key) do update set value = excluded.value;
update public.settings set value = '20'::jsonb where key = 'stat_model_margin';

CREATE OR REPLACE FUNCTION public._model_markets(m matches)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare res jsonb := '{}'::jsonb; f record; c numeric; ln numeric; po double precision; oo numeric; ou numeric; k int;
  mg numeric := coalesce((public._setting('stat_model_margin') #>> '{}')::numeric, 12);
  phi numeric := coalesce((public._setting('stat_model_phi') #>> '{}')::numeric, 1.3);
  omax numeric := coalesce((public._setting('stat_model_odd_max') #>> '{}')::numeric, 2.2);
begin
  for f in select * from (values ('fo', m.fo_lh + m.fo_la, 2), ('th', m.th_lh + m.th_la, 3)) v(p, mu, step) loop
    if f.mu is null or f.mu < 5 then continue; end if;
    c := floor(f.mu) + 0.5;
    for k in -2..2 loop
      ln := c + k * f.step;
      po := public._nb_over(f.mu, ln, phi);
      if po is null or po <= 0.02 or po >= 0.98 then continue; end if;
      oo := floor((1 - mg / 100) / po * 100) / 100; ou := floor((1 - mg / 100) / (1 - po) * 100) / 100;
      if oo < 1.15 or ou < 1.15 or oo > omax or ou > omax then continue; end if;
      res := res || jsonb_build_object(f.p || (ln * 10)::int, jsonb_build_object('over', oo, 'under', ou));
    end loop;
  end loop;
  return res;
end $function$;

-- refaz as linhas dos jogos abertos e manda o modelo recalcular as médias (times com menos de 5 jogos ficam sem o mercado)
update public.matches set model_at = null, th_lh = th_lh where status = 'open' and starts_at > now() and sport = 'Futebol';
