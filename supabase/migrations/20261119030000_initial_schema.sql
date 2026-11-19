-- Initial schema for the Exit Ticket Platform (spec §7).
--
-- Access model
--   Teachers: Supabase Auth (email + password). Full access to their own
--             course tree through row-level security.
--   Students: Supabase Auth user with a synthetic email (no name in it),
--             signed in server-side from class code + personal login code.
--             Students get read access to their own rows only. Quiz and
--             exercise content (which contains answer keys) is never readable
--             by students directly: the server strips answers and serves it.
--   AI pipeline: runs server-side with the service role (bypasses RLS) and
--             only ever sees students.id, never names.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- enums
create type public.material_kind as enum ('slides', 'reading', 'worksheet', 'rubric', 'transcript', 'other');
create type public.session_status as enum ('draft', 'generating', 'ready', 'open', 'closed', 'failed');
create type public.item_type as enum ('mcq', 'short');
create type public.tier as enum ('passed', 'fragile', 'not_understood');
create type public.assignment_status as enum ('assigned', 'in_progress', 'completed');
create type public.flag_kind as enum ('bad_item', 'missing_mandatory', 'recheck_failed');
create type public.report_kind as enum ('daily', 'weekly');

-- ---------------------------------------------------------------- helpers
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------- teachers & content
create table public.teachers (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  name text not null,
  grade_level smallint check (grade_level between 1 and 12),
  language text not null default 'fr',
  -- Teacher-configurable defaults (spec §4.4)
  passed_threshold smallint not null default 80 check (passed_threshold between 1 and 100),
  fragile_threshold smallint not null default 50 check (fragile_threshold between 0 and 99),
  quiz_minutes smallint not null default 5 check (quiz_minutes between 1 and 30),
  quiz_items smallint not null default 8 check (quiz_items between 3 and 20),
  reading_level text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (fragile_threshold < passed_threshold)
);

create table public.units (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  title text not null,
  position smallint not null default 0,
  -- [{ "key": "obj1", "label": "..." }]  generated at upload, editable
  objectives jsonb not null default '[]'::jsonb,
  summary text,                       -- cached unit summary used as AI context
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units (id) on delete cascade,
  kind public.material_kind not null,
  title text not null,
  storage_path text,                  -- object in the private "materials" bucket
  extracted_text text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.slides (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units (id) on delete cascade,
  material_id uuid references public.materials (id) on delete cascade,
  number integer not null check (number > 0),
  text text,
  notes text,
  image_path text,
  video_urls text[] not null default '{}',
  video_transcript text,              -- pasted or transcribed (spec §4.1)
  unique (unit_id, number)
);

-- ---------------------------------------------------------------- sections & students
create table public.sections (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  name text not null,
  class_code text not null unique check (class_code ~ '^[A-Z0-9]{6}$'),
  current_unit_id uuid references public.units (id) on delete set null,
  last_slide_covered integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),   -- the pseudonymous ID sent to AI
  section_id uuid not null references public.sections (id) on delete cascade,
  auth_user_id uuid unique references auth.users (id) on delete set null,
  first_name text not null check (length(first_name) between 1 and 50),
  last_initial text not null default '' check (length(last_initial) <= 2),
  login_code text not null check (length(login_code) between 4 and 32),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (section_id, login_code)
);

-- ---------------------------------------------------------------- quiz sessions
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  slide_from integer not null check (slide_from > 0),
  slide_to integer not null,
  voice_note text,
  join_code text check (join_code ~ '^[0-9]{6}$'),
  status public.session_status not null default 'draft',
  duration_seconds integer not null default 300,
  is_fallback boolean not null default false,
  opened_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  check (slide_to >= slide_from)
);
-- A join code is unique among sessions students can still join.
create unique index sessions_live_join_code on public.sessions (join_code)
  where status in ('ready', 'open');

create table public.session_absences (
  session_id uuid not null references public.sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  primary key (session_id, student_id)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  position smallint not null,
  objective_key text not null,
  type public.item_type not null,
  prompt text not null,
  options jsonb,                      -- mcq: ["...", "..."]
  correct_option smallint,            -- mcq answer key (never sent to students)
  rubric jsonb,                       -- short answer rubric
  misconceptions jsonb not null default '{}'::jsonb,  -- option index -> misconception
  source_slides integer[] not null default '{}',
  is_spaced_review boolean not null default false,
  checker_passed boolean,
  excluded boolean not null default false,  -- item analysis or teacher flag
  exclusion_reason text,
  unique (session_id, position),
  check (type <> 'mcq' or (options is not null and correct_option is not null))
);

