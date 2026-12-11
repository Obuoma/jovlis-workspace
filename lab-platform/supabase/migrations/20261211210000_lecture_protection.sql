-- JOVLIS: lecture content protection (dev). Implements Joy's "Mandatory Lecture Content Protection
-- Policy" (2026-12-11): students view lectures only as individual slide images served by an
-- authenticated, entitlement-checked edge function with a server-side personalised watermark. Original
-- PPTX/PDF files stay in private storage and are reachable only by authorised staff.
-- Overrides the earlier design in which lab_lecture_open returned a PDF path for a signed URL.
-- Rollback: rollback/20261211210000_lecture_protection.down.sql

-- ---------------------------------------------------------------- storage: rendered slides (private)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lecture-slides', 'lecture-slides', false, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;
-- No storage.objects policies exist for lecture-pdfs, lecture-sources or lecture-slides, so no student
-- (or anon) request can list, read or sign these objects. Only the service role inside edge functions can.

create table lab_registry.lecture_slides (
  document_id uuid not null references lab_registry.lecture_documents(id) on delete cascade,
  slide_no int not null check (slide_no between 1 and 400),
  storage_path text not null,
  thumb_path text,
  width int, height int,
  sha256 text,
  created_at timestamptz not null default now(),
  primary key (document_id, slide_no)
);
alter table lab_registry.lecture_slides enable row level security;
revoke all on lab_registry.lecture_slides from anon, authenticated;

create table lab.lecture_view_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references lab_registry.lecture_documents(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text
);
create index on lab.lecture_view_sessions (user_id, document_id);
alter table lab.lecture_view_sessions enable row level security;
revoke all on lab.lecture_view_sessions from anon, authenticated;

alter table lab.lecture_access_log add column slide_no int, add column session_id uuid;
create index on lab.lecture_access_log (user_id, at);

-- ---------------------------------------------------------------- download permissions (configurable)
create table lab_registry.download_policies (
  resource_type text primary key,
  students_may_download boolean not null,
  note text,
  -- lecture materials can never be made downloadable for students, whatever is configured
  check (not (resource_type like 'lecture_%' and students_may_download))
);
alter table lab_registry.download_policies enable row level security;
revoke all on lab_registry.download_policies from anon, authenticated;
insert into lab_registry.download_policies (resource_type, students_may_download, note) values
  ('lecture_pptx', false, 'Original editable presentation: staff only'),
  ('lecture_pdf', false, 'Original PDF: staff only'),
  ('lecture_html', false, 'Complete lecture HTML: never offered'),
  ('lecture_slide', false, 'Slides are view-only images in the secure viewer'),
  ('earned_certificate', true, 'Student''s own issued certificate'),
  ('earned_badge', true, 'Where GHL supports it'),
  ('portfolio_project', true, 'Student''s own work'),
  ('student_document', true, 'Student-created documents'),
  ('practice_dataset', true, 'Approved synthetic datasets'),
  ('assignment_template', true, 'Approved templates'),
  ('approved_worksheet', true, 'Approved worksheets'),
  ('simulation_export', true, 'Exports of the student''s own Simulation Lab work')
on conflict (resource_type) do nothing;

create or replace function public.lab_download_allowed(p_resource_type text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select students_may_download from lab_registry.download_policies where resource_type = p_resource_type), false);
$$;

insert into lab_private.settings (key, value) values
  ('lecture_session_minutes', '30'::jsonb),
  ('lecture_slides_per_minute', '90'::jsonb),
  ('lecture_slides_per_10_minutes', '400'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- helpers
-- Stable JOVLIS student id without any external side effect (no GHL sync is queued here).
create or replace function lab_private.student_id(p_uid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  insert into lab.ghl_contact_mappings (user_id, jovlis_student_id)
  values (p_uid, 'JV-' || upper(substr(md5(p_uid::text), 1, 10)))
  on conflict (user_id) do nothing;
  select jovlis_student_id into v from lab.ghl_contact_mappings where user_id = p_uid;
  return v;
end $$;

create or replace function lab_private.lecture_watermark(p_uid uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'copyright', '© JOVLIS School of Technology & Digital Careers',
    'licensed_to', coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''), nullif(trim(u.raw_user_meta_data->>'name'), ''), 'JOVLIS student'),
    'student_id', lab_private.student_id(p_uid),
    'notice', 'Personal educational use only. Unauthorised distribution prohibited.')
  from auth.users u where u.id = p_uid;
