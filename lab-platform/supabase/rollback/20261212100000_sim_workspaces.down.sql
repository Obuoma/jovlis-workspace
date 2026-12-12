-- Rollback for 20261212100000_sim_workspaces.sql (DEV). Restores the single-workspace store.
-- Records created in task/assessment/demo workspaces are removed with their workspaces.
drop function if exists public.lab_admin_ws_events(uuid, int);
drop function if exists public.lab_admin_ws_review(int);
drop function if exists public.lab_ws_assessments(uuid);
drop function if exists public.lab_ws_submit(uuid, text, text, int, boolean, boolean, jsonb);
drop function if exists public.lab_ws_history(uuid);
drop function if exists public.lab_ws_branch(uuid, text, text);
drop function if exists public.lab_ws_restore(uuid);
drop function if exists public.lab_ws_snapshots(uuid);
drop function if exists public.lab_ws_snapshot(uuid, text, text);
drop function if exists public.lab_ws_archive_workspace(uuid);
drop function if exists public.lab_ws_create_workspace(text, text, text, text, text, uuid);
drop function if exists public.lab_ws_workspaces();
drop function if exists public.lab_ws_reset(text, uuid);
drop function if exists public.lab_ws_log(jsonb, uuid);
drop function if exists public.lab_ws_save(jsonb, jsonb, uuid);
drop function if exists public.lab_ws_bootstrap(jsonb, int, uuid, boolean);
drop trigger if exists ws_records_history on lab.ws_records;
drop function if exists lab_private.ws_history_trg();
drop function if exists lab_private.ws_err(text, text);
drop function if exists lab_private.ws_info(lab.ws_workspaces);
drop function if exists lab_private.ws_check(uuid, uuid);
drop table if exists lab.ws_assessments;
drop table if exists lab.ws_record_history;
drop table if exists lab.ws_snapshots;
delete from lab.ws_records where workspace_id is not null;
drop index if exists lab.ws_records_seed_ws;
drop index if exists lab.ws_records_ws;
drop index if exists lab.ws_activity_ws;
alter table lab.ws_state drop column if exists active_workspace_id;
alter table lab.ws_activity drop column if exists workspace_id;
alter table lab.ws_records drop column if exists workspace_id;
drop table if exists lab.ws_workspaces;
create unique index if not exists ws_records_seed on lab.ws_records (owner_id, seed_key) where seed_key is not null;
-- then re-apply the function bodies of 20261212010000_workplace_store.sql (bootstrap, save, log, reset)

-- 20261212100100_seeded_marker_clock
alter table lab.ws_activity alter column at set default now();
