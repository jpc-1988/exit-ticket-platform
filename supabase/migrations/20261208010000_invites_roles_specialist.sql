-- Invite-only accounts, staff roles (teacher / learning specialist), a monthly
-- AI budget per teacher, and the learning specialist's space: classes shared
-- with her, follow-up status and notes per student, accommodations, and an
-- access log.

-- ---------------------------------------------------------------- staff roles and budget
alter table public.teachers
  add column if not exists role text not null default 'teacher' check (role in ('teacher', 'specialist')),
  add column if not exists monthly_ai_budget_usd numeric(8, 2) not null default 30;

-- A teacher edits their name and language, not their role or budget.
revoke update on public.teachers from authenticated;
grant update (display_name, language) on public.teachers to authenticated;

-- ---------------------------------------------------------------- invites
create table public.invites (
  code text primary key check (code ~ '^[A-Z0-9]{8}$'),
  role text not null check (role in ('teacher', 'specialist')),
  created_by uuid not null references public.teachers (id) on delete cascade,
  note text not null default '' check (length(note) <= 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  -- No foreign key: set before the auth user row exists (see check_invite).
  used_by uuid,
  used_at timestamptz
);
alter table public.invites enable row level security;

create or replace function private.is_teacher()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teachers where id = (select auth.uid()) and role = 'teacher');
$$;

create policy invites_teacher on public.invites for all to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()) and (select private.is_teacher()));

-- Every staff sign-up needs a valid, unused invite; the invite sets the role.
-- Students are created by the server and recognised by their synthetic email.
create or replace function private.check_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
begin
  -- Students: created by the server (student-sign-in.ts) with a synthetic email
  -- naming an existing student. GoTrue sets app_metadata only after the insert,
  -- so the email is what identifies them here.
  if new.email like 's-%@students.invalid' then
    if exists (select 1 from public.students where id::text = substring(new.email from 3 for 36)) then
      return new;
    end if;
    raise exception 'invite_required' using errcode = 'P0001';
  end if;
  select * into inv from public.invites
   where code = upper(coalesce(new.raw_user_meta_data ->> 'invite_code', ''))
     and used_by is null and expires_at > now()
   for update;
  if not found then
    raise exception 'invite_required' using errcode = 'P0001';
  end if;
  update public.invites set used_by = new.id, used_at = now() where code = inv.code;
  -- Read by handle_new_user (after insert) to create the staff profile with
  -- its role; GoTrue may rewrite app_metadata later, so pages read the role
  -- from public.teachers, never from the token.
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('staff_role', inv.role, 'invited_by', inv.created_by);
  return new;
end $$;
revoke execute on function private.check_invite() from public, anon, authenticated;

create trigger on_auth_user_check_invite before insert on auth.users
  for each row execute function private.check_invite();

