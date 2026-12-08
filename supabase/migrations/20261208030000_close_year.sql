-- End of the school year: delete every student of the chosen classes (and,
-- through ON DELETE CASCADE, their answers, results, practice, re-checks,
-- flags, follow-up notes, accommodations and access log), plus their auth
-- users. Each quiz keeps anonymous statistics in sessions.archive_stats, and
-- the teacher keeps levels, units, slides and quiz questions for next year.

alter table public.sessions add column if not exists archive_stats jsonb;

create table public.year_closures (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  closed_at timestamptz not null default now(),
  sections integer not null,
  students integer not null,
  sessions integer not null
);
alter table public.year_closures enable row level security;
create policy year_closures_own on public.year_closures for select to authenticated
  using (teacher_id = (select auth.uid()));

-- Anonymous statistics of one quiz, computed from rows that are about to be deleted.
create or replace function private.quiz_stats(s uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'archived_at', now(),
    'participants', (select count(*) from public.quiz_results where session_id = s),
    'absent', (select count(*) from public.session_absences where session_id = s),
    'avg_pct', (select round(avg(score_pct), 1) from public.quiz_results where session_id = s),
    'tiers', (
      select coalesce(jsonb_object_agg(tier, n), '{}'::jsonb) from (
        select coalesce(tier_override, tier)::text as tier, count(*) as n
          from public.quiz_results where session_id = s group by 1) t),
    'errors', (
      select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
        select k, count(distinct student_id) as n
          from public.quiz_results, unnest(errors) as k where session_id = s group by k) e),
    'objectives', (
      select coalesce(jsonb_object_agg(objective_key, jsonb_build_object('n', n, 'avg_pct', avg_pct)), '{}'::jsonb) from (
        select objective_key, count(*) as n, round(avg(score_pct), 1) as avg_pct
          from public.objective_scores where session_id = s group by 1) o),
    'items', (
      select coalesce(jsonb_object_agg(i.id, jsonb_build_object('answered', r.answered, 'score_sum', r.score_sum)), '{}'::jsonb)
        from public.items i
        join lateral (
          select count(*) as answered, coalesce(sum(score), 0) as score_sum
            from public.responses where item_id = i.id) r on true
       where i.session_id = s),
    'practice', (
      select jsonb_build_object(
        'mandatory_assigned', count(*) filter (where es.mandatory and not a.optional),
        'mandatory_completed', count(*) filter (where es.mandatory and not a.optional and a.status = 'completed'),
        'optional_assigned', count(*) filter (where a.optional),
        'optional_completed', count(*) filter (where a.optional and a.status = 'completed'),
        'recheck1_passed', (select count(*) from public.rechecks rc join public.assignments a2 on a2.id = rc.assignment_id
                             join public.exercise_sets e2 on e2.id = a2.exercise_set_id
                            where e2.session_id = s and rc.round = 1 and rc.passed),
        'recheck2_passed', (select count(*) from public.rechecks rc join public.assignments a2 on a2.id = rc.assignment_id
                             join public.exercise_sets e2 on e2.id = a2.exercise_set_id
                            where e2.session_id = s and rc.round = 2 and rc.passed),
        'failed_twice', (select count(*) from public.flags where session_id = s and kind = 'recheck_failed'))
        from public.assignments a join public.exercise_sets es on es.id = a.exercise_set_id
       where es.session_id = s)
  );
$$;
revoke execute on function private.quiz_stats(uuid) from public, anon, authenticated;

-- Only the owner of every listed class can close it. Runs in one transaction.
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

  -- Quizzes still open or being prepared have no point once the students are gone.
  update public.sessions set status = 'closed', closed_at = coalesce(closed_at, now())
   where section_id = any (p_sections) and status in ('open', 'ready');

  delete from auth.users u
   using public.students st
   where st.section_id = any (p_sections) and st.auth_user_id = u.id;
  delete from public.students where section_id = any (p_sections);
  get diagnostics n_students = row_count;

  insert into public.year_closures (teacher_id, sections, students, sessions)
  values (me, cardinality(p_sections), n_students, n_sessions);

  return jsonb_build_object('students', n_students, 'sessions', n_sessions);
end;
$$;
revoke execute on function public.close_year(uuid[]) from public, anon;
grant execute on function public.close_year(uuid[]) to authenticated;
