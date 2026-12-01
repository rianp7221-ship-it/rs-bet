-- 107: Faltas (fo) e Laterais (th) no Criar Aposta: famílias 'f' e 'w' de _bb_stat, combinadas entre linhas
-- da mesma estatística por _bb_stat_q e independentes das demais. Ao vivo a chance vem de _model_live_odd.
create or replace function public._bb_stat(mk text) returns text language sql immutable as $$
  select case when mk ~ '^(c1x2|co[0-9]+|ch[0-9]+|ca[0-9]+)$' then 'c'
              when mk ~ '^(k[0-9]+|kh[0-9]+|ka[0-9]+)$' then 'k'
              when mk ~ '^(s1x2|s[0-9]+|sh[0-9]+|sa[0-9]+)$' then 's'
              when mk ~ '^(t1x2|t[0-9]+)$' then 't'
              when mk ~ '^fo[0-9]+$' then 'f'
              when mk ~ '^th[0-9]+$' then 'w' end
$$;

CREATE OR REPLACE FUNCTION public._bb_odd(m matches, p_pick text)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  legs text[] := string_to_array(p_pick, '|'); l text; mk text; pk text; o numeric; prod numeric := 1;
  ty text[] := '{}'; pks text[] := '{}'; ln numeric[] := '{}'; n int := 0; k int;
  sts text[] := '{}'; smk text[] := '{}'; spk text[] := '{}'; sps float8[] := '{}';
  f text; half boolean := false; pst float8 := 1; q float8;
  ph float8[]; pa float8[]; h1 float8[]; a1 float8[]; h2 float8[]; a2 float8[];
  i int; j int; x int; y int; h int; a int; p float8 := 0; pv float8 := 0; w float8; ok boolean; vd boolean; v numeric;
  margin numeric := coalesce((public._setting('bb_margin') #>> '{}')::numeric, 10) / 100;
begin
  if m.status <> 'open' or m.starts_at <= now() or m.bb_lh is null or m.bb_la is null then return null; end if;
  if cardinality(legs) not between 2 and 13 then return null; end if;
  if (select count(distinct split_part(z, ':', 1)) from unnest(legs) z) <> cardinality(legs) then return null; end if;
  foreach l in array legs loop
    mk := split_part(l, ':', 1); pk := split_part(l, ':', 2);
    o := public._sel_odd(m, mk, pk);
    if o is null or o <= 1 then return null; end if;
    prod := prod * o;
    if mk ~ '^(1x2|dc|dnb|btts|btts1|btts2|ht1x2|eg|cs|ou[0-9]+|hto[0-9]+|gh[0-9]+|ga[0-9]+)$' then
      n := n + 1; pks := pks || pk;
      ty := ty || case when mk ~ '^ou[0-9]' then 'ou' when mk ~ '^hto' then 'hto' when mk ~ '^g[ha][0-9]' then left(mk, 2) when mk = 'ht1x2' then 'ht'
                       when mk = 'btts1' then 'b1' when mk = 'btts2' then 'b2' else mk end;
      ln := ln || case when mk = 'eg' then substr(pk, 2)::numeric when mk ~ '[0-9]$' and mk ~ '^(ou|hto|gh|ga)' then regexp_replace(mk, '^[a-z]+', '')::numeric / 10 end;
      if mk ~ '^(ht1x2|btts1|btts2|hto[0-9]+)$' then half := true; end if;
    else
      f := public._bb_stat(mk);
      if f is null then return null; end if;
      q := public._bb_fair(m, mk, pk);
      if q is null or q <= 0 then return null; end if;
      sts := sts || f; smk := smk || mk; spk := spk || pk; sps := sps || q;
    end if;
  end loop;
  -- chutes e chutes no gol andam juntos demais: não combinam
  if 's' = any(sts) and 't' = any(sts) then return null; end if;
  foreach f in array array['c', 'k', 's', 't', 'f', 'w'] loop
    if f = any(sts) then
      q := public._bb_stat_q(f, array(select smk[z] from generate_subscripts(sts, 1) z where sts[z] = f order by z),
                                array(select spk[z] from generate_subscripts(sts, 1) z where sts[z] = f order by z),
                                array(select sps[z] from generate_subscripts(sts, 1) z where sts[z] = f order by z));
      if q is null or q <= 0 then return null; end if;
      pst := pst * q;
    end if;
  end loop;
  -- p = todas as pernas de gols ganham; pv = Empate Anula devolvido e nenhuma perdeu (aposta devolvida)
  if n = 0 then p := 1;
  elsif not half then
    ph := array[exp(-m.bb_lh::float8)]; pa := array[exp(-m.bb_la::float8)];
    for i in 1..10 loop ph := ph || ph[i]*m.bb_lh::float8/i; pa := pa || pa[i]*m.bb_la::float8/i; end loop;
    for i in 0..10 loop for j in 0..10 loop
      ok := true; vd := false;
      for k in 1..n loop
        if ty[k] = 'dnb' then
          if i = j then vd := true; elsif (i > j) <> (pks[k] = 'home') then ok := false; exit; end if;
          continue;
        end if;
        if not (case ty[k]
            when '1x2' then (case when i > j then 'home' when i < j then 'away' else 'draw' end) = pks[k]
            when 'dc' then case pks[k] when '1x' then i >= j when 'x2' then i <= j else i <> j end
            when 'btts' then (i > 0 and j > 0) = (pks[k] = 'yes')
            when 'eg' then i + j = ln[k]
            when 'cs' then i = substr(pks[k], 2, 1)::int and j = substr(pks[k], 3, 1)::int
            when 'gh' then (i > ln[k]) = (pks[k] = 'over')
            when 'ga' then (j > ln[k]) = (pks[k] = 'over')
            else (i + j > ln[k]) = (pks[k] = 'over') end) then ok := false; exit; end if;
      end loop;
      if ok then w := ph[i+1]*pa[j+1]; if vd then pv := pv + w; else p := p + w; end if; end if;
    end loop; end loop;
  else
    h1 := array[exp(-0.45*m.bb_lh::float8)]; a1 := array[exp(-0.45*m.bb_la::float8)];
    h2 := array[exp(-0.55*m.bb_lh::float8)]; a2 := array[exp(-0.55*m.bb_la::float8)];
    for i in 1..6 loop
      h1 := h1 || h1[i]*0.45*m.bb_lh::float8/i; a1 := a1 || a1[i]*0.45*m.bb_la::float8/i;
      h2 := h2 || h2[i]*0.55*m.bb_lh::float8/i; a2 := a2 || a2[i]*0.55*m.bb_la::float8/i;
    end loop;
    for i in 0..6 loop for j in 0..6 loop for x in 0..6 loop for y in 0..6 loop
      h := i + x; a := j + y; ok := true; vd := false;
      for k in 1..n loop
        if ty[k] = 'dnb' then
          if h = a then vd := true; elsif (h > a) <> (pks[k] = 'home') then ok := false; exit; end if;
          continue;
        end if;
        if not (case ty[k]
            when '1x2' then (case when h > a then 'home' when h < a then 'away' else 'draw' end) = pks[k]
            when 'dc' then case pks[k] when '1x' then h >= a when 'x2' then h <= a else h <> a end
            when 'btts' then (h > 0 and a > 0) = (pks[k] = 'yes')
            when 'eg' then h + a = ln[k]
            when 'cs' then h = substr(pks[k], 2, 1)::int and a = substr(pks[k], 3, 1)::int
            when 'ou' then (h + a > ln[k]) = (pks[k] = 'over')
            when 'gh' then (h > ln[k]) = (pks[k] = 'over')
            when 'ga' then (a > ln[k]) = (pks[k] = 'over')
            when 'ht' then (case when i > j then 'home' when i < j then 'away' else 'draw' end) = pks[k]
            when 'hto' then (i + j > ln[k]) = (pks[k] = 'over')
            when 'b1' then (i > 0 and j > 0) = (pks[k] = 'yes')
            else (x > 0 and y > 0) = (pks[k] = 'yes') end) then ok := false; exit; end if;
      end loop;
      if ok then w := h1[i+1]*a1[j+1]*h2[x+1]*a2[y+1]; if vd then pv := pv + w; else p := p + w; end if; end if;
    end loop; end loop; end loop; end loop;
  end if;
  -- odd justa com devolução: odd * P(ganha) + P(devolvida) = 1
  if pv * pst >= 0.999 then return null; end if;
  p := p * pst / (1 - pv * pst);
  if p < 0.002 then return null; end if;
  v := round(least(prod, (1 / p)::numeric * (1 - margin)), 2);
  return case when v >= 1.05 then v end;
end $function$;

CREATE OR REPLACE FUNCTION public._bb_live_odd(m matches, p_pick text)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  legs text[] := string_to_array(p_pick, '|'); l text; mk text; pk text; lnv numeric; cur int; q float8; pst float8 := 1;
  ty text[] := '{}'; pks text[] := '{}'; ln numeric[] := '{}'; n int := 0; k int;
  mn float8; r1 float8; r2 float8; h0 int; a0 int; f1h int; f1a int; first boolean; u1 int;
  h1 float8[]; a1 float8[]; h2 float8[]; a2 float8[];
  i int; j int; x int; y int; h int; a int; fh int; fa int; ok boolean; p float8 := 0;
begin
  if m.status <> 'live' or m.bb_lh is null or m.bb_la is null or m.score_home is null or m.score_away is null
     or coalesce(m.period, '') not in ('1H', 'HT', '2H') then return null; end if;
  mn := least(greatest(coalesce(m.minute, 0), 0), 90);
  h0 := m.score_home; a0 := m.score_away; first := m.period = '1H';
  if first then
    r1 := 0.45 * greatest(45 - mn, 0) / 45; r2 := 0.55;
  else
    if m.ht_home is null or m.ht_away is null then return null; end if;
    f1h := m.ht_home; f1a := m.ht_away; r1 := 0;
    r2 := case when m.period = 'HT' then 0.55 else 0.55 * greatest(90 - greatest(mn, 45), 0) / 45 end;
  end if;
  foreach l in array legs loop
    mk := split_part(l, ':', 1); pk := split_part(l, ':', 2);
    if mk ~ '^(1x2|dc|dnb|btts|btts1|btts2|ht1x2|eg|cs|ou[0-9]+|hto[0-9]+|gh[0-9]+|ga[0-9]+)$' then
      n := n + 1; pks := pks || pk;
      ty := ty || case when mk ~ '^ou[0-9]' then 'ou' when mk ~ '^hto' then 'hto' when mk ~ '^g[ha][0-9]' then left(mk, 2) when mk = 'ht1x2' then 'ht'
                       when mk = 'btts1' then 'b1' when mk = 'btts2' then 'b2' else mk end;
      ln := ln || case when mk = 'eg' then substr(pk, 2)::numeric when mk ~ '[0-9]$' and mk ~ '^(ou|hto|gh|ga)' then regexp_replace(mk, '^[a-z]+', '')::numeric / 10 end;
    else
      if public._bb_stat(mk) is null then return null; end if;
      if mk !~ '1x2$' then
        lnv := regexp_replace(mk, '^[a-z]+', '')::numeric / 10;
        cur := case when mk ~ '^co[0-9]' then m.corners_home + m.corners_away when mk ~ '^ch[0-9]' then m.corners_home when mk ~ '^ca[0-9]' then m.corners_away
                    when mk ~ '^k[0-9]' then m.cards_home + m.cards_away when mk ~ '^kh[0-9]' then m.cards_home when mk ~ '^ka[0-9]' then m.cards_away
                    when mk ~ '^s[0-9]' then m.shots_home + m.shots_away when mk ~ '^sh[0-9]' then m.shots_home when mk ~ '^sa[0-9]' then m.shots_away
                    when mk ~ '^t[0-9]' then m.sot_home + m.sot_away
                    when mk ~ '^fo[0-9]' then m.fouls_home + m.fouls_away when mk ~ '^th[0-9]' then m.throwins_home + m.throwins_away end;
        if cur is not null and cur > lnv then
          if pk = 'over' then continue; end if;
          return null;
        end if;
      end if;
      -- Faltas/Laterais não têm odd ao vivo: chance pelo modelo (o que já saiu + o que falta)
      q := case when mk ~ '^(fo|th)[0-9]' then 1 / public._model_live_odd(m, mk, pk) else public._bb_fair(m, mk, pk) end;
      if q is null or q <= 0 then return null; end if;
      pst := pst * least(q, 1);
    end if;
  end loop;
  -- 1º tempo restante só existe durante o 1º tempo
  u1 := case when r1 > 0 then 6 else 0 end;
  h1 := array[exp(-r1*m.bb_lh::float8)]; a1 := array[exp(-r1*m.bb_la::float8)];
  h2 := array[exp(-r2*m.bb_lh::float8)]; a2 := array[exp(-r2*m.bb_la::float8)];
  for i in 1..8 loop
    h1 := h1 || h1[i]*r1*m.bb_lh::float8/i; a1 := a1 || a1[i]*r1*m.bb_la::float8/i;
    h2 := h2 || h2[i]*r2*m.bb_lh::float8/i; a2 := a2 || a2[i]*r2*m.bb_la::float8/i;
  end loop;
  if n = 0 then p := 1;
  else
    for i in 0..u1 loop for j in 0..u1 loop for x in 0..8 loop for y in 0..8 loop
      if first then fh := h0 + i; fa := a0 + j; h := fh + x; a := fa + y;
      else fh := f1h; fa := f1a; h := h0 + x; a := a0 + y; end if;
      ok := true;
      for k in 1..n loop
        if not (case ty[k]
            when '1x2' then (case when h > a then 'home' when h < a then 'away' else 'draw' end) = pks[k]
            when 'dc' then case pks[k] when '1x' then h >= a when 'x2' then h <= a else h <> a end
            when 'dnb' then h <> a and (h > a) = (pks[k] = 'home')
            when 'btts' then (h > 0 and a > 0) = (pks[k] = 'yes')
            when 'eg' then h + a = ln[k]
            when 'cs' then h = substr(pks[k], 2, 1)::int and a = substr(pks[k], 3, 1)::int
            when 'ou' then (h + a > ln[k]) = (pks[k] = 'over')
            when 'gh' then (h > ln[k]) = (pks[k] = 'over')
            when 'ga' then (a > ln[k]) = (pks[k] = 'over')
            when 'ht' then (case when fh > fa then 'home' when fh < fa then 'away' else 'draw' end) = pks[k]
            when 'hto' then (fh + fa > ln[k]) = (pks[k] = 'over')
            when 'b1' then (fh > 0 and fa > 0) = (pks[k] = 'yes')
            else (h - fh > 0 and a - fa > 0) = (pks[k] = 'yes') end) then ok := false; exit; end if;
      end loop;
      if ok then p := p + h1[i+1]*a1[j+1]*h2[x+1]*a2[y+1]; end if;
    end loop; end loop; end loop; end loop;
  end if;
  p := p * pst;
  if p < 0.002 then return null; end if;
  return greatest(round((1 / p)::numeric, 3), 1.001);
end $function$;

CREATE OR REPLACE FUNCTION public._leg_outcome(m matches, mk text, pk text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare h int := m.score_home; a int := m.score_away;
begin
  if mk in ('1x2','dc','btts','ou15','ou25','ou35','dnb','eg','cs') or mk ~ '^g[ha][0-9]+$' or mk ~ '^hc[mp][0-9]+$' then return public._sel_outcome(mk, pk, h, a);
  elsif mk ~ '^ou[0-9]+$' then return public._ou_outcome(mk, pk, h + a);
  elsif mk ~ '^hto[0-9]+$' then return public._ou_outcome(mk, pk, m.ht_home + m.ht_away);
  elsif mk in ('ht1x2','btts1','btts2') then
    if m.ht_home is null or m.ht_away is null or (mk = 'btts2' and (h is null or a is null)) then return 'canceled'; end if;
    return case when public._goal_leg(mk, pk, coalesce(h, 0), coalesce(a, 0), m.ht_home, m.ht_away) then 'won' else 'lost' end;
  elsif mk = 'c1x2' or mk ~ '^co[0-9]+$' then return public._corner_outcome(mk, pk, m.corners_home, m.corners_away);
  elsif mk ~ '^(ch|ca|kh|ka|sh|sa)[0-9]+$' then
    return public._ou_outcome(mk, pk, case left(mk, 2) when 'ch' then m.corners_home when 'ca' then m.corners_away
      when 'kh' then m.cards_home when 'ka' then m.cards_away when 'sh' then m.shots_home else m.shots_away end);
  elsif mk ~ '^k[0-9]+$' then return public._card_outcome(mk, pk, m.cards_home, m.cards_away);
  elsif mk ~ '^s([0-9]+|1x2)$' then return public._stat_outcome(mk, pk, m.shots_home, m.shots_away);
  elsif mk ~ '^t([0-9]+|1x2)$' then return public._stat_outcome(mk, pk, m.sot_home, m.sot_away);
  elsif mk ~ '^fo[0-9]+$' then return public._ou_outcome(mk, pk, m.fouls_home + m.fouls_away);
  elsif mk ~ '^th[0-9]+$' then return public._ou_outcome(mk, pk, m.throwins_home + m.throwins_away);
  end if;
  return 'canceled';
end $function$;
