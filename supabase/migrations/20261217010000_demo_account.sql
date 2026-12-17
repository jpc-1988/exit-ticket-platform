-- Demo account for reviewers (docs/demo-account.md).
--
-- A teacher marked `is_demo` shares one login with outside visitors, on the
-- production database. What that changes:
--   * it cannot create invites (a shared login must not mint real accounts);
--   * its password and email cannot be changed through the auth API (one
--     visitor cannot lock the others out);
--   * its AI spending keeps counting when quizzes are deleted (true for every
--     teacher: deleting a class used to give its cost back to the budget);
--   * its content is a snapshot (private.demo_snapshot), restored every night
--     at 08:00 UTC by pg_cron, timestamps moved forward so "closed 2 days ago"
--     stays true. Deck files of the snapshot cannot be deleted by the demo login.
-- Isolation from other teachers is the ordinary RLS: nothing here widens it.

-- ---------------------------------------------------------------- flag
alter table public.teachers add column if not exists is_demo boolean not null default false;
-- authenticated keeps UPDATE on (display_name, language) only: is_demo is not theirs to change.

create or replace function private.is_demo()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select is_demo from public.teachers where id = (select auth.uid())), false);
$$;
grant execute on function private.is_demo() to authenticated;

-- ---------------------------------------------------------------- no invites from the demo login
drop policy if exists invites_teacher on public.invites;
create policy invites_teacher on public.invites for all to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()) and (select private.is_teacher()) and not (select private.is_demo()));

-- ---------------------------------------------------------------- password and email locked
-- GoTrue connects as supabase_auth_admin (session_user: current_user is the
-- function owner inside a security definer function); the nightly reset and the
-- SQL editor run as postgres and may still set them.
create or replace function private.demo_lock_credentials()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if session_user = 'supabase_auth_admin' and exists (select 1 from public.teachers where id = old.id and is_demo) then
    new.encrypted_password := old.encrypted_password;
    new.email := old.email;
    new.email_change := old.email_change;
    new.email_change_token_new := old.email_change_token_new;
    new.email_change_token_current := old.email_change_token_current;
    new.phone := old.phone;
    new.phone_change := old.phone_change;
  end if;
  return new;
end $$;
revoke execute on function private.demo_lock_credentials() from public, anon, authenticated;
drop trigger if exists demo_lock_credentials on auth.users;
create trigger demo_lock_credentials before update on auth.users
  for each row execute function private.demo_lock_credentials();

-- ---------------------------------------------------------------- snapshot of the demo content
create table if not exists private.demo_meta (
  teacher_id uuid primary key references public.teachers (id) on delete cascade,
  captured_at timestamptz not null,
  base_budget_usd numeric(8, 2) not null default 5,
  seed_cost_usd numeric(10, 4) not null default 0,
  seed_sessions uuid[] not null default '{}',
  storage_objects text[] not null default '{}',  -- "materials/<path>" kept from deletion
  profile jsonb not null default '{}'            -- display_name, language, password hash, email
);
create table if not exists private.demo_snapshot (
  teacher_id uuid not null references private.demo_meta (teacher_id) on delete cascade,
  position smallint not null,
  tbl text not null,
  rows jsonb not null default '[]',
  primary key (teacher_id, tbl)
);
alter table private.demo_meta enable row level security;
alter table private.demo_snapshot enable row level security;
revoke all on private.demo_meta, private.demo_snapshot from public, anon, authenticated;

-- ---------------------------------------------------------------- AI spending of deleted quizzes
-- monthlyBudget() sums the cost recorded on this month's quizzes; a deleted
-- quiz now leaves its cost here, in the month the quiz was created.
create table if not exists public.ai_spend_carry (
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  month date not null,
  usd numeric(10, 4) not null default 0,
  primary key (teacher_id, month)
);
alter table public.ai_spend_carry enable row level security;
drop policy if exists ai_spend_carry_self on public.ai_spend_carry;
create policy ai_spend_carry_self on public.ai_spend_carry for select to authenticated
  using (teacher_id = (select auth.uid()));
grant select on public.ai_spend_carry to authenticated;

