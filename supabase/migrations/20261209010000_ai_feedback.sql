-- Teacher feedback on the AI's output.
--
-- One click on a question, a practice set, a brief point or an error label
-- says whether it is good or wrong (with reasons from a closed list and an
-- optional comment). Edits in the quiz editor are logged as implicit
-- feedback ("edited"). Recorded and shown on the AI-quality page only: never
-- sent to a model, never shown to students, no student data in it.
--
-- `snapshot` keeps the text the teacher judged (question prompt, set title,
-- brief point, error label), so the record still reads after the target is
-- rewritten or deleted.

create table public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  target_kind text not null check (target_kind in ('item', 'exercise_set', 'brief', 'error_label')),
  -- item id, exercise set id, "<brief written_at>:<point index | acquis>", error key
  target_id text not null check (length(target_id) between 1 and 200),
  verdict text not null check (verdict in ('good', 'wrong', 'edited')),
  reasons text[] not null default '{}' check (
    reasons <@ array['wrong_fact', 'ambiguous', 'gives_away', 'too_easy', 'too_hard', 'off_lesson',
                     'language_level', 'off_target', 'not_useful', 'other']::text[]
  ),
  comment text check (length(comment) <= 500),
  -- For "edited": what the teacher did (manual, regenerated, request, deleted) and any instruction.
  edit jsonb,
  snapshot text not null default '' check (length(snapshot) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (verdict = 'wrong' or reasons = '{}'),
  check ((verdict = 'edited') = (edit is not null))
);

-- One click verdict per teacher and target; edits are a log (any number).
create unique index ai_feedback_one_verdict
  on public.ai_feedback (teacher_id, session_id, target_kind, target_id)
  where verdict <> 'edited';
create index ai_feedback_session_idx on public.ai_feedback (session_id);
create index ai_feedback_teacher_idx on public.ai_feedback (teacher_id, created_at desc);

alter table public.ai_feedback enable row level security;

-- The teacher's own rows only, on quizzes they own. The specialist sees none.
create policy ai_feedback_teacher on public.ai_feedback for all to authenticated
  using (teacher_id = (select auth.uid()))
  with check (teacher_id = (select auth.uid()) and private.owns_session(session_id));

grant select, insert, update, delete on public.ai_feedback to authenticated;

-- Items: who wrote it (an item the teacher added is not AI output), and
-- whether the teacher took it out of the score (« Retirer du score »), which
-- the teacher can undo; item analysis exclusions stay as they were.
alter table public.items add column teacher_written boolean not null default false;
alter table public.items add column teacher_excluded boolean not null default false;