-- ---------------------------------------------------------------- teacher ↔ specialist, shared classes
create table public.teacher_specialists (
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  specialist_id uuid not null references public.teachers (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (teacher_id, specialist_id)
);
alter table public.teacher_specialists enable row level security;
create policy teacher_specialists_read on public.teacher_specialists for select to authenticated
  using (teacher_id = (select auth.uid()) or specialist_id = (select auth.uid()));
create policy teacher_specialists_teacher_delete on public.teacher_specialists for delete to authenticated
  using (teacher_id = (select auth.uid()));

create table public.section_shares (
  section_id uuid not null references public.sections (id) on delete cascade,
  specialist_id uuid not null references public.teachers (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (section_id, specialist_id)
);
alter table public.section_shares enable row level security;

create or replace function private.works_with(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacher_specialists where teacher_id = (select auth.uid()) and specialist_id = s);
$$;

create policy section_shares_teacher on public.section_shares for all to authenticated
  using ((select private.owns_section(section_id)))
  with check ((select private.owns_section(section_id)) and (select private.works_with(specialist_id)));
create policy section_shares_specialist on public.section_shares for select to authenticated
  using (specialist_id = (select auth.uid()));

-- Staff names visible to the people they work with.
create policy teachers_colleagues on public.teachers for select to authenticated
  using (exists (
    select 1 from public.teacher_specialists ts
     where (ts.teacher_id = (select auth.uid()) and ts.specialist_id = teachers.id)
        or (ts.specialist_id = (select auth.uid()) and ts.teacher_id = teachers.id)));

-- ---------------------------------------------------------------- read access for the specialist
create or replace function private.shared_section(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.section_shares where section_id = s and specialist_id = (select auth.uid()));
$$;

create or replace function private.shared_session(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sessions se join public.section_shares sh on sh.section_id = se.section_id
     where se.id = s and sh.specialist_id = (select auth.uid()));
$$;

create or replace function private.shared_student(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.students st join public.section_shares sh on sh.section_id = st.section_id
     where st.id = s and sh.specialist_id = (select auth.uid()));
$$;

create or replace function private.shared_course(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sections se join public.section_shares sh on sh.section_id = se.id
     where se.course_id = c and sh.specialist_id = (select auth.uid()));
$$;

revoke execute on function private.is_teacher(), private.works_with(uuid), private.shared_section(uuid),
  private.shared_session(uuid), private.shared_student(uuid), private.shared_course(uuid) from public, anon;

create policy courses_specialist on public.courses for select to authenticated using ((select private.shared_course(id)));
create policy units_specialist on public.units for select to authenticated using ((select private.shared_course(course_id)));
create policy sections_specialist on public.sections for select to authenticated using ((select private.shared_section(id)));
create policy students_specialist on public.students for select to authenticated using ((select private.shared_section(section_id)));
create policy sessions_specialist on public.sessions for select to authenticated using ((select private.shared_section(section_id)));
create policy absences_specialist on public.session_absences for select to authenticated using ((select private.shared_session(session_id)));
create policy items_specialist on public.items for select to authenticated using ((select private.shared_session(session_id)));
create policy submissions_specialist on public.submissions for select to authenticated using ((select private.shared_session(session_id)));
create policy responses_specialist on public.responses for select to authenticated using ((select private.shared_student(student_id)));
create policy objective_scores_specialist on public.objective_scores for select to authenticated using ((select private.shared_session(session_id)));
create policy quiz_results_specialist on public.quiz_results for select to authenticated using ((select private.shared_session(session_id)));
create policy exercise_sets_specialist on public.exercise_sets for select to authenticated using ((select private.shared_session(session_id)));
create policy assignments_specialist on public.assignments for select to authenticated using ((select private.shared_student(student_id)));
create policy rechecks_specialist on public.rechecks for select to authenticated using ((select private.shared_student(student_id)));
create policy flags_specialist on public.flags for select to authenticated using (student_id is not null and (select private.shared_student(student_id)));

-- ---------------------------------------------------------------- follow-up: status, notes, accommodations
create or replace function private.cares_for(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select private.owns_student(s)) or (select private.shared_student(s));
$$;
revoke execute on function private.cares_for(uuid) from public, anon;

-- One row per student followed by the specialist (or referred by the teacher).
create table public.support_status (
  student_id uuid primary key references public.students (id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'seen', 'following', 'closed')),
  updated_by uuid references public.teachers (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.support_status enable row level security;
create policy support_status_staff on public.support_status for all to authenticated
  using ((select private.cares_for(student_id))) with check ((select private.cares_for(student_id)));

create table public.support_notes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  author_id uuid references public.teachers (id) on delete set null,
  kind text not null default 'note' check (kind in ('note', 'referral')),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.support_notes enable row level security;
create policy support_notes_read on public.support_notes for select to authenticated
  using ((select private.cares_for(student_id)));
create policy support_notes_write on public.support_notes for insert to authenticated
  with check ((select private.cares_for(student_id)) and author_id = (select auth.uid()));
create policy support_notes_delete_own on public.support_notes for delete to authenticated
  using (author_id = (select auth.uid()));
create index support_notes_student on public.support_notes (student_id, created_at desc);

create table public.accommodations (
  student_id uuid primary key references public.students (id) on delete cascade,
  extra_time_pct smallint not null default 0 check (extra_time_pct in (0, 25, 50, 100)),
  read_aloud boolean not null default false,
  plain_language boolean not null default false,
  updated_by uuid references public.teachers (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.accommodations enable row level security;
create policy accommodations_staff on public.accommodations for all to authenticated
  using ((select private.cares_for(student_id))) with check ((select private.cares_for(student_id)));
create policy accommodations_self on public.accommodations for select to authenticated
  using (student_id = (select private.current_student_id()));

-- Who opened which student's record, and when.
create table public.access_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.teachers (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  action text not null,
  at timestamptz not null default now()
);
alter table public.access_log enable row level security;
create policy access_log_insert on public.access_log for insert to authenticated
  with check (actor_id = (select auth.uid()) and (select private.cares_for(student_id)));
create policy access_log_teacher on public.access_log for select to authenticated
  using ((select private.owns_student(student_id)) or actor_id = (select auth.uid()));
create index access_log_student on public.access_log (student_id, at desc);

-- ---------------------------------------------------------------- new staff profiles
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r text := coalesce(new.raw_app_meta_data ->> 'staff_role', 'teacher');
begin
  if new.email like 's-%@students.invalid' then
    return new;  -- a student, not staff
  end if;
  if r in ('teacher', 'specialist') then
    insert into public.teachers (id, display_name, role)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''), r);
    if r = 'specialist' and new.raw_app_meta_data ? 'invited_by' then
      insert into public.teacher_specialists (teacher_id, specialist_id)
      values ((new.raw_app_meta_data ->> 'invited_by')::uuid, new.id)
      on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Only teachers create courses (a specialist reads what is shared with her).
create policy courses_teacher_only on public.courses as restrictive for insert to authenticated
  with check ((select private.is_teacher()));

-- The sign-up form checks a code before creating the account (a clear message
-- instead of a database error). Returns the invite's role, or null.
create or replace function public.invite_role(c text)
returns text language sql stable security definer set search_path = '' as $$
  select role from public.invites where code = upper(c) and used_by is null and expires_at > now();
$$;
revoke execute on function public.invite_role(text) from public;
grant execute on function public.invite_role(text) to anon, authenticated;

-- Student auth users got a staff profile before this fix (app_metadata is set
-- after the insert): remove those rows.
delete from public.teachers t
 using auth.users u
 where u.id = t.id and u.email like 's-%@students.invalid';
