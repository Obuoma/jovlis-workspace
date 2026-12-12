-- Keep reason = 'scenario_refused' (the entitlement detail moves under 'why'). DEV ONLY.
create or replace function lab_private.ws_err(p_msg text, p_det text) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  return case p_msg
    when 'workspace_not_found' then lab_private.fail('workspace_not_found', 'That workspace does not exist.')
    when 'workspace_locked' then lab_private.fail('workspace_locked', 'This assessment has been submitted, so its workspace is read-only.')
    when 'app_refused' then lab_private.fail(coalesce(p_det::jsonb->>'reason', 'forbidden'), 'This application is not included in your current plan or level.', p_det::jsonb)
    when 'version_conflict' then lab_private.fail('version_conflict', 'This item was changed somewhere else. Reload to see the latest version.', p_det::jsonb)
    when 'storage_limit' then lab_private.fail('storage_limit', 'Your practice workspace is full. Delete some files or reset an exercise.', p_det::jsonb)
    when 'not_found' then lab_private.fail('not_found', 'That item no longer exists.')
    when 'limit' then lab_private.fail('limit', coalesce(p_det, 'Limit reached.'))
    when 'forbidden' then lab_private.fail('forbidden', 'Only administrators can do that.')
    when 'scenario_refused' then lab_private.fail('scenario_refused', 'Your subscription does not include this scenario''s programme or level.', jsonb_build_object('why', p_det::jsonb))
    when 'environment_refused' then lab_private.fail('environment_refused', coalesce(p_det, 'This environment is not available.'))
    when 'blocked_contact' then lab_private.fail('blocked_contact', coalesce(p_det, 'Not saved: unauthorised contact data.'))
    else null end;
end $$;
