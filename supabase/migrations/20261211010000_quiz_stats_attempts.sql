-- Year-end statistics: keep re-check attempts, not only passes, plus on-time
-- counts and per-practice-set figures, so the results and quality pages show
-- the same rates after « Clôturer l'année » as before it.
-- New keys (older archives lack them; the app falls back to the old estimate):
--   practice.recheck1_attempted / recheck2_attempted  re-checks answered, mandatory assignments
--   practice.mandatory_due / mandatory_on_time         same rule as the live page, "now" = archive time
--   sets: { <exercise_set_id>: { students, r1_attempted, r1_passed } }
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
        'mandatory_due', count(*) filter (where es.mandatory and not a.optional and a.due_at is not null
                                            and (a.status = 'completed' or a.due_at < now())),
        'mandatory_on_time', count(*) filter (where es.mandatory and not a.optional and a.due_at is not null
                                                and a.status = 'completed' and a.completed_at <= a.due_at),
        'optional_assigned', count(*) filter (where a.optional),
        'optional_completed', count(*) filter (where a.optional and a.status = 'completed'),
        'recheck1_passed', (select count(*) from public.rechecks rc join public.assignments a2 on a2.id = rc.assignment_id
                             join public.exercise_sets e2 on e2.id = a2.exercise_set_id
                            where e2.session_id = s and rc.round = 1 and rc.passed),
        'recheck2_passed', (select count(*) from public.rechecks rc join public.assignments a2 on a2.id = rc.assignment_id
                             join public.exercise_sets e2 on e2.id = a2.exercise_set_id
                            where e2.session_id = s and rc.round = 2 and rc.passed),
        'recheck1_attempted', (select count(*) from public.rechecks rc join public.assignments a2 on a2.id = rc.assignment_id
                                join public.exercise_sets e2 on e2.id = a2.exercise_set_id
                               where e2.session_id = s and e2.mandatory and not a2.optional
                                 and rc.round = 1 and rc.passed is not null),
        'recheck2_attempted', (select count(*) from public.rechecks rc join public.assignments a2 on a2.id = rc.assignment_id
                                join public.exercise_sets e2 on e2.id = a2.exercise_set_id
                               where e2.session_id = s and e2.mandatory and not a2.optional
                                 and rc.round = 2 and rc.passed is not null),
        'failed_twice', (select count(*) from public.flags where session_id = s and kind = 'recheck_failed'))
        from public.assignments a join public.exercise_sets es on es.id = a.exercise_set_id
       where es.session_id = s),
    'sets', (
      select coalesce(jsonb_object_agg(es.id, jsonb_build_object(
               'students', x.students, 'r1_attempted', x.r1_attempted, 'r1_passed', x.r1_passed)), '{}'::jsonb)
        from public.exercise_sets es
        join lateral (
          select count(*) as students,
                 count(rc.id) filter (where rc.passed is not null) as r1_attempted,
                 count(rc.id) filter (where rc.passed) as r1_passed
            from public.assignments a
            left join public.rechecks rc on rc.assignment_id = a.id and rc.round = 1
           where a.exercise_set_id = es.id and (not es.mandatory or not a.optional)) x on true
       where es.session_id = s)
  );
$$;
revoke execute on function private.quiz_stats(uuid) from public, anon, authenticated;
