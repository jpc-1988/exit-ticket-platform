-- Teacher check of the AI's short-answer grades (research checklist 3.1).
-- The teacher can confirm or change the score the model gave an open answer.
-- graded_by = 'teacher' marks a checked answer (finalizeSession never regrades it);
-- model_score keeps the model's score so /qualite can show how often teacher and
-- model agree, and in which direction they differ.

alter table public.responses drop constraint if exists responses_graded_by_check;
alter table public.responses
  add constraint responses_graded_by_check check (graded_by in ('code', 'model', 'teacher'));

alter table public.responses
  add column model_score numeric(4, 3) check (model_score between 0 and 1);

comment on column public.responses.model_score is
  'Score the model gave a short answer, kept when the teacher checks it (graded_by = teacher). Null otherwise.';

-- No policy change: teachers still only read responses through RLS; the
-- server action checks ownership with the teacher's client, then writes with
-- the service role, like the rest of grading.
