-- The RLS helpers added in 20261208010000 were revoked from public but never
-- granted to authenticated, so every policy calling them failed with
-- "permission denied for function" (teachers' pages included).
grant execute on function private.is_teacher(), private.works_with(uuid), private.shared_section(uuid),
  private.shared_session(uuid), private.shared_student(uuid), private.shared_course(uuid),
  private.cares_for(uuid) to authenticated;
