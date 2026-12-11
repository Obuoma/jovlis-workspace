-- Rollback for 20261211150100_lab_functions.sql (dev only). Drops the lab RPCs and private helpers.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'public' and p.proname like 'lab\_%') or n.nspname = 'lab_private' loop
    execute format('drop function if exists %s cascade', f.sig);
  end loop;
end $$;
