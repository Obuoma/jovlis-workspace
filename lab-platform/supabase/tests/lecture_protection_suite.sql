-- JOVLIS lecture content protection: database test suite (DEV ONLY). Covers policy section 9.
-- Synthetic users and a synthetic fixture document; rolled back at the end.
-- (The same rules were also exercised end to end against the deployed lecture-slide and lecture-url
-- functions; see docs/LECTURE_PROTECTION.md.)
create temp table lp_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a uuid := gen_random_uuid();   -- CRM Starter student
  b uuid := gen_random_uuid();   -- second CRM Starter student
  v uuid := gen_random_uuid();   -- VA-only student
  adm uuid := gen_random_uuid(); -- admin
  rev uuid := gen_random_uuid(); -- academic reviewer
  doc uuid; draft uuid; r jsonb; sa uuid; sb uuid; v_count int; i int; v_txt text;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', x.u, 'authenticated', 'authenticated', 'lptest-' || x.u || '@jovlis-dev.example', '', jsonb_build_object('full_name', x.n), now(), now()
    from (values (a, 'Test Student A'), (b, 'Test Student B'), (v, 'Test Student V'), (adm, 'Test Admin'), (rev, 'Test Reviewer')) x(u, n);
    insert into lab.user_roles values (adm, 'admin'), (rev, 'academic_reviewer');
    perform lab_private.apply_billing_event('mock', 'lp-a-' || a, 'subscription.created', jsonb_build_object('user_id', a, 'subscription_ref', 'lp-a-' || a, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform lab_private.apply_billing_event('mock', 'lp-b-' || b, 'subscription.created', jsonb_build_object('user_id', b, 'subscription_ref', 'lp-b-' || b, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform lab_private.apply_billing_event('mock', 'lp-v-' || v, 'subscription.created', jsonb_build_object('user_id', v, 'subscription_ref', 'lp-v-' || v, 'plan', 'starter', 'programmes', jsonb_build_array('VA')));

    insert into lab_registry.lecture_documents (legacy_lesson_id, lesson_uuid, kind, version, storage_bucket, storage_path, sha256, review_status, published_at, is_test_fixture)
    select lesson_id, lesson_uuid, 'pdf', 9001, 'lecture-pdfs', 'lptest/original.pdf', 'x', 'published', now(), true
    from lab_registry.lessons where version_id = lab_private.published_version() and lesson_id = 'crm-operations-m1-l2' returning id into doc;
    insert into lab_registry.lecture_documents (legacy_lesson_id, lesson_uuid, kind, version, storage_bucket, storage_path, sha256, review_status, is_test_fixture)
    select lesson_id, lesson_uuid, 'pptx', 9001, 'lecture-sources', 'lptest/original.pptx', 'y', 'draft', true
    from lab_registry.lessons where version_id = lab_private.published_version() and lesson_id = 'crm-operations-m1-l2' returning id into draft;
    perform public.lab_lecture_register_slides(doc, (select jsonb_agg(jsonb_build_object('slide_no', n, 'path', 'lptest/s' || n || '.png', 'thumb_path', 'lptest/t' || n || '.png')) from generate_series(1, 5) n));

    -- ------------------------------------------------ surface and storage
    results := results || jsonb_build_object('name','lecture buckets (originals and slides) are private','pass',
      (select count(*) from storage.buckets where id in ('lecture-pdfs','lecture-sources','lecture-slides') and not public) = 3);
    select count(*) into v_count from pg_policies where schemaname = 'storage';
    results := results || jsonb_build_object('name','no storage policy lets any student read, list or sign lecture objects','pass', v_count = 0, 'detail', v_count);
    results := results || jsonb_build_object('name','students cannot call slide authorisation or slide registration','pass',
      not has_function_privilege('authenticated','public.lab_lecture_slide_authorize(uuid,uuid,integer,boolean)','execute')
      and not has_function_privilege('authenticated','public.lab_lecture_register_slides(uuid,jsonb)','execute')
      and not has_function_privilege('anon','public.lab_lecture_open(text)','execute'));
    results := results || jsonb_build_object('name','students cannot read lecture tables directly','pass',
      not has_table_privilege('authenticated','lab_registry.lecture_documents','select')
      and not has_table_privilege('authenticated','lab_registry.lecture_slides','select')
      and not has_table_privilege('authenticated','lab.lecture_view_sessions','select'));

    -- ------------------------------------------------ open: no file location reaches the student
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l2');
    sa := (r->>'view_session')::uuid;
    results := results || jsonb_build_object('name','open returns a view session and slide count, never a bucket, path or URL','pass',
      (r->>'ok')::boolean and sa is not null and (r->>'slide_count')::int = 5
      and not (r ? 'bucket') and not (r ? 'path') and not (r ? 'signed_url') and r::text not like '%lptest/%' and (r->>'download_allowed')::boolean = false, 'detail', r);
    results := results || jsonb_build_object('name','watermark carries full name, JOVLIS student id, copyright and notice','pass',
      r#>>'{watermark,licensed_to}' = 'Test Student A' and r#>>'{watermark,student_id}' like 'JV-%'
      and r#>>'{watermark,copyright}' like '© JOVLIS School of Technology%' and r#>>'{watermark,notice}' like 'Personal educational use only%');
    select count(*) into v_count from lab.integration_event_outbox where user_id = a and topic = 'ghl.contact.upsert';
    results := results || jsonb_build_object('name','opening a lecture does not queue any external sync','pass', v_count = 0, 'detail', v_count);

    -- ------------------------------------------------ per-slide authorisation
    r := public.lab_lecture_slide_authorize(a, sa, 1);
    results := results || jsonb_build_object('name','entitled student gets slide 1 (path stays server-side)','pass', (r->>'ok')::boolean and r->>'path' = 'lptest/s1.png', 'detail', r->'error');
    r := public.lab_lecture_slide_authorize(a, sa, 1, true);
    results := results || jsonb_build_object('name','thumbnail uses its own rendition','pass', r->>'path' = 'lptest/t1.png');
    r := public.lab_lecture_slide_authorize(b, sa, 1);
    results := results || jsonb_build_object('name','another student cannot use someone else''s view session','pass', r#>>'{error,reason}' = 'invalid_session');
    r := public.lab_lecture_slide_authorize(a, gen_random_uuid(), 1);
    results := results || jsonb_build_object('name','made-up session id refused','pass', r#>>'{error,reason}' = 'invalid_session');
    r := public.lab_lecture_slide_authorize(a, sa, 99);
    results := results || jsonb_build_object('name','slide outside the deck refused','pass', r#>>'{error,reason}' = 'no_such_slide');

    perform set_config('request.jwt.claims', jsonb_build_object('sub', v, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l2');
    results := results || jsonb_build_object('name','student of another programme cannot open the lecture','pass', r#>>'{error,reason}' = 'not_entitled');

    -- ------------------------------------------------ rate limit / bulk extraction
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l2'); sb := (r->>'view_session')::uuid;
    update lab_private.settings set value = '10' where key = 'lecture_slides_per_minute';
    for i in 1..10 loop perform public.lab_lecture_slide_authorize(b, sb, 1 + (i % 5)); end loop;
    r := public.lab_lecture_slide_authorize(b, sb, 1);
    results := results || jsonb_build_object('name','rapid sequential requests are rate limited and flagged','pass',
      r#>>'{error,reason}' = 'rate_limited' and exists (select 1 from lab.audit_logs where actor_id = b and action = 'lecture_bulk_access_suspected'), 'detail', r);
    update lab_private.settings set value = '90' where key = 'lecture_slides_per_minute';

    -- ------------------------------------------------ session expiry and entitlement expiry
    update lab.lecture_view_sessions set expires_at = now() - interval '1 second' where id = sb;
    r := public.lab_lecture_slide_authorize(b, sb, 2);
    results := results || jsonb_build_object('name','expired view session refused','pass', r#>>'{error,reason}' = 'session_expired');

    perform lab_private.apply_billing_event('mock', 'lp-a-exp-' || a, 'subscription.expired', jsonb_build_object('user_id', a, 'subscription_ref', 'lp-a-' || a));
    r := public.lab_lecture_slide_authorize(a, sa, 2);
    results := results || jsonb_build_object('name','access stops on the next slide once the subscription expires','pass',
      r#>>'{error,reason}' = 'not_entitled' and (select revoked_reason from lab.lecture_view_sessions where id = sa) = 'not_entitled', 'detail', r);
    r := public.lab_lecture_slide_authorize(a, sa, 3);
    results := results || jsonb_build_object('name','revoked session stays revoked','pass', r#>>'{error,reason}' = 'session_revoked');

    -- ------------------------------------------------ unpublished lectures
    perform lab_private.apply_billing_event('mock', 'lp-a2-' || a, 'subscription.created', jsonb_build_object('user_id', a, 'subscription_ref', 'lp-a2-' || a, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l2'); sa := (r->>'view_session')::uuid;
    update lab_registry.lecture_documents set review_status = 'archived' where id = doc;
    r := public.lab_lecture_slide_authorize(a, sa, 1);
    results := results || jsonb_build_object('name','unpublishing a lecture cuts off open sessions','pass', r#>>'{error,reason}' = 'not_published');
    r := public.lab_lecture_open('crm-operations-m1-l2');
    results := results || jsonb_build_object('name','unpublished lecture cannot be opened','pass', r#>>'{error,reason}' = 'no_lecture');

    -- ------------------------------------------------ originals: staff only
    r := public.lab_admin_lecture_original(doc);
    results := results || jsonb_build_object('name','student cannot get an original PDF location','pass', r#>>'{error,reason}' = 'forbidden');
    r := public.lab_admin_lecture_original(draft);
    results := results || jsonb_build_object('name','student cannot get an original PowerPoint location','pass', r#>>'{error,reason}' = 'forbidden');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated')::text, true);
    r := public.lab_admin_lecture_original(draft);
    results := results || jsonb_build_object('name','administrator can still reach the original PowerPoint','pass', (r->>'ok')::boolean and r->>'path' = 'lptest/original.pptx');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', rev, 'role', 'authenticated')::text, true);
    r := public.lab_admin_lecture_original(doc);
    results := results || jsonb_build_object('name','academic reviewer can reach the original PDF','pass', (r->>'ok')::boolean and r->>'kind' = 'pdf');
    select count(*) into v_count from lab.audit_logs where action = 'lecture_original_download' and target in (doc::text, draft::text);
    results := results || jsonb_build_object('name','every original-file request is audited (allowed and refused)','pass', v_count = 4, 'detail', v_count);

    -- ------------------------------------------------ download policy
    results := results || jsonb_build_object('name','lecture types are never downloadable for students','pass',
      not public.lab_download_allowed('lecture_pdf') and not public.lab_download_allowed('lecture_pptx')
      and not public.lab_download_allowed('lecture_html') and not public.lab_download_allowed('lecture_slide'));
    results := results || jsonb_build_object('name','certificates, datasets, templates and own work stay downloadable','pass',
      public.lab_download_allowed('earned_certificate') and public.lab_download_allowed('practice_dataset')
      and public.lab_download_allowed('assignment_template') and public.lab_download_allowed('simulation_export') and not public.lab_download_allowed('unknown_type'));
    begin
      update lab_registry.download_policies set students_may_download = true where resource_type = 'lecture_pdf';
      v_txt := 'allowed';
    exception when check_violation then v_txt := 'blocked';
    end;
    results := results || jsonb_build_object('name','configuration cannot make lecture PDFs downloadable','pass', v_txt = 'blocked');

    -- ------------------------------------------------ private resources of other students
    update lab_registry.lecture_documents set review_status = 'published' where id = doc;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform public.lab_lecture_add_note(doc, 2, 'Private note of A');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_lecture_open('crm-operations-m1-l2');
    results := results || jsonb_build_object('name','a student never sees another student''s lecture notes','pass',
      (r->>'ok')::boolean and jsonb_array_length(r->'notes') = 0 and r::text not like '%Private note of A%');

    -- ------------------------------------------------ logging
    select count(*) into v_count from lab.lecture_access_log where document_id = doc and slide_no is not null;
    results := results || jsonb_build_object('name','every slide request is logged with its session','pass', v_count >= 15, 'detail', v_count);
    perform set_config('request.jwt.claims', '', true);

    raise exception using errcode = 'P0001', message = 'lp_suite_rollback';
  exception when others then
    if sqlerrm <> 'lp_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into lp_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from lp_test_results order by n;