create table public.submissions (
  session_id uuid not null references public.sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  primary key (session_id, student_id)
);

create table public.responses (
  item_id uuid not null references public.items (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  answer jsonb not null,              -- autosaved via upsert
  score numeric(4, 3) check (score between 0 and 1),
  graded_by text check (graded_by in ('code', 'model')),
  updated_at timestamptz not null default now(),
  primary key (item_id, student_id)
);

create table public.objective_scores (
  session_id uuid not null references public.sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  objective_key text not null,
  score_pct numeric(5, 2) not null check (score_pct between 0 and 100),
  tier public.tier not null,
  tier_override public.tier,          -- teacher moved the student
  misconception_group text,
  created_at timestamptz not null default now(),
  primary key (session_id, student_id, objective_key)
);

-- ---------------------------------------------------------------- practice
create table public.exercise_sets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  objective_key text not null,
  tier public.tier not null check (tier <> 'passed'),
  misconception_group text,
  round smallint not null default 1 check (round between 1 and 2),
  mandatory boolean not null,
  minutes smallint not null,
  content jsonb not null,             -- exercises + answer keys + feedback
  checker_passed boolean,
  created_at timestamptz not null default now()
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  exercise_set_id uuid not null references public.exercise_sets (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  status public.assignment_status not null default 'assigned',
  due_at timestamptz,
  release_at timestamptz not null default now(),
  answers jsonb,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (exercise_set_id, student_id)
);

create table public.rechecks (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  round smallint not null check (round between 1 and 2),
  items jsonb not null,               -- 3 items with answer keys
  answers jsonb,
  score_pct numeric(5, 2),
  passed boolean,
  created_at timestamptz not null default now(),
  unique (assignment_id, round)
);

-- ---------------------------------------------------------------- teacher outputs
create table public.flags (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  kind public.flag_kind not null,
  session_id uuid references public.sessions (id) on delete cascade,
  item_id uuid references public.items (id) on delete cascade,
  student_id uuid references public.students (id) on delete cascade,
  note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  session_id uuid references public.sessions (id) on delete cascade,
  kind public.report_kind not null,
  content jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- indexes (foreign keys)
create index on public.courses (teacher_id);
create index on public.units (course_id);
create index on public.materials (unit_id);
create index on public.slides (material_id);
create index on public.sections (course_id);
create index on public.sections (current_unit_id);
create index on public.students (section_id);
create index on public.sessions (section_id);
create index on public.sessions (unit_id);
create index on public.session_absences (student_id);
create index on public.submissions (student_id);
create index on public.responses (student_id);
create index on public.objective_scores (student_id);
create index on public.exercise_sets (session_id);
create index on public.assignments (student_id);
create index on public.rechecks (assignment_id);
create index on public.rechecks (student_id);
create index on public.flags (teacher_id);
create index on public.flags (session_id);
create index on public.flags (item_id);
create index on public.flags (student_id);
create index on public.reports (section_id);
create index on public.reports (session_id);

create trigger courses_updated_at before update on public.courses
  for each row execute function public.set_updated_at();
create trigger units_updated_at before update on public.units
  for each row execute function public.set_updated_at();
create trigger responses_updated_at before update on public.responses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- auth hooks
-- Every new auth user is a teacher unless created server-side as a student
-- (app_metadata.role = 'student'). Public sign-ups should be disabled in the
-- dashboard once the teacher account exists.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'role', 'teacher') = 'teacher' then
    insert into public.teachers (id, display_name)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- RLS helpers
-- Security definer, in a schema not exposed through the API.
create schema if not exists private;

create or replace function private.owns_course(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.courses where id = c and teacher_id = (select auth.uid()));
$$;

create or replace function private.owns_unit(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.units un join public.courses c on c.id = un.course_id
    where un.id = u and c.teacher_id = (select auth.uid()));
$$;

create or replace function private.owns_section(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sections se join public.courses c on c.id = se.course_id
    where se.id = s and c.teacher_id = (select auth.uid()));
$$;

create or replace function private.owns_session(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sessions ss
    join public.sections se on se.id = ss.section_id
    join public.courses c on c.id = se.course_id
    where ss.id = s and c.teacher_id = (select auth.uid()));
$$;

create or replace function private.owns_student(st uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.students s
    join public.sections se on se.id = s.section_id
    join public.courses c on c.id = se.course_id
    where s.id = st and c.teacher_id = (select auth.uid()));
$$;

create or replace function private.current_student_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.students where auth_user_id = (select auth.uid()) and active;
$$;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------- RLS
alter table public.teachers enable row level security;
alter table public.courses enable row level security;
alter table public.units enable row level security;
alter table public.materials enable row level security;
alter table public.slides enable row level security;
alter table public.sections enable row level security;
alter table public.students enable row level security;
alter table public.sessions enable row level security;
alter table public.session_absences enable row level security;
alter table public.items enable row level security;
alter table public.submissions enable row level security;
alter table public.responses enable row level security;
alter table public.objective_scores enable row level security;
alter table public.exercise_sets enable row level security;
alter table public.assignments enable row level security;
alter table public.rechecks enable row level security;
alter table public.flags enable row level security;
alter table public.reports enable row level security;

-- Teachers: own profile.
create policy teachers_self_select on public.teachers for select to authenticated
  using (id = (select auth.uid()));
create policy teachers_self_update on public.teachers for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Teachers: full access to their own tree.
create policy courses_teacher on public.courses for all to authenticated
  using (teacher_id = (select auth.uid())) with check (teacher_id = (select auth.uid()));
create policy units_teacher on public.units for all to authenticated
  using ((select private.owns_course(course_id))) with check ((select private.owns_course(course_id)));
create policy materials_teacher on public.materials for all to authenticated
  using ((select private.owns_unit(unit_id))) with check ((select private.owns_unit(unit_id)));
create policy slides_teacher on public.slides for all to authenticated
  using ((select private.owns_unit(unit_id))) with check ((select private.owns_unit(unit_id)));
create policy sections_teacher on public.sections for all to authenticated
  using ((select private.owns_course(course_id))) with check ((select private.owns_course(course_id)));
create policy students_teacher on public.students for all to authenticated
  using ((select private.owns_section(section_id))) with check ((select private.owns_section(section_id)));
create policy sessions_teacher on public.sessions for all to authenticated
  using ((select private.owns_section(section_id))) with check ((select private.owns_section(section_id)));
create policy absences_teacher on public.session_absences for all to authenticated
  using ((select private.owns_session(session_id))) with check ((select private.owns_session(session_id)));
create policy items_teacher on public.items for all to authenticated
  using ((select private.owns_session(session_id))) with check ((select private.owns_session(session_id)));
create policy submissions_teacher on public.submissions for select to authenticated
  using ((select private.owns_session(session_id)));
create policy responses_teacher on public.responses for select to authenticated
  using ((select private.owns_student(student_id)));
create policy objective_scores_teacher on public.objective_scores for all to authenticated
  using ((select private.owns_session(session_id))) with check ((select private.owns_session(session_id)));
create policy exercise_sets_teacher on public.exercise_sets for select to authenticated
  using ((select private.owns_session(session_id)));
create policy assignments_teacher on public.assignments for all to authenticated
  using ((select private.owns_student(student_id))) with check ((select private.owns_student(student_id)));
create policy rechecks_teacher on public.rechecks for select to authenticated
  using ((select private.owns_student(student_id)));
create policy flags_teacher on public.flags for all to authenticated
  using (teacher_id = (select auth.uid())) with check (teacher_id = (select auth.uid()));
create policy reports_teacher on public.reports for select to authenticated
  using ((select private.owns_section(section_id)));

-- Students: their own rows only. No access to items, exercise_sets or rechecks
-- (answer keys); the server serves that content with answers stripped.
create policy students_self on public.students for select to authenticated
  using (auth_user_id = (select auth.uid()));
create policy submissions_self on public.submissions for select to authenticated
  using (student_id = (select private.current_student_id()));
create policy responses_self on public.responses for select to authenticated
  using (student_id = (select private.current_student_id()));
create policy assignments_self on public.assignments for select to authenticated
  using (student_id = (select private.current_student_id()) and release_at <= now());

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public)
values ('materials', 'materials', false)
on conflict (id) do nothing;

-- Objects are stored under "<teacher_id>/...".
create policy materials_objects_teacher on storage.objects for all to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
