-- The language each teacher works in (interface and AI-written analysis).
alter table public.teachers
  add column if not exists language text not null default 'fr'
  check (language in ('fr', 'en', 'es'));
