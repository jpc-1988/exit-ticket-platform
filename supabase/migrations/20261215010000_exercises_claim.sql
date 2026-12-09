-- Practice is written on the server as soon as a quiz closes (after()), and the
-- quiz page or the class page resumes it if that run stops. A claim keeps two
-- runs from writing the same sets at once (each set costs a model call).
alter table public.sessions add column if not exists exercises_claimed_at timestamptz;
