-- Staging / local seed. NEVER run on production.
--
-- Creates one test teacher and a small invented class:
--   * « Démo 6e » level, one unit (3 slides), class « 6e Test » (class code STG6A1, 6 invented students);
--   * quiz A, status ready (not launched): for the quiz editor;
--   * quiz B, status open, every student has answered: close it in the app to get levels,
--     practice sets (needs an Anthropic key or the mock) and the brief.
-- Fixed UUIDs 00000000-0000-4000-8000-0000000000NN so tests can refer to them.
-- Re-running it is safe: it deletes its own rows first.
--
-- The teacher's password is random and shown once in the last result row (run the file with psql or
-- the SQL editor to see it; keep it out of chats and commits).
-- Local stack: applied automatically by `supabase db reset`.
-- Hosted staging: paste in the SQL editor of the STAGING project.

do $$
begin
  -- Refuse to run anywhere that has a real account: staging holds only the seed teacher.
  if exists (select 1 from public.teachers where id not in ('00000000-0000-4000-8000-000000000001')) then
    raise exception 'This database has staff accounts other than the seed teacher: it may be production. Seed refused.';
  end if;
end $$;

create temp table seed_out (teacher_email text, teacher_password text, class_code text);

do $$
declare
  t uuid := '00000000-0000-4000-8000-000000000001';
  course uuid := '00000000-0000-4000-8000-000000000010';
  unit uuid := '00000000-0000-4000-8000-000000000011';
  sec uuid := '00000000-0000-4000-8000-000000000012';
  qa uuid := '00000000-0000-4000-8000-000000000020';
  qb uuid := '00000000-0000-4000-8000-000000000021';
  pw text := encode(extensions.gen_random_bytes(12), 'base64');
  objs jsonb := '[{"key":"o1","label":"Situer la Mésopotamie entre le Tigre et l''Euphrate"},{"key":"o2","label":"Expliquer pourquoi l''écriture apparaît (compter, administrer)"}]';
  errs jsonb := '[{"key":"e_nil","label":"Confond la Mésopotamie avec l''Égypte (le Nil)","short":"Nil / Égypte","objective_key":"o1"},{"key":"e_loisirs","label":"Croit que l''écriture sert d''abord à raconter des histoires","short":"Écriture = récits","objective_key":"o2"},{"key":"e_date","label":"Place l''invention de l''écriture trop tard (vers l''an 0)","short":"Date trop tardive","objective_key":"o2"}]';
  settings jsonb := '{"language":"fr","teacher_language":"fr","difficulty":"standard","item_count":4,"short_items":0,"bank":false}';
  s uuid;
  q uuid;
  i int;
  -- answers of the 6 students to quiz B's 4 items (option index; correct = 0)
  answers int[][] := array[[0,0,0,0],[0,0,0,1],[0,1,0,0],[1,0,2,1],[1,1,0,1],[2,1,1,1]];
