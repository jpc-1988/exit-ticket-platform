-- Targeted practice, published as soon as a quiz is closed.

alter table public.sessions
  -- Deadline of mandatory practice: start of the next class, chosen at closing.
  add column due_at timestamptz,
  add column exercises_status text check (exercises_status in ('pending', 'generating', 'done', 'failed')),
  add column exercises_error text;

-- One set per (objective, tier, misconception group). A mandatory set holds
-- two rounds (exercise + 3-question re-check each), generated together so a
-- student who fails the first re-check never waits for a model.
alter table public.exercise_sets
  add column group_key text not null default 'général',
  add column misconceptions text[] not null default '{}',
  add column checker_note text;

create unique index exercise_sets_group on public.exercise_sets (session_id, objective_key, tier, group_key);

-- Progress through an assignment: current round and step answers.
alter table public.assignments
  add column round smallint not null default 1 check (round between 1 and 2),
  add column started_at timestamptz;
