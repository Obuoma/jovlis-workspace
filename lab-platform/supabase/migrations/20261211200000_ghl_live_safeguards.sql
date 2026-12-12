-- JOVLIS: safeguards for the isolated GoHighLevel live test (dev). Additive only.
-- Adds: generated integration secrets in Supabase Vault (values never leave the database except to the
-- service role), a test-contact allowlist, separate badge and certificate test templates, correlation ids,
-- leased outbox claims, strict confirmation matching (contact, template, correlation window, single use),
-- unknown-outcome handling (no blind retry of an issuance), service-role RPCs for the edge functions,
-- and audit entries for every integration decision.
-- Rollback: rollback/20261211200000_ghl_live_safeguards.down.sql

-- ---------------------------------------------------------------- secrets (generated in the database)
-- vault.create_secret returns only an id; the random value is never printed by this migration.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'GHL_WEBHOOK_SECRET') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'GHL_WEBHOOK_SECRET',
      'Shared secret GHL sends in x-jovlis-webhook-secret on confirmation webhooks (dev).');
  end if;
  if not exists (select 1 from vault.secrets where name = 'WORKER_INVOKE_SECRET') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'WORKER_INVOKE_SECRET',
      'Bearer secret required to invoke the ghl-worker edge function (dev).');
  end if;
end $$;

create or replace function public.lab_integration_secret(p_name text)
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = p_name and p_name in ('GHL_WEBHOOK_SECRET','WORKER_INVOKE_SECRET');
$$;

-- ---------------------------------------------------------------- settings
insert into lab_private.settings (key, value) values
  ('ghl_test_mode', 'true'::jsonb),                 -- only allowlisted contacts and test-fixture templates
  ('ghl_contact_allowlist', '[]'::jsonb),           -- GHL contact ids, filled after Joy confirms the contact
  ('ghl_allow_contact_upsert', 'false'::jsonb),     -- upsert can match an existing contact by email: off
  ('ghl_confirm_window_minutes', '120'::jsonb),     -- confirmation must arrive within this window
  ('ghl_webhook_max_skew_seconds', '600'::jsonb)    -- if the webhook carries a timestamp, max clock skew
on conflict (key) do nothing;

-- ---------------------------------------------------------------- templates: separate badge and certificate tests
update lab_registry.credential_templates
   set ghl_template_ref = 'JOVLIS DEV TEST BADGE', ghl_trigger_tag = 'jovlis-dev-badge-test'
 where key = 'test.badge.crm_contact_classification';

insert into lab_registry.credential_templates (key, kind, title, programme_code, level, issuer, ghl_template_ref, ghl_trigger_tag, active, is_test_fixture, notes)
values ('test.certificate.crm_contact_classification', 'certificate', 'JOVLIS DEV TEST CERTIFICATE', 'CR', 1, 'ghl_workflow',
        'JOVLIS DEV TEST CERTIFICATE', 'jovlis-dev-certificate-test', false, true,
        'Dev test fixture only. Inactive until the live test is approved.')
on conflict (key) do nothing;

insert into lab_registry.credential_requirements (template_key, requirement, params)
select 'test.certificate.crm_contact_classification', requirement, params
from lab_registry.credential_requirements where template_key = 'test.badge.crm_contact_classification'
  and not exists (select 1 from lab_registry.credential_requirements where template_key = 'test.certificate.crm_contact_classification');

-- ---------------------------------------------------------------- correlation, leases, outcomes
alter table lab.credential_issuance_events
  add column correlation_id uuid not null default gen_random_uuid(),
  add column accepted_at timestamptz,
  add column confirmed_at timestamptz,
  add column confirm_webhook_id bigint,
  add column outcome_unknown boolean not null default false;
create unique index on lab.credential_issuance_events (correlation_id);

alter table lab.integration_event_outbox
  add column correlation_id uuid,
  add column locked_until timestamptz,
  add column last_http_status int;

alter table lab.integration_webhook_events
  add column correlation_id uuid,
  add column rejection_reason text;

