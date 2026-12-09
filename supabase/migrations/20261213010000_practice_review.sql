-- Practice quality (research checklist 2.4, 2.5).
--
-- 1. Generation log: each practice set keeps how it was written (models, code
--    version, the writer's inputs, first draft, every review and correction),
--    to audit errors afterwards. Teacher-facing data only: no student id, no name.
-- 2. « Relire avant envoi »: a class setting. When it is on, a new set waits
--    for the teacher (held): its assignments are created with a far release
--    date, so students see nothing (RLS and pages already require
--    release_at <= now()). The teacher sends it, regenerates it, or withholds
--    it (its unreleased assignments are deleted and it is never re-assigned).

alter table public.sections
  add column review_practice boolean not null default false;
comment on column public.sections.review_practice is
  'Relire avant envoi: new practice sets wait for the teacher before students see them.';

alter table public.exercise_sets
  add column generation jsonb,
  add column held boolean not null default false,
  add column withheld boolean not null default false;
comment on column public.exercise_sets.generation is
  'How the set was written: models, commit, writer inputs, first draft, reviews, corrections (no student data).';
comment on column public.exercise_sets.held is 'Waiting for the teacher (Relire avant envoi): assignments not released yet.';
comment on column public.exercise_sets.withheld is 'The teacher chose not to send this set: no assignments, never re-assigned.';

-- No policy change: teachers read exercise_sets through existing RLS; sending,
-- withholding and regenerating go through server actions that check ownership
-- with the teacher's client, then write with the service role. Students still
-- have no access to exercise_sets.
