-- Default quiz: 5 minutes, 6 questions (5 multiple choice + 1 open) instead of 8.
-- The form's time estimate is now 40 s per multiple-choice question and 90 s per open one:
-- 5 × 40 + 90 = 290 s, inside 5 minutes. With 8 questions (30 s each) students who read
-- slowly ran out of time, and unanswered questions count as wrong.
alter table public.sections alter column quiz_items set default 6;

-- Classes still on the untouched old defaults (5 min, 8 questions, 1 open) move to the new one.
-- A class whose teacher changed any of these keeps its settings.
update public.sections
   set quiz_items = 6
 where quiz_minutes = 5 and quiz_items = 8 and short_items = 1;
