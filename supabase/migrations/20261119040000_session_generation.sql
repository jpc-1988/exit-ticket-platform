-- Quiz generation bookkeeping on sessions.
alter table public.sessions
  -- Lesson objectives the quiz measures: [{ "key": "o1", "label": "..." }]
  add column objectives jsonb not null default '[]'::jsonb,
  -- Why generation failed, shown to the teacher.
  add column error text,
  -- Models, token usage, timings, checker results. For cost tracking and evaluation.
  add column generation jsonb not null default '{}'::jsonb;

-- Explanations shown to students after they answer (pre-written at generation time).
alter table public.items
  add column explanation text,
  add column checker_note text;
