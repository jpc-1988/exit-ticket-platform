-- Targeted spaced review: a review item re-tests an error of an earlier quiz
-- of the class ({ session_id, error_key }). This link is what lets a
-- student's history say whether an error was fixed.
alter table public.items add column review_of jsonb;

-- Brief for the next class (teacher-only, like the rest of sessions):
-- written at close from the quiz, rewritten once the exercises are due.
alter table public.sessions add column brief jsonb;
alter table public.sessions add column brief_stage text check (brief_stage in ('quiz', 'exercises'));
alter table public.sessions add column brief_claimed_at timestamptz;
