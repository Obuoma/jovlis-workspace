-- Rollback for 20261212010000_workplace_store.sql (DEV). Removes the workplace store and its RPCs.
drop function if exists public.lab_ws_scenario_check(text);
drop function if exists public.lab_ws_reset(text);
drop function if exists public.lab_ws_log(jsonb);
drop function if exists public.lab_ws_save(jsonb, jsonb);
drop function if exists public.lab_ws_bootstrap(jsonb, int);
drop function if exists lab_private.ws_row(lab.ws_records);
drop function if exists lab_private.app_allowed(uuid, text);
drop table if exists lab.ws_state;
drop table if exists lab.ws_activity;
drop table if exists lab.ws_records;
drop table if exists lab_registry.workplace_apps;
