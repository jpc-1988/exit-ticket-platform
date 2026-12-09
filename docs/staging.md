# Staging and local testing

Production (`hsvkgjntrvxfjiywursp`) will hold real students from January 2027. Tests never write there.

| Where | Database | AI | Used for |
| --- | --- | --- | --- |
| Local stack (dev machine or a Claude cloud session) | `supabase start` (Docker) | `scripts/anthropic-mock.mjs` (no cost) or a real key | Claude's end-to-end tests, development |
| Vercel previews (every branch / PR) | Hosted staging project `exit-ticket-staging` (`gjtcghevgnamrzonjese`, us-east-2, Free plan) | Preview `ANTHROPIC_API_KEY` if set, otherwise AI actions fail | JP clicking through a PR |
| Production (`main`) | `hsvkgjntrvxfjiywursp` | Production key | Real classes |

## Local stack

Needs Docker and the Supabase CLI (`npx supabase`).

```bash
npx supabase start -x studio,imgproxy,vector,logflare,edge-runtime,supavisor,realtime,mailpit
# applies every migration, then supabase/seed.sql
PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -f supabase/seed.sql   # re-seed, shows the teacher's password
```

`.env.local` for the local stack (the keys are the CLI's fixed local demo keys, printed by `supabase start`; not secrets):

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY from supabase start>
SUPABASE_SECRET_KEY=<SECRET_KEY from supabase start>
ANTHROPIC_API_KEY=mock
ANTHROPIC_BASE_URL=http://127.0.0.1:4010
```

Then `node scripts/anthropic-mock.mjs &` and `npm run dev`. If the shell already exports `ANTHROPIC_BASE_URL` (Claude cloud sessions do), start the app with `ANTHROPIC_BASE_URL=http://127.0.0.1:4010 npm run dev`: a shell variable wins over `.env.local`.

The mock returns schema-shaped placeholder text (« Texte de test N »). It exercises every code path (logging, claims, publishing, costs) but says nothing about the quality of the AI's output.

## Seed (`supabase/seed.sql`)

Teacher `test-teacher@example.invalid` (random password, shown once), level « Démo 6e », unit « La Mésopotamie » (3 slides), class « 6e Test » (code `STG6A1`, 6 invented students), quiz A ready (editor), quiz B open with every student's answers (close it to get levels, practice and the brief). Fixed UUIDs `00000000-0000-4000-8000-0000000000NN`. It refuses to run if the database has any other staff account, so it cannot run on production. Re-running it resets its own rows.

The first teacher needs an invite and an invite needs a teacher: the seed drops the `invites.created_by` foreign key for the length of its transaction and adds it back.

## Hosted staging project

Set up once: paste `scripts/staging-sql.sh` output (every migration, then the seed) in the staging project's SQL editor. After each new migration: run that migration in staging first, then production.

The Free plan pauses a project after 7 days without activity; restore it from the dashboard (data kept 90 days).

## Vercel previews → staging

In Vercel, Settings → Environment Variables:

1. On the production entries of `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`, untick Preview.
2. Add the same three names for Preview only, with the staging values (URL `https://gjtcghevgnamrzonjese.supabase.co`, the staging publishable key, a staging secret key from its API Keys page).
3. Optional: `ANTHROPIC_API_KEY` for Preview, from a separate Anthropic workspace with a low monthly spend limit, so a preview can never spend the production budget.

Leave the branch field empty when adding a Preview variable (a per-branch copy overrides the general one for that branch). Change all three Supabase variables together: a preview with staging's URL and production's secret key fails, and the reverse would write to production.