-- Same sum as sessionCostUsd() in src/lib/ai/budget.ts.
create or replace function private.session_cost_usd(g jsonb, b jsonb)
returns numeric language sql immutable set search_path = '' as $$
  select coalesce((g ->> 'cost_usd')::numeric, 0)
       + coalesce((g ->> 'edits_cost_usd')::numeric, 0)
       + coalesce((g #>> '{finalize,cost_usd}')::numeric, 0)
       + coalesce((g ->> 'exercises_cost_usd')::numeric, 0)
       + coalesce((b ->> 'cost_total_usd')::numeric, (b ->> 'cost_usd')::numeric, 0);
$$;

-- Quizzes restored by the demo reset are not counted again at the next reset.
create or replace function private.is_demo_seed_session(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.demo_meta m where p = any (m.seed_sessions));
$$;

create or replace function private.carry_spend(p_teacher uuid, p_sessions uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_teacher is null or not exists (select 1 from public.teachers where id = p_teacher) then return; end if;
  insert into public.ai_spend_carry (teacher_id, month, usd)
  select p_teacher, date_trunc('month', s.created_at at time zone 'UTC')::date, sum(private.session_cost_usd(s.generation, s.brief))
    from public.sessions s
   where s.id = any (p_sessions) and not private.is_demo_seed_session(s.id)
   group by 2
  having sum(private.session_cost_usd(s.generation, s.brief)) > 0
  on conflict (teacher_id, month) do update set usd = public.ai_spend_carry.usd + excluded.usd;
end $$;

-- Each delete path counts once: a cascade deletes the parent row first, so
-- the child's trigger no longer finds it and leaves the counting to the parent.
create or replace function private.carry_spend_course()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.carry_spend(old.teacher_id, array(
    select s.id from public.sessions s join public.sections c on c.id = s.section_id where c.course_id = old.id));
  return old;
end $$;

create or replace function private.carry_spend_section()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.carry_spend((select teacher_id from public.courses where id = old.course_id),
    array(select id from public.sessions where section_id = old.id));
  return old;
end $$;

create or replace function private.carry_spend_session()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.carry_spend((select c.teacher_id from public.sections s join public.courses c on c.id = s.course_id where s.id = old.section_id),
    array[old.id]);
  return old;
end $$;
drop trigger if exists carry_spend on public.courses;
create trigger carry_spend before delete on public.courses for each row execute function private.carry_spend_course();
drop trigger if exists carry_spend on public.sections;
create trigger carry_spend before delete on public.sections for each row execute function private.carry_spend_section();
drop trigger if exists carry_spend on public.sessions;
create trigger carry_spend before delete on public.sessions for each row execute function private.carry_spend_session();
revoke execute on function private.carry_spend_course(), private.carry_spend_section(), private.carry_spend_session(),
  private.carry_spend(uuid, uuid[]), private.is_demo_seed_session(uuid), private.session_cost_usd(jsonb, jsonb)
  from public, anon, authenticated;

-- Deck files of the snapshot stay: the demo login may delete its deck in the app, the reset brings the row back.
create or replace function private.demo_protected_object(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.demo_meta m where (p_bucket || '/' || p_name) = any (m.storage_objects));
$$;
grant execute on function private.demo_protected_object(text, text) to authenticated;
drop policy if exists demo_keep_objects_delete on storage.objects;
create policy demo_keep_objects_delete on storage.objects as restrictive for delete to authenticated
  using (not private.demo_protected_object(bucket_id, name));
drop policy if exists demo_keep_objects_update on storage.objects;
create policy demo_keep_objects_update on storage.objects as restrictive for update to authenticated
  using (not private.demo_protected_object(bucket_id, name));

-- Tables of a teacher's content, in insert order, with the rows that belong to them.
create or replace function private.demo_rows(p_teacher uuid, p_tbl text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  courses uuid[] := array(select id from public.courses where teacher_id = p_teacher);
  units uuid[] := array(select id from public.units where course_id = any (courses));
  secs uuid[] := array(select id from public.sections where course_id = any (courses));
  quizzes uuid[] := array(select id from public.sessions where section_id = any (secs));
  studs uuid[] := array(select id from public.students where section_id = any (secs));
  r jsonb;
begin
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]'') from public.%I t where %s', p_tbl,
    case p_tbl
      when 'courses' then 't.id = any ($1)'
      when 'units' then 't.id = any ($2)'
      when 'materials' then 't.unit_id = any ($2)'
      when 'slides' then 't.unit_id = any ($2)'
      when 'sections' then 't.id = any ($3)'
      when 'students' then 't.id = any ($5)'
      when 'sessions' then 't.id = any ($4)'
      when 'responses' then 't.item_id in (select id from public.items where session_id = any ($4))'
      when 'assignments' then 't.exercise_set_id in (select id from public.exercise_sets where session_id = any ($4))'
      when 'rechecks' then 't.assignment_id in (select a.id from public.assignments a join public.exercise_sets e on e.id = a.exercise_set_id where e.session_id = any ($4))'
      when 'flags' then 't.teacher_id = $6'
      when 'reports' then 't.section_id = any ($3)'
      when 'support_status' then 't.student_id = any ($5)'
      when 'support_notes' then 't.student_id = any ($5)'
      when 'accommodations' then 't.student_id = any ($5)'
      else 't.session_id = any ($4)'  -- session_absences, items, submissions, objective_scores, quiz_results, exercise_sets, ai_feedback
    end)
    into r using courses, units, secs, quizzes, studs, p_teacher;
  return r;
end $$;

create or replace function private.demo_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['courses', 'units', 'materials', 'slides', 'sections', 'students', 'sessions', 'session_absences', 'items',
               'submissions', 'responses', 'objective_scores', 'quiz_results', 'exercise_sets', 'assignments', 'rechecks',
               'flags', 'reports', 'ai_feedback', 'support_status', 'support_notes', 'accommodations'];
$$;

-- Take the demo teacher's current content as the state every reset returns to.
-- Run as postgres (SQL editor), never from the app.
create or replace function private.demo_capture(p_teacher uuid, p_base_budget_usd numeric default 5)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t_name text;
  i int := 0;
  out jsonb := '{}'::jsonb;
  n int;
begin
  if not exists (select 1 from public.teachers where id = p_teacher and is_demo) then
    raise exception 'Not a demo teacher: %', p_teacher;
  end if;
  insert into private.demo_meta (teacher_id, captured_at, base_budget_usd)
  values (p_teacher, now(), p_base_budget_usd)
  on conflict (teacher_id) do update set captured_at = now(), base_budget_usd = excluded.base_budget_usd;
  update private.demo_meta m set
    seed_sessions = array(select s.id from public.sessions s join public.sections c on c.id = s.section_id join public.courses k on k.id = c.course_id where k.teacher_id = p_teacher),
    seed_cost_usd = coalesce((select sum(private.session_cost_usd(s.generation, s.brief)) from public.sessions s join public.sections c on c.id = s.section_id join public.courses k on k.id = c.course_id where k.teacher_id = p_teacher), 0),
    storage_objects = array(select o.bucket_id || '/' || o.name from storage.objects o where o.bucket_id = 'materials' and (storage.foldername(o.name))[1] = p_teacher::text),
    profile = (select jsonb_build_object('display_name', t.display_name, 'language', t.language, 'email', u.email, 'password', u.encrypted_password)
                 from public.teachers t join auth.users u on u.id = t.id where t.id = p_teacher)
  where m.teacher_id = p_teacher;
  delete from private.demo_snapshot where teacher_id = p_teacher;
  foreach t_name in array private.demo_tables() loop
    i := i + 1;
    insert into private.demo_snapshot (teacher_id, position, tbl, rows) values (p_teacher, i, t_name, private.demo_rows(p_teacher, t_name));
    select jsonb_array_length(s.rows) into n from private.demo_snapshot s where s.teacher_id = p_teacher and s.tbl = t_name;
    out := out || jsonb_build_object(t_name, n);
  end loop;
  return out;
end $$;

-- Every timestamptz field of a table's rows moved by `shift` (dates past year 9000,
-- such as held practice's release_at, stay as they are).
create or replace function private.demo_shift(p_tbl text, p_rows jsonb, p_shift interval)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  col text;
begin
  for col in select column_name from information_schema.columns
              where table_schema = 'public' and table_name = p_tbl and data_type = 'timestamp with time zone' loop
    select coalesce(jsonb_agg(case
             when r ->> col is null or (r ->> col)::timestamptz > '9000-01-01' then r
             else jsonb_set(r, array[col], to_jsonb((r ->> col)::timestamptz + p_shift)) end), '[]')
      into p_rows from jsonb_array_elements(p_rows) r;
  end loop;
  return p_rows;
end $$;

-- Put the demo teacher back to the snapshot: delete everything, restore the rows.
create or replace function private.demo_reset(p_teacher uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m private.demo_meta;
  snap record;
  shift interval;
  v_rows jsonb;
  out jsonb := '{}'::jsonb;
  v_code text;
begin
  select * into m from private.demo_meta where teacher_id = p_teacher;
  if not found then raise exception 'No demo snapshot for %', p_teacher; end if;
  shift := date_trunc('minute', now() - m.captured_at);

  -- What visitors made or changed (their AI spending moves to ai_spend_carry on the way).
  delete from public.courses where teacher_id = p_teacher;   -- cascades to everything; students' auth users go too
  delete from public.flags where teacher_id = p_teacher;
  delete from public.invites where created_by = p_teacher and used_by is null;
  delete from public.year_closures where teacher_id = p_teacher;
  delete from public.teacher_specialists where teacher_id = p_teacher;

  update public.teachers set
    display_name = coalesce(m.profile ->> 'display_name', display_name),
    language = coalesce(m.profile ->> 'language', language),
    monthly_ai_budget_usd = m.base_budget_usd + m.seed_cost_usd
  where id = p_teacher;
  update auth.users set
    encrypted_password = coalesce(m.profile ->> 'password', encrypted_password),
    email = coalesce(m.profile ->> 'email', email)
  where id = p_teacher;

  for snap in select tbl, s.rows from private.demo_snapshot s where s.teacher_id = p_teacher order by position loop
    v_rows := private.demo_shift(snap.tbl, snap.rows, shift);
    if snap.tbl = 'students' then
      v_rows := (select coalesce(jsonb_agg(r || '{"auth_user_id": null}'), '[]') from jsonb_array_elements(v_rows) r);
    elsif snap.tbl = 'sessions' then
      -- A live join code taken meanwhile by another class's quiz: draw a free one.
      v_rows := (select coalesce(jsonb_agg(case
                 when r ->> 'status' in ('ready', 'open') and exists (
                   select 1 from public.sessions x where x.join_code = r ->> 'join_code' and x.status in ('ready', 'open'))
                 then jsonb_set(r, '{join_code}', to_jsonb((select c from (select lpad((floor(random() * 1000000))::int::text, 6, '0') c from generate_series(1, 50)) g
                   where not exists (select 1 from public.sessions x where x.join_code = g.c and x.status in ('ready', 'open')) limit 1)))
                 else r end), '[]') from jsonb_array_elements(v_rows) r);
    end if;
    execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I, $1)', snap.tbl, snap.tbl) using v_rows;
    out := out || jsonb_build_object(snap.tbl, jsonb_array_length(v_rows));
  end loop;

  -- Mistyped codes by earlier visitors must not keep the class locked.
  for v_code in select s.class_code from public.sections s join public.courses c on c.id = s.course_id where c.teacher_id = p_teacher loop
    delete from private.student_login_failures f where f.class_code = v_code;
  end loop;
  return out || jsonb_build_object('shifted_by', shift::text);
end $$;

create or replace function private.demo_reset_all()
returns void language plpgsql security definer set search_path = '' as $$
declare
  t uuid;
begin
  for t in select teacher_id from private.demo_meta loop
    perform private.demo_reset(t);
  end loop;
end $$;
revoke execute on function private.demo_rows(uuid, text), private.demo_capture(uuid, numeric), private.demo_shift(text, jsonb, interval),
  private.demo_reset(uuid), private.demo_reset_all() from public, anon, authenticated;

-- ---------------------------------------------------------------- the demo teacher account
-- Creates (or re-creates) the demo login. The invite it needs is issued in the
-- name of the oldest real teacher. Run as postgres, then sign in and build the class.
create or replace function private.demo_create_teacher(p_id uuid, p_email text, p_password text, p_name text, p_language text default 'en')
returns void language plpgsql security definer set search_path = '' as $$
declare
  inviter uuid := (select id from public.teachers where role = 'teacher' and not is_demo order by created_at limit 1);
  v_code text := upper(substr(md5(random()::text), 1, 8));
begin
  if inviter is null then raise exception 'No teacher to issue the invite'; end if;
  if exists (select 1 from auth.users where id = p_id) then raise exception 'User % already exists', p_id; end if;
  insert into public.invites (code, role, created_by, note) values (v_code, 'teacher', inviter, 'demo account');
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', lower(p_email),
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
          jsonb_build_object('invite_code', v_code, 'display_name', p_name), now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), p_id, p_id::text, jsonb_build_object('sub', p_id::text, 'email', lower(p_email), 'email_verified', true), 'email', now(), now(), now());
  update public.teachers set is_demo = true, language = p_language, display_name = p_name, monthly_ai_budget_usd = 5 where id = p_id;
end $$;
revoke execute on function private.demo_create_teacher(uuid, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- nightly reset
create extension if not exists pg_cron;
select cron.unschedule('demo-reset') where exists (select 1 from cron.job where jobname = 'demo-reset');
select cron.schedule('demo-reset', '0 8 * * *', 'select private.demo_reset_all()');
