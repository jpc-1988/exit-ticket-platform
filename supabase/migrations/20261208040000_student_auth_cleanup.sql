-- Deleting a student (directly, or with their class or level, or at year end)
-- also deletes their login account. Before this, auth users were left behind.
create or replace function private.delete_student_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.auth_user_id is not null then
    delete from auth.users where id = old.auth_user_id;
  end if;
  return null;
end;
$$;
revoke execute on function private.delete_student_auth_user() from public, anon, authenticated;
create trigger students_delete_auth_user after delete on public.students
  for each row execute function private.delete_student_auth_user();

-- Accounts already orphaned (synthetic student emails with no student row).
delete from auth.users u
 where u.email like 's-%@students.invalid'
   and not exists (select 1 from public.students s where s.auth_user_id = u.id);

-- Year end: the trigger deletes auth users; only an open quiz is closed (a
-- quiz prepared but never launched has no student data and stays reusable).
create or replace function public.close_year(p_sections uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  n_students integer;
  n_sessions integer;
begin
  if me is null or p_sections is null or cardinality(p_sections) = 0 then
    raise exception 'nothing_to_close';
  end if;
  if exists (
    select 1 from unnest(p_sections) as x(id)
     where not exists (
       select 1 from public.sections sc join public.courses c on c.id = sc.course_id
        where sc.id = x.id and c.teacher_id = me)) then
    raise exception 'not_owner';
  end if;

  update public.sessions set archive_stats = private.quiz_stats(id)
   where section_id = any (p_sections) and archive_stats is null
     and exists (select 1 from public.quiz_results qr where qr.session_id = sessions.id);
  get diagnostics n_sessions = row_count;

  update public.sessions set status = 'closed', closed_at = coalesce(closed_at, now())
   where section_id = any (p_sections) and status = 'open';

  delete from public.students where section_id = any (p_sections);
  get diagnostics n_students = row_count;

  insert into public.year_closures (teacher_id, sections, students, sessions)
  values (me, cardinality(p_sections), n_students, n_sessions);

  return jsonb_build_object('students', n_students, 'sessions', n_sessions);
end;
$$;
revoke execute on function public.close_year(uuid[]) from public, anon;
grant execute on function public.close_year(uuid[]) to authenticated;
