-- Settings move from the level (courses) to each class (sections).
-- They are the defaults of every quiz in that class; a quiz can override
-- them, and keeps a snapshot of what it used in sessions.settings.

alter table public.sections
  add column passed_threshold smallint not null default 80 check (passed_threshold between 1 and 100),
  add column fragile_threshold smallint not null default 50 check (fragile_threshold between 0 and 99),
  add column quiz_minutes smallint not null default 5 check (quiz_minutes between 1 and 30),
  add column quiz_items smallint not null default 8 check (quiz_items between 3 and 20),
  add column short_items smallint not null default 1 check (short_items between 0 and 5),
  add column difficulty text not null default 'standard' check (difficulty in ('accessible', 'standard', 'exigeant')),
  -- Students' working language: interface, quizzes, exercises (BCP-47 code).
  add column language text not null default 'fr' check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  add constraint sections_thresholds_order check (fragile_threshold < passed_threshold);

update public.sections s
set passed_threshold = c.passed_threshold,
    fragile_threshold = c.fragile_threshold,
    quiz_minutes = c.quiz_minutes,
    quiz_items = c.quiz_items,
    language = c.language
from public.courses c
where c.id = s.course_id;

alter table public.courses
  drop column passed_threshold,
  drop column fragile_threshold,
  drop column quiz_minutes,
  drop column quiz_items,
  drop column language;

-- What a quiz was generated with: language, difficulty, item counts, documents.
alter table public.sessions
  add column settings jsonb not null default '{}'::jsonb;
