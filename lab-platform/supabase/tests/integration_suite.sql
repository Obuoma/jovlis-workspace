-- JOVLIS integration foundation: database test suite (DEV ONLY).
-- Covers Demonstrations A (credential), C (curriculum access), D (lecture publishing) and E (community)
-- against the mock GoHighLevel adapter, plus identity mapping, review workflow and failure recovery.
-- Runs inside a sub-transaction that is rolled back at the end: nothing is left behind.
create temp table integ_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a uuid := gen_random_uuid();    -- CRM Starter student: completes practice, earns the test badge
  b uuid := gen_random_uuid();    -- second student, no practice
  mx uuid := gen_random_uuid();   -- Mastery subscriber who has done nothing
  va uuid := gen_random_uuid();   -- VA Starter (not entitled to CRM lectures)
  rev uuid := gen_random_uuid();  -- academic reviewer
  adm uuid := gen_random_uuid();  -- admin (not a reviewer)
  r jsonb; sid uuid; cid uuid; fx uuid; v_count int; v_cred uuid; doc uuid; v_txt text; v_ob bigint;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'itest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[a, b, mx, va, rev, adm]) u;
    insert into lab.user_roles values (rev, 'academic_reviewer'), (adm, 'admin');
    perform lab_private.apply_billing_event('mock', 'it-a-' || a, 'subscription.created', jsonb_build_object('user_id', a, 'subscription_ref', 'it-a-' || a, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform lab_private.apply_billing_event('mock', 'it-b-' || b, 'subscription.created', jsonb_build_object('user_id', b, 'subscription_ref', 'it-b-' || b, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform lab_private.apply_billing_event('mock', 'it-mx-' || mx, 'subscription.created', jsonb_build_object('user_id', mx, 'subscription_ref', 'it-mx-' || mx, 'plan', 'mastery', 'programmes', '[]'::jsonb));
    perform lab_private.apply_billing_event('mock', 'it-va-' || va, 'subscription.created', jsonb_build_object('user_id', va, 'subscription_ref', 'it-va-' || va, 'plan', 'starter', 'programmes', jsonb_build_array('VA')));
    select id into fx from lab_registry.curriculum_versions where state = 'published';

    -- ---------------------------------------------------------------- surface
    results := results || jsonb_build_object('name','students cannot call integration internals','pass',
      not has_function_privilege('authenticated','lab_private.mock_ghl_dispatch(integer)','execute')
      and not has_function_privilege('authenticated','lab_private.apply_ghl_webhook(text,text,text,jsonb,boolean)','execute')
      and not has_function_privilege('authenticated','lab_private.evaluate_credentials(uuid)','execute'));
    results := results || jsonb_build_object('name','anon cannot call credential or lecture RPCs','pass',
      not has_function_privilege('anon','public.lab_my_credentials()','execute') and not has_function_privilege('anon','public.lab_lecture_open(text)','execute'));
    select count(*) into v_count from pg_tables where schemaname in ('lab','lab_registry','lab_private') and not rowsecurity;
    results := results || jsonb_build_object('name','RLS still enabled on every lab table','pass', v_count = 0, 'detail', v_count);
    results := results || jsonb_build_object('name','lecture buckets are private','pass', (select count(*) from storage.buckets where id in ('lecture-pdfs','lecture-sources') and not public) = 2);

    -- ---------------------------------------------------------------- lesson identity
    results := results || jsonb_build_object('name','every lesson has a permanent UUID and display code','pass',
      (select count(*) from lab_registry.lessons where lesson_uuid is null or display_code is null) = 0);
    results := results || jsonb_build_object('name','AI legacy id kept; display code follows placement','pass',
      exists (select 1 from lab_registry.lessons where lesson_id = 'automation-ai-m19-l1' and display_code = 'AI-M24-L1'));

    -- ---------------------------------------------------------------- review workflow
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_review_lesson(fx, 'crm-operations-m1-l1', 'under_review');
    results := results || jsonb_build_object('name','students cannot review lessons','pass', r#>>'{error,reason}' = 'forbidden');
    r := lab_private.set_review(fx, 'crm-operations-m1-l1', 'approved', null, true, 'auto', null);
    results := results || jsonb_build_object('name','automated review can never approve','pass', r#>>'{error,reason}' = 'automated_cannot_approve');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated')::text, true);
    r := public.lab_review_lesson(fx, 'crm-operations-m1-l1', 'approved');
    results := results || jsonb_build_object('name','admin without reviewer role cannot approve','pass', r#>>'{error,reason}' = 'forbidden');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', rev, 'role', 'authenticated')::text, true);
    r := public.lab_review_lesson(fx, 'crm-operations-m1-l1', 'approved');
    results := results || jsonb_build_object('name','approval requires ready-for-approval first','pass', r#>>'{error,reason}' = 'invalid_transition');
    perform public.lab_review_lesson(fx, 'crm-operations-m1-l1', 'under_review');
    perform public.lab_review_lesson(fx, 'crm-operations-m1-l1', 'ready_for_approval');
    r := public.lab_review_lesson(fx, 'crm-operations-m1-l1', 'approved', 'Checked against reviewer checklist');
    select count(*) into v_count from lab.lesson_reviews where lesson_id = 'crm-operations-m1-l1' and version_id = fx;
    results := results || jsonb_build_object('name','academic reviewer approves; history is recorded','pass', (r->>'ok')::boolean and v_count >= 3, 'detail', r);

    -- ---------------------------------------------------------------- identity mapping
    r := lab_private.ensure_student_identity(a);
    perform lab_private.ensure_student_identity(a);
    select count(*) into v_count from lab.integration_event_outbox where user_id = a and topic = 'ghl.contact.upsert';
    results := results || jsonb_build_object('name','identity sync is idempotent (one upsert for unchanged data)','pass', v_count = 1 and r->>'jovlis_student_id' like 'JV-%', 'detail', v_count);
    select payload::text into v_txt from lab.integration_event_outbox where user_id = a and topic = 'ghl.contact.upsert';
    results := results || jsonb_build_object('name','GHL payload carries no password or academic record','pass',
      v_txt not ilike '%password%' and v_txt not ilike '%score%' and v_txt not ilike '%lesson%' and v_txt like '%jovlis-programme-cr%');

    -- ---------------------------------------------------------------- credentials: payment alone never qualifies
    perform set_config('request.jwt.claims', jsonb_build_object('sub', mx, 'role', 'authenticated')::text, true);
    r := public.lab_my_credentials();
    select count(*) into v_count from lab.student_credentials where user_id = mx and status in ('eligible','pending_issuance','issued');
    results := results || jsonb_build_object('name','a subscription alone never makes a credential eligible','pass', (r->>'ok')::boolean and v_count = 0, 'detail', v_count);

    -- ---------------------------------------------------------------- Demonstration C + A: practice, then badge
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform public.lab_complete_lesson('crm-operations-m1-l1');
    perform public.lab_complete_lesson('crm-operations-m1-l2');
    perform public.lab_complete_lesson('crm-operations-m1-l3');
    r := lab_private.authorize(a, 'crm.contacts', null);
    results := results || jsonb_build_object('name','C: feature locked until its lesson is complete','pass', r->>'reason' = 'lesson_incomplete');
    perform public.lab_complete_lesson('crm-operations-m1-l4');
    r := lab_private.authorize(a, 'crm.contacts', null);
    results := results || jsonb_build_object('name','C: completing the lesson unlocks the feature','pass', (r->>'allowed')::boolean);
    results := results || jsonb_build_object('name','C: later features stay locked','pass', lab_private.authorize(a, 'crm.lifecycle', null)->>'reason' = 'lesson_incomplete');
    for i in 1..3 loop
      r := public.lab_start_practice('crm.contact_types.v1', 'free');
      sid := (r->>'session_id')::uuid;
      perform public.lab_reset_practice(sid);
    end loop;
    results := results || jsonb_build_object('name','C: exercise can be repeated without an attempt limit','pass', (select count(*) from lab.practice_sessions where user_id = a) = 3);

    r := public.lab_start_practice('crm.contact_types.v1', 'guided'); sid := (r->>'session_id')::uuid;
    r := public.lab_crm_create_contact(sid, 'Amaka', 'Obi', 'amaka@harbourline.example', 'lead'); cid := (r#>>'{contact,id}')::uuid;
    perform public.lab_crm_update_contact(cid, 1, 'prospect');
    r := public.lab_submit_practice(sid);
    results := results || jsonb_build_object('name','A: practical assessment passed with competency','pass', (r->>'passed')::boolean and r#>>'{competency,key}' = 'cr.contact_types', 'detail', r);

    r := public.lab_my_credentials();
    select id into v_cred from lab.student_credentials where user_id = a and template_key = 'test.badge.crm_contact_classification';
    results := results || jsonb_build_object('name','A: eligibility validated, issuance queued (not issued yet)','pass',
      (select status from lab.student_credentials where id = v_cred) = 'pending_issuance'
      and (select count(*) from lab.integration_event_outbox where idempotency_key = 'credential.issue:' || v_cred) = 1);
    perform public.lab_my_credentials();
    results := results || jsonb_build_object('name','A: re-evaluation does not queue a duplicate issuance','pass',
      (select count(*) from lab.integration_event_outbox where topic = 'ghl.credential.issue' and user_id = a) = 1
      and (select count(*) from lab.credential_issuance_events where credential_id = v_cred) = 1);

    -- uncertified certificates stay locked: a Level 1 certificate needs all 25 lessons and a post-level assessment
    update lab_registry.credential_templates set active = true where key = 'cert.cr.l1';
    perform lab_private.evaluate_credentials(a);
    results := results || jsonb_build_object('name','certificate stays in progress until every requirement is met','pass',
      (select status from lab.student_credentials where user_id = a and template_key = 'cert.cr.l1') in ('not_eligible','in_progress'));

    r := lab_private.mock_ghl_dispatch(50);
    results := results || jsonb_build_object('name','A: mock adapter delivers contact first, then issuance','pass',
      (select ghl_contact_id from lab.ghl_contact_mappings where user_id = a) like 'mock-%'
      and (select status from lab.student_credentials where id = v_cred) = 'issued', 'detail', r);
    results := results || jsonb_build_object('name','A: issued only after a confirmation webhook','pass',
      (select verification_status from lab.student_credentials where id = v_cred) = 'confirmed_by_webhook'
      and exists (select 1 from lab.integration_webhook_events where result = 'issued' and payload->>'template_key' = 'test.badge.crm_contact_classification'));
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_my_credentials();
    results := results || jsonb_build_object('name','A: badge appears on the student dashboard','pass',
      exists (select 1 from jsonb_array_elements(r->'credentials') e where e->>'key' = 'test.badge.crm_contact_classification' and e->>'status' = 'issued'));

    -- webhook safety
    r := lab_private.apply_ghl_webhook('mock_ghl', 'mock-dup-check', 'credential.issued', jsonb_build_object('contact_id', 'nope'), true);
    r := lab_private.apply_ghl_webhook('mock_ghl', 'mock-dup-check', 'credential.issued', jsonb_build_object('contact_id', 'nope'), true);
    results := results || jsonb_build_object('name','duplicate webhook is ignored','pass', r->>'result' = 'duplicate_ignored');
    r := lab_private.apply_ghl_webhook('ghl', 'forged-1', 'credential.issued',
      jsonb_build_object('contact_id', (select ghl_contact_id from lab.ghl_contact_mappings where user_id = a), 'template_key', 'cert.cr.l1'), false);
    results := results || jsonb_build_object('name','unsigned webhook cannot issue a certificate','pass',
      r->>'result' = 'rejected_signature' and (select status from lab.student_credentials where user_id = a and template_key = 'cert.cr.l1') <> 'issued');
    r := lab_private.apply_ghl_webhook('ghl', 'signed-but-not-earned', 'credential.issued',
      jsonb_build_object('contact_id', (select ghl_contact_id from lab.ghl_contact_mappings where user_id = a), 'template_key', 'cert.cr.l1'), true);
    results := results || jsonb_build_object('name','webhook cannot issue a credential that was never earned','pass', r->>'result' = 'not_pending');

    -- ---------------------------------------------------------------- failure recovery
    update lab_private.settings set value = '0'::jsonb where key = 'ghl_mock_auto_confirm';
    insert into lab.student_credentials (user_id, template_key, credential_type, status, sync_status)
    values (b, 'test.badge.crm_contact_classification', 'practical_badge', 'pending_issuance', 'queued')
    on conflict (user_id, template_key) do update set status = 'pending_issuance', sync_status = 'queued'
    returning id into v_cred;
    perform lab_private.ensure_student_identity(b);
    v_ob := lab_private.enqueue('ghl.credential.issue', b, v_cred::text, jsonb_build_object('credential_id', v_cred, 'template_key', 'test.badge.crm_contact_classification', 'simulate_failure', true), 'it-fail:' || v_cred);
    for i in 1..5 loop
      update lab.integration_event_outbox set next_attempt_at = now() where id = v_ob;
      perform lab_private.mock_ghl_dispatch(50);
    end loop;
    results := results || jsonb_build_object('name','failed delivery retries with backoff, then dead-letters','pass',
      (select status = 'dead' and attempts = 5 from lab.integration_event_outbox where id = v_ob)
      and (select status from lab.student_credentials where id = v_cred) = 'failed');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated')::text, true);
    r := public.lab_admin_integration_overview();
    results := results || jsonb_build_object('name','admin dashboard shows dead letters and credential states','pass',
      (r->>'ok')::boolean and jsonb_array_length(r->'dead_letters') >= 1, 'detail', r->'outbox');
    r := public.lab_admin_verify_credential(v_cred, 'manual-check-1', 'Confirmed in GHL Issued Certificates list');
    results := results || jsonb_build_object('name','admin can verify issuance after a manual check','pass',
      (r->>'ok')::boolean and (select verification_status from lab.student_credentials where id = v_cred) = 'admin_verified');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_admin_integration_overview();
    results := results || jsonb_build_object('name','students cannot see the integration dashboard','pass', r#>>'{error,reason}' = 'forbidden');

    -- accepted but never confirmed -> verification queue
    insert into lab.student_credentials (user_id, template_key, credential_type, status, sync_status, updated_at)
    values (mx, 'test.badge.crm_contact_classification', 'practical_badge', 'pending_issuance', 'accepted', now() - interval '2 days')
    on conflict (user_id, template_key) do update set status = 'pending_issuance', sync_status = 'accepted', updated_at = now() - interval '2 days';
    results := results || jsonb_build_object('name','unconfirmed issuance goes to reconciliation, not "issued"','pass',
      lab_private.reconcile_credentials() >= 1
      and (select status from lab.student_credentials where user_id = mx and template_key = 'test.badge.crm_contact_classification') = 'pending_issuance');

    perform set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated')::text, true);
    r := public.lab_admin_revoke_credential(v_cred, 'Issued in error during test');
    results := results || jsonb_build_object('name','revocation is recorded and queued for GHL','pass',
      (r->>'ok')::boolean and exists (select 1 from lab.integration_event_outbox where topic = 'ghl.credential.revoke' and aggregate_id = v_cred::text));
    update lab_private.settings set value = '1'::jsonb where key = 'ghl_mock_auto_confirm';

    -- ---------------------------------------------------------------- Demonstration E: community
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform public.lab_my_communities();
    perform lab_private.mock_ghl_dispatch(50);
    r := public.lab_my_communities();
    results := results || jsonb_build_object('name','E: enrolled student gets general and CRM hub access','pass',
      exists (select 1 from jsonb_array_elements(r->'groups') g where g->>'key' = 'hub-cr' and g->>'status' = 'active')
      and exists (select 1 from jsonb_array_elements(r->'groups') g where g->>'key' = 'student-community' and g->>'status' = 'active'), 'detail', r->'groups');
    results := results || jsonb_build_object('name','E: no access to other programme hubs or alumni','pass',
      not exists (select 1 from jsonb_array_elements(r->'groups') g where g->>'key' in ('hub-va','alumni') and g->>'status' <> 'not_member'));
    -- graduate, then subscription expires
    update lab_registry.credential_templates set active = false where key = 'cert.cr.l1';
    update lab.student_credentials set status = 'issued', issued_at = now() where user_id = a and template_key = 'cert.cr.l1';
    perform lab_private.reconcile_community(a); perform lab_private.mock_ghl_dispatch(50);
    perform lab_private.apply_billing_event('mock', 'it-exp-' || a, 'subscription.expired', jsonb_build_object('user_id', a, 'subscription_ref', 'it-a-' || a));
    perform lab_private.reconcile_community(a); perform lab_private.mock_ghl_dispatch(50);
    results := results || jsonb_build_object('name','E: expiry removes programme hub but keeps alumni access','pass',
      (select status from lab.community_memberships where user_id = a and group_key = 'hub-cr') = 'revoked'
      and (select status from lab.community_memberships where user_id = a and group_key = 'alumni') = 'active'
      and (select status from lab.community_memberships where user_id = a and group_key = 'student-community') = 'active');

    -- ---------------------------------------------------------------- Demonstration D: lecture publishing
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_admin_register_lecture('crm-operations-m1-l1', 'pdf', 'test/crm-operations-m1-l1.v1.pdf', 'abc');
    results := results || jsonb_build_object('name','D: students cannot register lectures','pass', r#>>'{error,reason}' = 'forbidden');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', rev, 'role', 'authenticated')::text, true);
    perform public.lab_admin_register_lecture('crm-operations-m1-l1', 'pptx', 'test/crm-operations-m1-l1.v1.pptx', 'def');
    -- keep the persistent dev viewer fixture (same lesson) out of this run; rolled back with the suite
    update lab_registry.lecture_documents set review_status = 'archived' where legacy_lesson_id = 'crm-operations-m1-l1' and is_test_fixture and version >= 900;
    r := public.lab_admin_register_lecture('crm-operations-m1-l1', 'pdf', 'test/crm-operations-m1-l1.v1.pdf', 'abc', 24);
    doc := (r->>'document_id')::uuid;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l1');
    results := results || jsonb_build_object('name','D: unpublished lecture cannot be opened','pass', r#>>'{error,reason}' = 'no_lecture');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', rev, 'role', 'authenticated')::text, true);
    r := public.lab_admin_set_lecture_status(doc, 'published');
    results := results || jsonb_build_object('name','D: lecture must be approved before publishing','pass', r#>>'{error,reason}' = 'invalid_transition');
    perform public.lab_admin_set_lecture_status(doc, 'approved');
    r := public.lab_admin_set_lecture_status(doc, 'published');
    results := results || jsonb_build_object('name','D: reviewer publishes an approved lecture for an approved lesson','pass', (r->>'ok')::boolean, 'detail', r);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l1');
    -- Lecture Content Protection Policy (2026-12-11): open returns a view session and a personalised
    -- watermark, never a bucket, path or signed URL; slides come one by one from the lecture-slide function.
    results := results || jsonb_build_object('name','D: entitled student opens the lecture (view session + watermark, no file location)','pass',
      (r->>'ok')::boolean and r ? 'view_session' and not (r ? 'bucket') and not (r ? 'path') and (r->>'download_allowed')::boolean = false
      and r#>>'{watermark,student_id}' like 'JV-%' and r::text not like '%test/crm-operations-m1-l1.v1.pdf%', 'detail', r);
    perform public.lab_lecture_save_state(doc, 7, array[3,7]);
    perform public.lab_lecture_add_note(doc, 7, 'Check the stage definitions again');
    r := public.lab_lecture_open('crm-operations-m1-l1');
    results := results || jsonb_build_object('name','D: reading position, bookmarks and notes are restored','pass',
      (r->>'last_page')::int = 7 and jsonb_array_length(r->'bookmarks') = 2 and jsonb_array_length(r->'notes') = 1);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', va, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l1');
    results := results || jsonb_build_object('name','D: unauthorised student cannot open the lecture','pass', r#>>'{error,reason}' = 'not_entitled');
    r := public.lab_lecture_add_note(doc, 1, 'sneaky');
    results := results || jsonb_build_object('name','D: unauthorised student cannot write notes on it','pass', r#>>'{error,reason}' = 'not_entitled');
    results := results || jsonb_build_object('name','D: lecture access attempts are logged','pass',
      (select count(*) from lab.lecture_access_log where document_id = doc and not granted) >= 1 and (select count(*) from lab.lecture_access_log where document_id = doc and granted) >= 2);
    -- lesson with a practice exercise: approve, publish its lecture, and check the direct lab link
    perform set_config('request.jwt.claims', jsonb_build_object('sub', rev, 'role', 'authenticated')::text, true);
    perform public.lab_review_lesson(fx, 'crm-operations-m1-l4', 'under_review');
    perform public.lab_review_lesson(fx, 'crm-operations-m1-l4', 'ready_for_approval');
    perform public.lab_review_lesson(fx, 'crm-operations-m1-l4', 'approved');
    r := public.lab_admin_register_lecture('crm-operations-m1-l4', 'pdf', 'test/crm-operations-m1-l4.v1.pdf', 'ghi', 20);
    perform public.lab_admin_set_lecture_status((r->>'document_id')::uuid, 'approved');
    perform public.lab_admin_set_lecture_status((r->>'document_id')::uuid, 'published');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l4');
    results := results || jsonb_build_object('name','D: lecture links straight to its Simulation Lab exercise','pass',
      r#>>'{exercises,0,key}' = 'crm.contact_types.v1', 'detail', r->'exercises');

    raise exception using errcode = 'P0001', message = 'integ_suite_rollback';
  exception when others then
    if sqlerrm <> 'integ_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into integ_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from integ_test_results order by n;
