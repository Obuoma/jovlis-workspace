-- Rollback for 20261211210000_lecture_protection.sql (DEV). Restores the earlier signed-URL lecture design.
-- WARNING: restoring the old lab_lecture_open re-opens direct PDF access for students, which Joy's
-- Mandatory Lecture Content Protection Policy forbids. Only run this to undo a broken deploy, never to
-- publish lectures. Rendered slide objects must be removed from the lecture-slides bucket through the
-- Storage API before the bucket row can go.

begin;

drop function if exists public.lab_lecture_register_slides(uuid, jsonb);
drop function if exists public.lab_admin_lecture_original(uuid);
drop function if exists public.lab_lecture_slide_authorize(uuid, uuid, int, boolean);
drop function if exists public.lab_download_allowed(text);
drop function if exists lab_private.lecture_check(uuid, uuid);
drop function if exists lab_private.lecture_watermark(uuid);
drop function if exists lab_private.student_id(uuid);

-- earlier version of lab_lecture_open (from 20261211170000_integration_foundation.sql)
create or replace function public.lab_lecture_open(p_lesson_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_lesson lab_registry.lessons; v_doc lab_registry.lecture_documents; v_max int; v_state lab.lecture_reading_state; v_sid text;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select * into v_lesson from lab_registry.lessons where version_id = lab_private.published_version() and lesson_id = p_lesson_id;
  if v_lesson.lesson_id is null then
    insert into lab.lecture_access_log (user_id, legacy_lesson_id, granted, reason) values (v_uid, p_lesson_id, false, 'not_published');
    return lab_private.fail('not_found', 'This lesson is not published.');
  end if;
  select * into v_doc from lab_registry.lecture_documents
  where legacy_lesson_id = p_lesson_id and kind = 'pdf' and review_status = 'published' order by version desc limit 1;
  if v_doc.id is null then
    insert into lab.lecture_access_log (user_id, legacy_lesson_id, granted, reason) values (v_uid, p_lesson_id, false, 'no_published_lecture');
    return lab_private.fail('no_lecture', 'The lecture for this lesson has not been published yet.');
  end if;
  select max(max_level) into v_max from lab_private.entitlements(v_uid) where programme_code = v_lesson.programme_code;
  if coalesce(v_max, 0) < v_lesson.level then
    insert into lab.lecture_access_log (user_id, document_id, legacy_lesson_id, granted, reason) values (v_uid, v_doc.id, p_lesson_id, false, 'not_entitled');
    perform lab_private.audit(v_uid, 'lecture_open', p_lesson_id, false, jsonb_build_object('reason', 'not_entitled'));
    return lab_private.fail('not_entitled', 'Your plan does not include this lecture.');
  end if;
  select * into v_state from lab.lecture_reading_state where user_id = v_uid and document_id = v_doc.id;
  select jovlis_student_id into v_sid from lab.ghl_contact_mappings where user_id = v_uid;
  insert into lab.lecture_access_log (user_id, document_id, legacy_lesson_id, granted) values (v_uid, v_doc.id, p_lesson_id, true);
  return jsonb_build_object('ok', true, 'document_id', v_doc.id, 'bucket', v_doc.storage_bucket, 'path', v_doc.storage_path,
    'version', v_doc.version, 'pages', v_doc.page_count, 'ttl_seconds', lab_private.setting_int('lecture_url_ttl_seconds', 300),
    'watermark', coalesce(v_sid, 'JOVLIS student') || ' · ' || (select email from auth.users where id = v_uid) || ' · ' || to_char(now(), 'YYYY-MM-DD HH24:MI') || ' UTC',
    'last_page', coalesce(v_state.last_page, 1), 'bookmarks', coalesce(to_jsonb(v_state.bookmarks), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'page', n.page, 'body', n.body) order by n.page, n.created_at)
                       from lab.lecture_notes n where n.user_id = v_uid and n.document_id = v_doc.id), '[]'::jsonb),
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('key', e.key, 'title', e.title)) from lab_registry.exercises e where e.lesson_id = p_lesson_id), '[]'::jsonb));
end $$;
revoke all on function public.lab_lecture_open(text) from public, anon;
grant execute on function public.lab_lecture_open(text) to authenticated;

drop table if exists lab_registry.download_policies;
drop table if exists lab.lecture_view_sessions;
drop table if exists lab_registry.lecture_slides;
alter table lab.lecture_access_log drop column if exists slide_no, drop column if exists session_id;
delete from lab_private.settings where key in ('lecture_session_minutes', 'lecture_slides_per_minute', 'lecture_slides_per_10_minutes');
delete from storage.buckets where id = 'lecture-slides'
  and not exists (select 1 from storage.objects where bucket_id = 'lecture-slides');

commit;
