-- Tiers are decided on the student's whole quiz, not per objective: with
-- 2 items per objective a single miss flipped a level. Objectives remain the
-- frame of the quiz and of the class report; practice targets each
-- student's errors, keyed by a catalogue written with the quiz.

-- Error catalogue of a quiz: [{ key, label, objective_key }]. Each MCQ
-- distractor's misconception carries an error_key from it; short answers
-- get one from the grader.
alter table public.sessions add column errors jsonb not null default '[]'::jsonb;

-- Error the grader found in a short answer (key from sessions.errors).
alter table public.responses add column error_key text;

-- One row per student who took the quiz: global score and level.
create table public.quiz_results (
  session_id uuid not null references public.sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  score_pct numeric(5, 2) not null check (score_pct between 0 and 100),
  correct numeric(5, 2) not null,
  total smallint not null,
  tier public.tier not null,
  tier_override public.tier,
  -- This student's error keys, most frequent first (primary error = errors[1]).
  errors text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (session_id, student_id)
);
create index on public.quiz_results (student_id);

alter table public.quiz_results enable row level security;
-- Teacher only. Students never see levels.
create policy quiz_results_teacher on public.quiz_results for all to authenticated
  using ((select private.owns_session(session_id))) with check ((select private.owns_session(session_id)));