-- ---------------------------------------------------------------- helpers
create or replace function lab_private.setting_json(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from lab_private.settings where key = p_key;
$$;

create or replace function lab_private.contact_allowed(p_contact text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_contact is not null and (
    coalesce((lab_private.setting_json('ghl_test_mode'))::text, 'true') <> 'true'
    or coalesce(lab_private.setting_json('ghl_contact_allowlist'), '[]'::jsonb) ? p_contact);
$$;

-- ---------------------------------------------------------------- service-role RPCs used by the edge functions
create or replace function public.lab_integration_adapter_mode()
returns text language sql stable security definer set search_path = '' as $$
  select value #>> '{}' from lab_private.settings where key = 'ghl_adapter';
$$;

-- Claims due rows with a 2-minute lease so two workers can never send the same row at once.
-- Rows are refused (and dead-lettered) when they break the test-mode rules, before any HTTP call.
create or replace function public.lab_integration_claim_outbox(p_limit int default 20)
returns table (id bigint, topic text, user_id uuid, payload jsonb, ghl_contact_id text, correlation_id uuid)
language plpgsql security definer set search_path = '' as $$
declare o record; v_contact text; v_tpl lab_registry.credential_templates; v_reason text; v_corr uuid;
begin
  for o in select * from lab.integration_event_outbox x
           where x.status in ('pending','failed') and x.next_attempt_at <= now()
             and (x.locked_until is null or x.locked_until < now())
           order by x.id limit least(greatest(p_limit, 1), 50) for update skip locked loop
    v_reason := null; v_corr := null;
    select m.ghl_contact_id into v_contact from lab.ghl_contact_mappings m where m.user_id = o.user_id;
    if o.topic = 'ghl.contact.upsert' and coalesce((lab_private.setting_json('ghl_allow_contact_upsert'))::text, 'false') <> 'true' then
      v_reason := 'contact_upsert_disabled';
    elsif o.topic <> 'ghl.contact.upsert' and not lab_private.contact_allowed(v_contact) then
      v_reason := 'contact_not_allowlisted';
    elsif o.topic = 'ghl.credential.issue' then
      select * into v_tpl from lab_registry.credential_templates t where t.key = o.payload->>'template_key';
      if v_tpl.key is null or not v_tpl.active then v_reason := 'template_inactive';
      elsif coalesce((lab_private.setting_json('ghl_test_mode'))::text, 'true') = 'true' and not v_tpl.is_test_fixture then v_reason := 'template_not_test_fixture';
      elsif v_tpl.ghl_trigger_tag is distinct from o.payload->>'ghl_trigger_tag' then v_reason := 'trigger_tag_mismatch';
      elsif exists (select 1 from lab.student_credentials c where c.id = (o.payload->>'credential_id')::uuid and c.status <> 'pending_issuance') then
        v_reason := 'credential_not_pending';
      elsif exists (select 1 from lab.credential_issuance_events e where e.credential_id = (o.payload->>'credential_id')::uuid
                     and e.action = 'issue' and (e.accepted_at is not null or e.outcome_unknown)) then
        v_reason := 'already_triggered';   -- never add the trigger tag twice: a second run could issue twice
      end if;
      select e.correlation_id into v_corr from lab.credential_issuance_events e
       where e.credential_id = (o.payload->>'credential_id')::uuid and e.action = 'issue';
    elsif o.topic = 'ghl.credential.revoke' then
      v_reason := 'revoke_is_manual';     -- GHL documents no revoke action or API; an admin revokes in the dashboard
    end if;

    if v_reason is not null then
      update lab.integration_event_outbox x set status = case when v_reason = 'revoke_is_manual' then 'cancelled' else 'dead' end,
             last_error = v_reason, locked_until = null where x.id = o.id;
      perform lab_private.audit(null, 'ghl_outbox_refused', o.id::text, false, jsonb_build_object('topic', o.topic, 'reason', v_reason));
      continue;
    end if;

    update lab.integration_event_outbox x set locked_until = now() + interval '2 minutes', correlation_id = coalesce(x.correlation_id, v_corr)
     where x.id = o.id;
    id := o.id; topic := o.topic; user_id := o.user_id; payload := o.payload; ghl_contact_id := v_contact; correlation_id := v_corr;
    return next;
  end loop;
end $$;

-- p_outcome: 'ok' (2xx), 'retryable' (429/5xx before the request was accepted), 'fatal' (4xx), 'unknown'
-- (timeout or network error after sending: GHL may have run the workflow, so no automatic retry).
create or replace function public.lab_integration_complete_outbox(p_id bigint, p_outcome text, p_status int, p_response text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o lab.integration_event_outbox; v_max int := lab_private.setting_int('outbox_max_attempts', 5); v_cred uuid;
begin
  if p_outcome not in ('ok','retryable','fatal','unknown') then return lab_private.fail('bad_outcome', 'Unknown outcome.'); end if;
  select * into o from lab.integration_event_outbox where id = p_id for update;
  if o.id is null then return lab_private.fail('not_found', 'No such outbox row.'); end if;
  v_cred := (o.payload->>'credential_id')::uuid;

  if p_outcome = 'ok' then
    update lab.integration_event_outbox set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null,
           last_http_status = p_status, locked_until = null where id = p_id;
    if o.topic = 'ghl.credential.issue' then
      -- Accepted is NOT issued. The credential stays pending_issuance until a matching confirmation arrives.
      update lab.student_credentials set sync_status = 'accepted', updated_at = now() where id = v_cred;
      update lab.credential_issuance_events set status = 'accepted', accepted_at = now(), updated_at = now()
       where credential_id = v_cred and action = 'issue';
    end if;
  elsif p_outcome = 'unknown' then
    update lab.integration_event_outbox set status = 'dead', attempts = attempts + 1, last_error = 'outcome_unknown',
           last_http_status = p_status, locked_until = null where id = p_id;
    if o.topic = 'ghl.credential.issue' then
      update lab.credential_issuance_events set outcome_unknown = true, updated_at = now() where credential_id = v_cred and action = 'issue';
      update lab.student_credentials set verification_status = 'reconciliation_pending', updated_at = now() where id = v_cred;
    end if;
  else
    update lab.integration_event_outbox set attempts = attempts + 1, last_error = left(coalesce(p_response, p_outcome), 500),
           last_http_status = p_status, locked_until = null,
           status = case when p_outcome = 'fatal' or attempts + 1 >= v_max then 'dead' else 'failed' end,
           next_attempt_at = now() + make_interval(secs => least(3600, 30 * power(2, attempts))::int)
     where id = p_id;
    if o.topic = 'ghl.credential.issue' and (p_outcome = 'fatal' or o.attempts + 1 >= v_max) then
      update lab.student_credentials set status = 'failed', sync_status = 'failed', updated_at = now() where id = v_cred;
      insert into lab.credential_sync_logs (credential_id, event, detail) values (v_cred, 'issuance_failed', jsonb_build_object('http', p_status));
    end if;
  end if;
  perform lab_private.audit(null, 'ghl_outbox_' || p_outcome, p_id::text, true, jsonb_build_object('topic', o.topic, 'http', p_status));
  return jsonb_build_object('ok', true);
end $$;

-- Confirmation webhook. GHL Custom Webhook actions can send a static secret header but cannot sign the
-- body, so replay protection is by state: a confirmation is accepted only once, only for an issuance that
-- was triggered for this exact allowlisted contact and template, and only inside the confirmation window.
-- p_kind: 'badge' or 'certificate' (from the endpoint the workflow calls, so each workflow is separate).
create or replace function public.lab_integration_apply_webhook(p_kind text, p_secret_ok boolean, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_contact text := p_payload->>'contact_id'; v_ref text := p_payload->>'template_name';
  v_user uuid; v_tpl lab_registry.credential_templates; v_cred lab.student_credentials; v_ev lab.credential_issuance_events;
  v_hook bigint; v_reason text; v_ts timestamptz; v_window int := lab_private.setting_int('ghl_confirm_window_minutes', 120);
  v_skew int := lab_private.setting_int('ghl_webhook_max_skew_seconds', 600); v_event_id text;
begin
  -- event id for de-duplication: GHL sends none, so derive one from what identifies the confirmation
  v_event_id := p_kind || ':' || coalesce(v_contact, '?') || ':' || coalesce(v_ref, '?') || ':' || coalesce(p_payload->>'issued_at', p_payload->>'sent_at', '');
  insert into lab.integration_webhook_events (source, external_event_id, event_type, signature_valid, payload)
  values ('ghl', v_event_id || ':' || extract(epoch from clock_timestamp())::text, 'credential.' || coalesce(p_kind, '?') || '.issued', p_secret_ok,
          jsonb_build_object('contact_id', v_contact, 'template_name', v_ref, 'issued_at', p_payload->>'issued_at', 'sent_at', p_payload->>'sent_at'))
  returning id into v_hook;

  if not p_secret_ok then v_reason := 'bad_secret';
  elsif p_kind not in ('badge','certificate') then v_reason := 'unknown_kind';
  elsif not lab_private.contact_allowed(v_contact) then v_reason := 'contact_not_allowlisted';
  end if;

  if v_reason is null and coalesce(p_payload->>'sent_at', '') <> '' then
    begin
      v_ts := (p_payload->>'sent_at')::timestamptz;
      if abs(extract(epoch from (now() - v_ts))) > v_skew then v_reason := 'timestamp_out_of_range'; end if;
    exception when others then v_reason := 'timestamp_invalid';
    end;
  end if;

  if v_reason is null then
    select m.user_id into v_user from lab.ghl_contact_mappings m where m.ghl_contact_id = v_contact;
    select * into v_tpl from lab_registry.credential_templates t
     where t.ghl_template_ref = v_ref and t.active
       and ((p_kind = 'certificate' and t.kind = 'certificate') or (p_kind = 'badge' and t.kind <> 'certificate'));
    if v_user is null then v_reason := 'unknown_contact';
    elsif v_tpl.key is null then v_reason := 'template_mismatch';
    end if;
  end if;

  if v_reason is null then
    select * into v_cred from lab.student_credentials where user_id = v_user and template_key = v_tpl.key for update;
    select * into v_ev from lab.credential_issuance_events where credential_id = v_cred.id and action = 'issue' for update;
    if v_cred.id is null or v_ev.id is null then v_reason := 'no_issuance_requested';
    elsif v_cred.status = 'issued' or v_ev.confirmed_at is not null then v_reason := 'already_confirmed';   -- replay
    elsif v_cred.status <> 'pending_issuance' then v_reason := 'not_pending';
    elsif v_ev.accepted_at is null and not v_ev.outcome_unknown then v_reason := 'not_triggered_by_jovlis';
    elsif coalesce(v_ev.accepted_at, v_ev.updated_at) < now() - make_interval(mins => v_window) then v_reason := 'outside_confirmation_window';
    end if;
  end if;

  if v_reason is not null then
    update lab.integration_webhook_events set processed_at = now(), result = 'rejected', rejection_reason = v_reason,
           correlation_id = v_ev.correlation_id where id = v_hook;
    perform lab_private.audit(null, 'ghl_webhook_rejected', v_hook::text, false, jsonb_build_object('reason', v_reason, 'kind', p_kind));
    return jsonb_build_object('ok', false, 'result', 'rejected', 'reason', v_reason);
  end if;

  update lab.student_credentials set status = 'issued', issued_at = now(), external_ref = nullif(p_payload->>'external_ref', ''),
         credential_url = nullif(p_payload->>'credential_url', ''), verification_status = 'confirmed_by_webhook',
         sync_status = 'confirmed', updated_at = now()
   where id = v_cred.id;
  update lab.credential_issuance_events set status = 'confirmed', confirmed_at = now(), confirm_webhook_id = v_hook, updated_at = now()
   where id = v_ev.id;
  update lab.integration_webhook_events set processed_at = now(), result = 'issued', correlation_id = v_ev.correlation_id where id = v_hook;
  insert into lab.credential_sync_logs (credential_id, event, detail)
  values (v_cred.id, 'issued_confirmed', jsonb_build_object('webhook', v_hook, 'correlation_id', v_ev.correlation_id));
  perform lab_private.audit(null, 'ghl_credential_confirmed', v_cred.id::text, true, jsonb_build_object('correlation_id', v_ev.correlation_id, 'kind', p_kind));
  perform lab_private.emit(lab_private.personal_workspace(v_user), 'credential.issued', v_user, 'credential.issued:' || v_cred.id,
                           jsonb_build_object('template', v_cred.template_key));
  return jsonb_build_object('ok', true, 'result', 'issued', 'correlation_id', v_ev.correlation_id);
end $$;

create or replace function public.lab_integration_health()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'adapter', (select value #>> '{}' from lab_private.settings where key = 'ghl_adapter'),
    'test_mode', lab_private.setting_json('ghl_test_mode'),
    'allowlisted_contacts', jsonb_array_length(coalesce(lab_private.setting_json('ghl_contact_allowlist'), '[]')),
    'vault_secrets_present', (select jsonb_object_agg(n, exists (select 1 from vault.secrets s where s.name = n))
                              from unnest(array['GHL_WEBHOOK_SECRET','WORKER_INVOKE_SECRET']) n));
$$;

-- ---------------------------------------------------------------- admin: allowlist one confirmed test contact
create or replace function public.lab_admin_link_test_contact(p_user uuid, p_ghl_contact_id text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['admin','integration_admin']) then
    return lab_private.fail('forbidden', 'Only administrators can link a test contact.');
  end if;
  if coalesce(length(trim(p_note)), 0) < 5 or coalesce(p_ghl_contact_id, '') !~ '^[A-Za-z0-9]{10,40}$' then
    return lab_private.fail('invalid', 'Give a valid GHL contact id and a note recording who confirmed it.');
  end if;
  perform lab_private.ensure_student_identity(p_user);
  update lab.ghl_contact_mappings set ghl_contact_id = p_ghl_contact_id, match_method = 'admin_linked', sync_status = 'synced',
         verified_at = now() where user_id = p_user;
  update lab_private.settings set value = (select to_jsonb(array(select distinct e from jsonb_array_elements_text(value || to_jsonb(p_ghl_contact_id)) e)))
   where key = 'ghl_contact_allowlist';
  perform lab_private.audit(v_uid, 'ghl_test_contact_linked', p_user::text, true, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- privileges
do $$
declare f text;
begin
  foreach f in array array[
    'public.lab_integration_secret(text)', 'public.lab_integration_adapter_mode()', 'public.lab_integration_claim_outbox(integer)',
    'public.lab_integration_complete_outbox(bigint,text,integer,text)', 'public.lab_integration_apply_webhook(text,boolean,jsonb)',
    'public.lab_integration_health()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  execute 'revoke all on function public.lab_admin_link_test_contact(uuid,text,text) from public, anon';
  execute 'grant execute on function public.lab_admin_link_test_contact(uuid,text,text) to authenticated';
  foreach f in array array['lab_private.setting_json(text)', 'lab_private.contact_allowed(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
