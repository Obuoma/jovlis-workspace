-- JOVLIS: list the student's lessons for the Learning area (Lecture Materials), separate from the
-- Simulation Lab. Returns only programmes the student is enrolled in; never lecture file locations.
-- Rollback: rollback/20261211220000_my_lessons.down.sql
create or replace function public.lab_my_lessons()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_version uuid := lab_private.published_version();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  return jsonb_build_object('ok', true, 'lessons', coalesce((
    select jsonb_agg(jsonb_build_object(
      'lesson_id', l.lesson_id, 'title', l.title, 'programme', l.programme_code, 'level', l.level,
      'module', l.module_no, 'position', l.position,
      'completed', exists (select 1 from lab.lesson_progress p where p.user_id = v_uid and p.lesson_id = l.lesson_id),
      'entitled', l.level <= e.max_level,
      'lecture_published', exists (select 1 from lab_registry.lecture_documents d where d.legacy_lesson_id = l.lesson_id and d.kind = 'pdf' and d.review_status = 'published'),
      'has_practice', exists (select 1 from lab_registry.exercises x where x.lesson_id = l.lesson_id))
      order by l.programme_code, l.level, l.module_no, l.position)
    from lab_registry.lessons l
    join (select programme_code, max(max_level) max_level from lab_private.entitlements(v_uid) group by programme_code) e
      on e.programme_code = l.programme_code
    where l.version_id = v_version), '[]'::jsonb));
end $$;
revoke all on function public.lab_my_lessons() from public, anon;
grant execute on function public.lab_my_lessons() to authenticated;