begin
  -- Clean up a previous run (cascades through courses → everything).
  delete from public.courses where id = course;
  delete from public.invites where created_by = t or used_by = t;
  delete from auth.users where id = t or email = 'test-teacher@example.invalid';

  -- Bootstrap: an invite needs an existing teacher (FK), and a teacher needs an invite (trigger).
  -- The FK is dropped for the length of this transaction and checked again at the end.
  alter table public.invites drop constraint invites_created_by_fkey;
  insert into public.invites (code, role, created_by, note) values ('SEEDTEST', 'teacher', t, 'seed staging');
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', t, 'authenticated', 'authenticated', 'test-teacher@example.invalid',
          extensions.crypt(pw, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
          '{"invite_code":"SEEDTEST","display_name":"Enseignant test"}', now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), t, t::text, jsonb_build_object('sub', t::text, 'email', 'test-teacher@example.invalid', 'email_verified', true), 'email', now(), now(), now());
  alter table public.invites add constraint invites_created_by_fkey foreign key (created_by) references public.teachers (id) on delete cascade;
  update public.teachers set display_name = 'Enseignant test', language = 'fr' where id = t;
  if not exists (select 1 from public.teachers where id = t and role = 'teacher') then
    raise exception 'The teacher profile was not created (handle_new_user).';
  end if;

  -- Level, unit, slides, class, students.
  insert into public.courses (id, teacher_id, name, grade_level) values (course, t, 'Démo 6e', 6);
  insert into public.units (id, course_id, title, objectives) values (unit, course, 'La Mésopotamie', objs);
  insert into public.slides (unit_id, number, text, notes) values
    (unit, 1, 'La Mésopotamie : le pays entre deux fleuves, le Tigre et l''Euphrate (Irak actuel).', 'Montrer la carte.'),
    (unit, 2, 'Vers 3300 av. J.-C., à Uruk, les scribes inventent l''écriture cunéiforme sur des tablettes d''argile.', null),
    (unit, 3, 'L''écriture sert d''abord à compter : grains, bétail, impôts. Les récits (Gilgamesh) viennent plus tard.', null);
  insert into public.sections (id, course_id, name, class_code, current_unit_id, language) values (sec, course, '6e Test', 'STG6A1', unit, 'fr');
  insert into public.students (id, section_id, first_name, last_initial, login_code) values
    ('00000000-0000-4000-8000-000000000031', sec, 'Alma', 'B', 'soleil11'),
    ('00000000-0000-4000-8000-000000000032', sec, 'Bilal', 'C', 'nuage22'),
    ('00000000-0000-4000-8000-000000000033', sec, 'Chloé', 'D', 'pluie33'),
    ('00000000-0000-4000-8000-000000000034', sec, 'Dario', 'E', 'vent44'),
    ('00000000-0000-4000-8000-000000000035', sec, 'Emma', 'F', 'neige55'),
    ('00000000-0000-4000-8000-000000000036', sec, 'Farid', 'G', 'orage66');

  -- Two quizzes on slides 1–3 with the same 5 questions (4 MCQ, 1 open): A ready (editor), B open (answered).
  foreach s in array array[qa, qb] loop
    insert into public.sessions (id, section_id, unit_id, slide_from, slide_to, join_code, status, duration_seconds, objectives, errors, settings, generation, opened_at)
    values (s, sec, unit, 1, 3, case when s = qa then '910001' else '910002' end, case when s = qa then 'ready'::public.session_status else 'open'::public.session_status end, 300,
            objs, errs, settings, '{"step":"done","seeded":true}', case when s = qb then now() - interval '10 minutes' end);
    insert into public.items (session_id, position, objective_key, type, prompt, options, correct_option, misconceptions, source_slides, checker_passed, explanation) values
      (s, 1, 'o1', 'mcq', 'Entre quels fleuves se trouve la Mésopotamie ?',
       '["Le Tigre et l''Euphrate","Le Nil et le Jourdain","Le Nil seulement","Le Gange et l''Indus"]', 0,
       '[{"option":1,"misconception":"Confond avec l''Égypte","error_key":"e_nil"},{"option":2,"misconception":"Confond avec l''Égypte","error_key":"e_nil"},{"option":3,"misconception":"Autre civilisation","error_key":""}]', '{1}', true,
       'La diapo 1 montre les deux fleuves : le Tigre et l''Euphrate.'),
      (s, 2, 'o2', 'mcq', 'À quoi sert d''abord l''écriture en Mésopotamie ?',
       '["À compter les grains et le bétail","À raconter des légendes","À écrire des poèmes","À envoyer des lettres d''amour"]', 0,
       '[{"option":1,"misconception":"Écriture = récits","error_key":"e_loisirs"},{"option":2,"misconception":"Écriture = récits","error_key":"e_loisirs"},{"option":3,"misconception":"Écriture = récits","error_key":"e_loisirs"}]', '{3}', true,
       'Les premières tablettes sont des comptes (diapo 3).'),
      (s, 3, 'o2', 'mcq', 'Quand l''écriture apparaît-elle à Uruk ?',
       '["Vers 3300 av. J.-C.","Vers l''an 0","Vers 1000 apr. J.-C.","Vers 500 av. J.-C."]', 0,
       '[{"option":1,"misconception":"Date trop tardive","error_key":"e_date"},{"option":2,"misconception":"Date trop tardive","error_key":"e_date"},{"option":3,"misconception":"Date trop tardive","error_key":"e_date"}]', '{2}', true,
       'Diapo 2 : vers 3300 av. J.-C.'),
      (s, 4, 'o1', 'mcq', 'Dans quel pays actuel se trouve l''essentiel de la Mésopotamie ?',
       '["L''Irak","L''Égypte","La Grèce","L''Italie"]', 0,
       '[{"option":1,"misconception":"Confond avec l''Égypte","error_key":"e_nil"},{"option":2,"misconception":"Autre civilisation","error_key":""},{"option":3,"misconception":"Autre civilisation","error_key":""}]', '{1}', true,
       'La diapo 1 situe la Mésopotamie dans l''Irak actuel.');
    -- One open question, graded by the model at close (the teacher can check the grades).
    insert into public.items (session_id, position, objective_key, type, prompt, rubric, misconceptions, source_slides, checker_passed, explanation) values
      (s, 5, 'o2', 'short', 'Pourquoi les premiers scribes ont-ils inventé l''écriture ?',
       '{"expected":"Pour tenir des comptes : noter les grains, le bétail et les échanges.","full_credit":"Mentionne les comptes (grains, bétail, échanges ou impôts).","partial_credit":"Parle de garder une trace sans préciser les comptes."}', '[]', '{3}', true,
       'Les premières tablettes d''Uruk sont des comptes (diapo 3).');
  end loop;

  -- Quiz B: every student submitted.
  for i in 1..6 loop
    insert into public.submissions (session_id, student_id, started_at, submitted_at)
    values (qb, ('00000000-0000-4000-8000-00000000003' || i)::uuid, now() - interval '9 minutes', now() - interval '5 minutes');
    -- MCQ answers are scored when the student submits (graded_by = 'code').
    insert into public.responses (item_id, student_id, answer, score, graded_by)
    select it.id, ('00000000-0000-4000-8000-00000000003' || i)::uuid, jsonb_build_object('choice', answers[i][it.position]),
           (answers[i][it.position] = it.correct_option)::int, 'code'
    from public.items it where it.session_id = qb and it.type = 'mcq';
    -- Open answer, left ungraded (graded_by null) until the teacher closes the quiz.
    insert into public.responses (item_id, student_id, answer)
    select it.id, ('00000000-0000-4000-8000-00000000003' || i)::uuid,
           jsonb_build_object('text', (array[
             'Pour compter les grains et les animaux du temple.',
             'Pour écrire des histoires sur les dieux.',
             'Pour se souvenir de choses.',
             'Pour noter les échanges et les impôts.',
             'Je ne sais pas trop, pour écrire.',
             'Pour compter le bétail.'])[i])
    from public.items it where it.session_id = qb and it.type = 'short';
  end loop;

  insert into seed_out values ('test-teacher@example.invalid', pw, 'STG6A1');
end $$;

select * from seed_out;
