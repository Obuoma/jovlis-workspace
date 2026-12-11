-- JOVLIS GHL live-test safeguards: database test suite (DEV ONLY).
-- Exercises the service-role RPCs the edge functions call, with synthetic users and a fake contact id.
-- Nothing is sent to GoHighLevel. Runs in a sub-transaction that is rolled back at the end.
create temp table ghl_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  s uuid := gen_random_uuid();    -- synthetic staff test student
  o uuid := gen_random_uuid();    -- synthetic other student (not allowlisted)
  c_test text := 'TESTCONTACT000000001';
  c_other text := 'OTHERCONTACT00000002';
  cb uuid; cc uuid; co uuid; v_corr uuid; r jsonb; v int; v_ob bigint; v_txt text; v_status text;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'gtest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[s, o]) u;
    insert into lab.ghl_contact_mappings (user_id, jovlis_student_id, ghl_contact_id, match_method, sync_status)
    values (s, 'GTEST-' || left(s::text, 8), c_test, 'admin_linked', 'synced'),
           (o, 'GTEST-' || left(o::text, 8), c_other, 'admin_linked', 'synced');
    update lab_registry.credential_templates set active = true
     where key in ('test.badge.crm_contact_classification', 'test.certificate.crm_contact_classification');
    update lab_private.settings set value = '"live"' where key = 'ghl_adapter';  -- claim/complete only; no HTTP is made in SQL
    update lab_private.settings set value = '[]' where key = 'ghl_contact_allowlist';

    -- pending credentials (what evaluate_credentials produces once a student is eligible)
    insert into lab.student_credentials (user_id, template_key, credential_type, status, sync_status)
    values (s, 'test.badge.crm_contact_classification', 'practical_badge', 'pending_issuance', 'queued') returning id into cb;
    insert into lab.student_credentials (user_id, template_key, credential_type, status, sync_status)
    values (s, 'test.certificate.crm_contact_classification', 'certificate', 'pending_issuance', 'queued') returning id into cc;
    insert into lab.student_credentials (user_id, template_key, credential_type, status, sync_status)
    values (o, 'test.badge.crm_contact_classification', 'practical_badge', 'pending_issuance', 'queued') returning id into co;
    insert into lab.credential_issuance_events (credential_id, action, idempotency_key)
    select x, 'issue', 'gtest-issue:' || x from unnest(array[cb, cc, co]) x;

    -- ------------------------------------------------ privileges
    results := results || jsonb_build_object('name','students and anon cannot call worker, webhook or secret RPCs','pass',
      not has_function_privilege('authenticated','public.lab_integration_claim_outbox(integer)','execute')
      and not has_function_privilege('authenticated','public.lab_integration_complete_outbox(bigint,text,integer,text)','execute')
      and not has_function_privilege('authenticated','public.lab_integration_apply_webhook(text,boolean,jsonb)','execute')
      and not has_function_privilege('authenticated','public.lab_integration_secret(text)','execute')
      and not has_function_privilege('anon','public.lab_integration_secret(text)','execute')
      and has_function_privilege('service_role','public.lab_integration_claim_outbox(integer)','execute'));
    results := results || jsonb_build_object('name','generated secrets exist in Vault and are 64 hex characters','pass',
      (select bool_and(length(public.lab_integration_secret(n)) = 64 and public.lab_integration_secret(n) ~ '^[0-9a-f]+$')
         from unnest(array['GHL_WEBHOOK_SECRET','WORKER_INVOKE_SECRET']) n)
      and public.lab_integration_secret('GHL_WEBHOOK_SECRET') <> public.lab_integration_secret('WORKER_INVOKE_SECRET'));
    results := results || jsonb_build_object('name','secret RPC returns nothing for any other name','pass',
      public.lab_integration_secret('GHL_PRIVATE_INTEGRATION_TOKEN') is null);

    -- ------------------------------------------------ contact allowlist
    perform lab_private.enqueue('ghl.credential.issue', s, cb::text,
      jsonb_build_object('credential_id', cb, 'template_key', 'test.badge.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-badge-test'), 'gtest-b1');
    select count(*) into v from public.lab_integration_claim_outbox(10);
    select last_error into v_txt from lab.integration_event_outbox where idempotency_key = 'gtest-b1';
    results := results || jsonb_build_object('name','contact not on the allowlist: row refused before any HTTP call','pass', v = 0 and v_txt = 'contact_not_allowlisted', 'detail', v_txt);

    update lab_private.settings set value = to_jsonb(array[c_test]) where key = 'ghl_contact_allowlist';

    -- ------------------------------------------------ upsert disabled, revoke manual
    perform lab_private.enqueue('ghl.contact.upsert', s, s::text, jsonb_build_object('email', 'x@jovlis-dev.example'), 'gtest-up');
    perform lab_private.enqueue('ghl.credential.revoke', s, cb::text, jsonb_build_object('credential_id', cb, 'ghl_trigger_tag', 'jovlis-dev-badge-test'), 'gtest-rv');
    perform lab_private.enqueue('ghl.credential.issue', o, co::text,
      jsonb_build_object('credential_id', co, 'template_key', 'test.badge.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-badge-test'), 'gtest-o1');
    perform lab_private.enqueue('ghl.credential.issue', s, cb::text,
      jsonb_build_object('credential_id', cb, 'template_key', 'test.badge.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-other-tag'), 'gtest-tag');
    select count(*) into v from public.lab_integration_claim_outbox(10);
    results := results || jsonb_build_object('name','contact upsert refused while disabled (cannot touch an existing student record)','pass',
      (select last_error from lab.integration_event_outbox where idempotency_key = 'gtest-up') = 'contact_upsert_disabled');
    results := results || jsonb_build_object('name','revoke is never sent as a tag removal (manual in GHL)','pass',
      (select status || ':' || last_error from lab.integration_event_outbox where idempotency_key = 'gtest-rv') = 'cancelled:revoke_is_manual');
    results := results || jsonb_build_object('name','second student (not allowlisted) refused','pass',
      (select last_error from lab.integration_event_outbox where idempotency_key = 'gtest-o1') = 'contact_not_allowlisted');
    results := results || jsonb_build_object('name','trigger tag must match the template','pass',
      (select last_error from lab.integration_event_outbox where idempotency_key = 'gtest-tag') = 'trigger_tag_mismatch');
    results := results || jsonb_build_object('name','no refused row was handed to the worker','pass', v = 0, 'detail', v);

    -- ------------------------------------------------ badge happy path with lease and correlation
    perform lab_private.enqueue('ghl.credential.issue', s, cb::text,
      jsonb_build_object('credential_id', cb, 'template_key', 'test.badge.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-badge-test'), 'gtest-b2');
    select id, correlation_id into v_ob, v_corr from public.lab_integration_claim_outbox(10) limit 1;
    results := results || jsonb_build_object('name','allowlisted badge row claimed with its correlation id','pass',
      v_ob is not null and v_corr = (select correlation_id from lab.credential_issuance_events where credential_id = cb));
    select count(*) into v from public.lab_integration_claim_outbox(10);
    results := results || jsonb_build_object('name','leased row is not handed out twice (parallel workers)','pass', v = 0, 'detail', v);

    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE'));
    results := results || jsonb_build_object('name','confirmation before JOVLIS triggered issuance is rejected','pass', r->>'reason' = 'not_triggered_by_jovlis', 'detail', r);

    perform public.lab_integration_complete_outbox(v_ob, 'ok', 200, 'accepted');
    select status into v_status from lab.student_credentials where id = cb;
    results := results || jsonb_build_object('name','accepted tag call does not mark the credential issued','pass',
      v_status = 'pending_issuance' and (select sync_status from lab.student_credentials where id = cb) = 'accepted', 'detail', v_status);

    r := public.lab_integration_apply_webhook('badge', false, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE'));
    results := results || jsonb_build_object('name','webhook with wrong secret rejected','pass', r->>'reason' = 'bad_secret', 'detail', r);
    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_test, 'template_name', 'Some Other Badge'));
    results := results || jsonb_build_object('name','webhook with unknown template rejected','pass', r->>'reason' = 'template_mismatch', 'detail', r);
    r := public.lab_integration_apply_webhook('certificate', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE'));
    results := results || jsonb_build_object('name','badge template on the certificate endpoint rejected','pass', r->>'reason' = 'template_mismatch', 'detail', r);
    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_other, 'template_name', 'JOVLIS DEV TEST BADGE'));
    results := results || jsonb_build_object('name','webhook for a non-allowlisted contact rejected','pass', r->>'reason' = 'contact_not_allowlisted', 'detail', r);
    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE', 'sent_at', (now() - interval '1 hour')::text));
    results := results || jsonb_build_object('name','stale timestamp rejected','pass', r->>'reason' = 'timestamp_out_of_range', 'detail', r);
    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE', 'sent_at', 'not-a-time'));
    results := results || jsonb_build_object('name','malformed timestamp rejected','pass', r->>'reason' = 'timestamp_invalid', 'detail', r);
    results := results || jsonb_build_object('name','still not issued after all rejected webhooks','pass',
      (select status from lab.student_credentials where id = cb) = 'pending_issuance');

    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE', 'sent_at', now()::text));
    results := results || jsonb_build_object('name','matching confirmation marks the badge issued (confirmed_by_webhook)','pass',
      r->>'result' = 'issued' and (r->>'correlation_id')::uuid = v_corr
      and (select status || ':' || verification_status from lab.student_credentials where id = cb) = 'issued:confirmed_by_webhook', 'detail', r);
    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST BADGE'));
    results := results || jsonb_build_object('name','replayed confirmation ignored','pass', r->>'reason' = 'already_confirmed', 'detail', r);

    perform lab_private.enqueue('ghl.credential.issue', s, cb::text,
      jsonb_build_object('credential_id', cb, 'template_key', 'test.badge.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-badge-test'), 'gtest-b3');
    select count(*) into v from public.lab_integration_claim_outbox(10);
    results := results || jsonb_build_object('name','re-queued issuance for an issued badge never reaches GHL (no duplicate)','pass',
      v = 0 and (select last_error from lab.integration_event_outbox where idempotency_key = 'gtest-b3') = 'credential_not_pending');

    -- ------------------------------------------------ certificate: unknown outcome and retries
    perform lab_private.enqueue('ghl.credential.issue', s, cc::text,
      jsonb_build_object('credential_id', cc, 'template_key', 'test.certificate.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-certificate-test'), 'gtest-c1');
    select id into v_ob from public.lab_integration_claim_outbox(10) limit 1;
    perform public.lab_integration_complete_outbox(v_ob, 'retryable', 429, 'http 429');
    results := results || jsonb_build_object('name','429 is retried later with backoff','pass',
      (select status = 'failed' and next_attempt_at > now() from lab.integration_event_outbox where id = v_ob));
    update lab.integration_event_outbox set next_attempt_at = now() - interval '1 second' where id = v_ob;
    select id into v_ob from public.lab_integration_claim_outbox(10) limit 1;
    perform public.lab_integration_complete_outbox(v_ob, 'unknown', 0, 'timeout_or_network_error');
    results := results || jsonb_build_object('name','timeout after sending: not retried, sent to admin reconciliation','pass',
      (select status from lab.integration_event_outbox where id = v_ob) = 'dead'
      and (select status || ':' || verification_status from lab.student_credentials where id = cc) = 'pending_issuance:reconciliation_pending');
    perform lab_private.enqueue('ghl.credential.issue', s, cc::text,
      jsonb_build_object('credential_id', cc, 'template_key', 'test.certificate.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-certificate-test'), 'gtest-c2');
    select count(*) into v from public.lab_integration_claim_outbox(10);
    results := results || jsonb_build_object('name','unknown-outcome certificate is never triggered a second time','pass',
      v = 0 and (select last_error from lab.integration_event_outbox where idempotency_key = 'gtest-c2') = 'already_triggered');
    r := public.lab_integration_apply_webhook('certificate', true, jsonb_build_object('contact_id', c_test, 'template_name', 'JOVLIS DEV TEST CERTIFICATE'));
    results := results || jsonb_build_object('name','late certificate confirmation still recorded once (resolves the unknown)','pass',
      r->>'result' = 'issued' and (select count(*) from lab.student_credentials where user_id = s and status = 'issued') = 2, 'detail', r);

    -- ------------------------------------------------ confirmation window
    update lab.student_credentials set status = 'pending_issuance', verification_status = 'unverified' where id = co;
    update lab.credential_issuance_events set accepted_at = now() - interval '5 hours', status = 'accepted' where credential_id = co;
    update lab_private.settings set value = to_jsonb(array[c_test, c_other]) where key = 'ghl_contact_allowlist';
    r := public.lab_integration_apply_webhook('badge', true, jsonb_build_object('contact_id', c_other, 'template_name', 'JOVLIS DEV TEST BADGE'));
    results := results || jsonb_build_object('name','confirmation outside the window rejected','pass', r->>'reason' = 'outside_confirmation_window', 'detail', r);

    -- ------------------------------------------------ fatal errors and retry ceiling
    update lab.student_credentials set status = 'pending_issuance' where id = co;
    update lab.credential_issuance_events set accepted_at = null, outcome_unknown = false, status = 'queued' where credential_id = co;
    perform lab_private.enqueue('ghl.credential.issue', o, co::text,
      jsonb_build_object('credential_id', co, 'template_key', 'test.badge.crm_contact_classification', 'ghl_trigger_tag', 'jovlis-dev-badge-test'), 'gtest-o2');
    select id into v_ob from public.lab_integration_claim_outbox(10) limit 1;
    perform public.lab_integration_complete_outbox(v_ob, 'fatal', 422, 'http 422');
    results := results || jsonb_build_object('name','4xx is not retried and the credential is marked failed','pass',
      (select status from lab.integration_event_outbox where id = v_ob) = 'dead' and (select status from lab.student_credentials where id = co) = 'failed');

    -- ------------------------------------------------ audit
    select count(*) into v from lab.audit_logs where action = 'ghl_webhook_rejected' and at > now() - interval '1 minute';
    results := results || jsonb_build_object('name','every rejected webhook is in the audit log','pass', v >= 9, 'detail', v);
    select count(*) into v from lab.audit_logs where action in ('ghl_outbox_refused','ghl_outbox_ok','ghl_outbox_unknown','ghl_outbox_retryable','ghl_outbox_fatal','ghl_credential_confirmed')
      and at > now() - interval '1 minute';
    results := results || jsonb_build_object('name','worker decisions and confirmations are audited','pass', v >= 12, 'detail', v);
    select count(*) into v from lab.integration_webhook_events where payload ? 'email' or payload ? 'name';
    results := results || jsonb_build_object('name','stored webhook payloads hold no contact names or emails','pass', v = 0, 'detail', v);

    -- ------------------------------------------------ admin link
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
    r := public.lab_admin_link_test_contact(s, 'ABCDEFGHIJ1234567890', 'self-link attempt');
    results := results || jsonb_build_object('name','a student cannot allowlist a contact','pass', r#>>'{error,reason}' = 'forbidden', 'detail', r);
    perform set_config('request.jwt.claims', '', true);

    raise exception using errcode = 'P0001', message = 'ghl_suite_rollback';
  exception when others then
    if sqlerrm <> 'ghl_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into ghl_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from ghl_test_results order by n;