$$;

-- Entitlement check shared by open and every slide request (so expiry takes effect immediately).
create or replace function lab_private.lecture_check(p_uid uuid, p_doc uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_doc lab_registry.lecture_documents; v_lesson lab_registry.lessons; v_max int;
begin
  select * into v_doc from lab_registry.lecture_documents where id = p_doc;
  if v_doc.id is null or v_doc.review_status <> 'published' or v_doc.kind <> 'pdf' then return 'not_published'; end if;
  select * into v_lesson from lab_registry.lessons where version_id = lab_private.published_version() and lesson_id = v_doc.legacy_lesson_id;
  if v_lesson.lesson_id is null then return 'not_published'; end if;
  select max(max_level) into v_max from lab_private.entitlements(p_uid) where programme_code = v_lesson.programme_code;
  if coalesce(v_max, 0) < v_lesson.level then return 'not_entitled'; end if;
  return null;
end $$;

-- ---------------------------------------------------------------- student: open a lecture (no file location returned)
create or replace function public.lab_lecture_open(p_lesson_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_doc lab_registry.lecture_documents; v_state lab.lecture_reading_state; v_reason text;
  v_sess uuid; v_slides int;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select d.* into v_doc from lab_registry.lecture_documents d
  where d.legacy_lesson_id = p_lesson_id and d.kind = 'pdf' and d.review_status = 'published' order by d.version desc limit 1;
  if v_doc.id is null then
    insert into lab.lecture_access_log (user_id, legacy_lesson_id, granted, reason) values (v_uid, p_lesson_id, false, 'no_published_lecture');
    return lab_private.fail('no_lecture', 'The lecture for this lesson has not been published yet.');
  end if;
  v_reason := lab_private.lecture_check(v_uid, v_doc.id);
  if v_reason is not null then
    insert into lab.lecture_access_log (user_id, document_id, legacy_lesson_id, granted, reason) values (v_uid, v_doc.id, p_lesson_id, false, v_reason);
    perform lab_private.audit(v_uid, 'lecture_open', p_lesson_id, false, jsonb_build_object('reason', v_reason));
    return lab_private.fail(v_reason, case v_reason when 'not_entitled' then 'Your plan does not include this lecture.' else 'This lecture is not available.' end);
  end if;
  select count(*) into v_slides from lab_registry.lecture_slides where document_id = v_doc.id;
  insert into lab.lecture_view_sessions (user_id, document_id, expires_at)
  values (v_uid, v_doc.id, now() + make_interval(mins => lab_private.setting_int('lecture_session_minutes', 30)))
  returning id into v_sess;
  select * into v_state from lab.lecture_reading_state where user_id = v_uid and document_id = v_doc.id;
  insert into lab.lecture_access_log (user_id, document_id, legacy_lesson_id, granted, session_id) values (v_uid, v_doc.id, p_lesson_id, true, v_sess);
  return jsonb_build_object('ok', true, 'document_id', v_doc.id, 'version', v_doc.version,
    'view_session', v_sess, 'session_expires_at', now() + make_interval(mins => lab_private.setting_int('lecture_session_minutes', 30)),
    'slide_count', v_slides, 'download_allowed', false,
    'watermark', lab_private.lecture_watermark(v_uid),
    'last_page', coalesce(v_state.last_page, 1), 'bookmarks', coalesce(to_jsonb(v_state.bookmarks), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'page', n.page, 'body', n.body) order by n.page, n.created_at)
                       from lab.lecture_notes n where n.user_id = v_uid and n.document_id = v_doc.id), '[]'::jsonb),
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('key', e.key, 'title', e.title)) from lab_registry.exercises e where e.lesson_id = p_lesson_id), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- edge function: authorise one slide
-- Called by the lecture-slide edge function with the service role after it has verified the student's
-- JWT. Re-checks the session, publication and entitlement on EVERY slide, applies rate limits and logs.
create or replace function public.lab_lecture_slide_authorize(p_user uuid, p_session uuid, p_slide int, p_thumb boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_s lab.lecture_view_sessions; v_reason text; v_slide lab_registry.lecture_slides; v_min int; v_ten int;
begin
  select * into v_s from lab.lecture_view_sessions where id = p_session for update;
  if v_s.id is null or v_s.user_id <> p_user then v_reason := 'invalid_session';
  elsif v_s.revoked_at is not null then v_reason := 'session_revoked';
  elsif v_s.expires_at < now() then v_reason := 'session_expired';
  end if;
  if v_reason is null then v_reason := lab_private.lecture_check(p_user, v_s.document_id); end if;
  if v_reason is null then
    select count(*) filter (where at > now() - interval '1 minute'), count(*) into v_min, v_ten
    from lab.lecture_access_log where user_id = p_user and granted and slide_no is not null and at > now() - interval '10 minutes';
    if v_min >= lab_private.setting_int('lecture_slides_per_minute', 90) or v_ten >= lab_private.setting_int('lecture_slides_per_10_minutes', 400) then
      v_reason := 'rate_limited';
      perform lab_private.audit(p_user, 'lecture_bulk_access_suspected', p_session::text, false,
        jsonb_build_object('last_minute', v_min, 'last_10_minutes', v_ten));
    end if;
  end if;
  if v_reason is null then
    select * into v_slide from lab_registry.lecture_slides where document_id = v_s.document_id and slide_no = p_slide;
    if v_slide.document_id is null then v_reason := 'no_such_slide'; end if;
  end if;
  if v_reason in ('not_entitled','not_published') then
    update lab.lecture_view_sessions set revoked_at = now(), revoked_reason = v_reason where id = v_s.id and revoked_at is null;
  end if;
  insert into lab.lecture_access_log (user_id, document_id, granted, reason, slide_no, session_id)
  values (p_user, v_s.document_id, v_reason is null, v_reason, p_slide, case when v_s.id is null then null else p_session end);
  if v_reason is not null then return lab_private.fail(v_reason, 'Slide not available.'); end if;
  return jsonb_build_object('ok', true, 'bucket', 'lecture-slides',
    'path', case when p_thumb and v_slide.thumb_path is not null then v_slide.thumb_path else v_slide.storage_path end,
    'watermark', lab_private.lecture_watermark(p_user));
end $$;

-- ---------------------------------------------------------------- staff: original files
create or replace function public.lab_admin_lecture_original(p_document uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_doc lab_registry.lecture_documents;
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['admin','academic_reviewer','instructor']) then
    perform lab_private.audit(v_uid, 'lecture_original_download', p_document::text, false, '{}'::jsonb);
    return lab_private.fail('forbidden', 'Original lecture files are for authorised staff only.');
  end if;
  select * into v_doc from lab_registry.lecture_documents where id = p_document;
  if v_doc.id is null then return lab_private.fail('not_found', 'No such lecture file.'); end if;
  perform lab_private.audit(v_uid, 'lecture_original_download', p_document::text, true, jsonb_build_object('kind', v_doc.kind));
  return jsonb_build_object('ok', true, 'bucket', v_doc.storage_bucket, 'path', v_doc.storage_path, 'kind', v_doc.kind, 'version', v_doc.version);
end $$;

-- Registers rendered slide images (service role; used by the slide ingestion step).
create or replace function public.lab_lecture_register_slides(p_document uuid, p_slides jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  insert into lab_registry.lecture_slides (document_id, slide_no, storage_path, thumb_path, width, height, sha256)
  select p_document, (s->>'slide_no')::int, s->>'path', s->>'thumb_path', (s->>'width')::int, (s->>'height')::int, s->>'sha256'
  from jsonb_array_elements(p_slides) s
  on conflict (document_id, slide_no) do update set storage_path = excluded.storage_path, thumb_path = excluded.thumb_path,
    width = excluded.width, height = excluded.height, sha256 = excluded.sha256;
  get diagnostics v = row_count;
  update lab_registry.lecture_documents set page_count = (select count(*) from lab_registry.lecture_slides where document_id = p_document)
   where id = p_document;
  return jsonb_build_object('ok', true, 'registered', v);
end $$;

-- ---------------------------------------------------------------- privileges
do $$
declare f text;
begin
  foreach f in array array['public.lab_lecture_slide_authorize(uuid,uuid,integer,boolean)', 'public.lab_lecture_register_slides(uuid,jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['public.lab_admin_lecture_original(uuid)', 'public.lab_download_allowed(text)', 'public.lab_lecture_open(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['lab_private.student_id(uuid)', 'lab_private.lecture_watermark(uuid)', 'lab_private.lecture_check(uuid,uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
