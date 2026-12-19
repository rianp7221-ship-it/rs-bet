-- Aviso de saque no WhatsApp: segunda mensagem só com o "Pix Copia e Cola" (BR Code estático
-- com chave + valor), para colar no banco sem digitar chave nem valor.

create or replace function public._pix_crc16(p text)
returns text language plpgsql immutable as $$
declare crc int := 65535; b int; i int; j int; bytes bytea := convert_to(p, 'UTF8');
begin
  for i in 0 .. length(bytes) - 1 loop
    b := get_byte(bytes, i);
    crc := crc # (b << 8);
    for j in 1 .. 8 loop
      if (crc & 32768) <> 0 then crc := ((crc << 1) # 4129) & 65535;
      else crc := (crc << 1) & 65535; end if;
    end loop;
  end loop;
  return lpad(upper(to_hex(crc)), 4, '0');
end $$;

create or replace function public._pix_brcode(p_key text, p_type text, p_amount numeric, p_name text)
returns text language plpgsql immutable as $$
declare
  k text := trim(coalesce(p_key, ''));
  n text;
  acc text; s text;
  f constant text := '%s%s%s';
begin
  if p_type in ('email', 'aleatoria') then k := lower(k); end if;
  if k = '' then return null; end if;
  n := upper(translate(coalesce(p_name, ''),
         'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
         'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'));
  n := left(trim(regexp_replace(n, '[^A-Z0-9 ]', '', 'g')), 25);
  if n = '' then n := 'RECEBEDOR'; end if;
  acc := '0014br.gov.bcb.pix' || format(f, '01', lpad(octet_length(k)::text, 2, '0'), k);
  s := '000201' || '010211'
    || format(f, '26', lpad(octet_length(acc)::text, 2, '0'), acc)
    || '52040000' || '5303986'
    || format(f, '54', lpad(length(to_char(p_amount, 'FM999999990.00'))::text, 2, '0'), to_char(p_amount, 'FM999999990.00'))
    || '5802BR'
    || format(f, '59', lpad(length(n)::text, 2, '0'), n)
    || '6006BRASIL'
    || '62110507RSSAQUE'
    || '6304';
  return s || public._pix_crc16(s);
end $$;

create or replace function public._withdraw_whatsapp(p_tx bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_to text := regexp_replace(coalesce(public._setting('withdraw_alert_whatsapp') #>> '{}', ''), '\D', '', 'g');
  t public.transactions; p public.profiles; v_flags text[]; v_code text;
begin
  if v_to = '' then return; end if;
  select * into t from public.transactions where id = p_tx and type = 'withdraw';
  if not found then return; end if;
  select * into p from public.profiles where id = t.user_id;
  v_flags := coalesce(public._withdraw_flags(p_tx), '{}');
  insert into public.whatsapp_outbox (to_number, body, ref)
  values (v_to,
    format(E'💸 *Pedido de saque #%s*\nNome: %s\nValor: %s\nChave Pix (%s): %s%s',
      t.id, coalesce(nullif(p.full_name, ''), p.username, '-'), public._brl(abs(t.amount)),
      coalesce(t.pix_key_type, '-'), coalesce(t.pix_key, '-'),
      case when cardinality(v_flags) > 0 then E'\n⚠️ ' || array_to_string(v_flags, E'\n⚠️ ') else '' end),
    'wd:' || t.id)
  on conflict (ref) do nothing;
  v_code := public._pix_brcode(t.pix_key, t.pix_key_type, abs(t.amount), coalesce(nullif(p.full_name, ''), p.username));
  if v_code is not null then
    insert into public.whatsapp_outbox (to_number, body, ref)
    values (v_to, v_code, 'wdpix:' || t.id)
    on conflict (ref) do nothing;
  end if;
end $$;
