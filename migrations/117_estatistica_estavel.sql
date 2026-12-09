-- escanteios/cartões/chutes finais: a 365Scores ainda corrige os números depois do apito.
-- O sync-odds guarda a última leitura aqui e só liquida quando ela se repete após alguns minutos.
alter table public.matches add column if not exists stats_check jsonb;
