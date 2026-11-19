-- No more generated optional sets: a fragile student who shares a
-- mandatory group's error gets round 1 of that set as optional practice.
alter table public.assignments add column optional boolean not null default false;

-- Teacher-facing follow-up of a student who failed both re-checks: which
-- assignment, and the AI summary of where they keep struggling (flags are
-- teacher-only under RLS; students never read this).
alter table public.flags add column assignment_id uuid references public.assignments (id) on delete cascade;
alter table public.flags add column details jsonb;
create index on public.flags (assignment_id);
