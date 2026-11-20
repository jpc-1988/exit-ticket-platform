-- Quiz preparation runs as resumable steps (state in sessions.generation.prep).
-- A claim keeps two requests from advancing the same preparation at once.
alter table public.sessions add column if not exists prep_claimed_at timestamptz;
