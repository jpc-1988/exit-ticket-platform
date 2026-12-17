# Demo account for outside reviewers

One shared teacher login on the production app, with an invented English class, so a reviewer can try the platform in a few minutes without creating anything. Migration `20261217010000_demo_account.sql`.

## What a visitor gets

- Teacher: `demo.teacher@example.com` (password kept out of git; ask JP). Level « Humanities 7 », unit « Lords and peasants » (15-slide English deck), class 7B with 12 invented students.
  - Quiz 1 (slides 1–8) closed: levels, students × errors grid, one mandatory practice set (Liam passed round 1, Ethan round 2, Noah failed twice → « À suivre » with the AI summary, Emma did the optional set), brief for the next class.
  - Quiz 2 (slides 9–13) open, join code `424242`, 8 of 12 students have answered.
- Student: class code `DEMO7B`, personal code `demo` (Sam D.): can take quiz 2 and has quiz 1's mandatory practice to do.
- A visitor can also prepare a new quiz from the unit's slides or from their own deck: real AI, real cost, under the cap below.

## Safeguards

| Risk | What stops it |
| --- | --- |
| Seeing real classes | Ordinary RLS; nothing in the migration widens it. `scripts/demo-isolation-check.mjs` signs in as the demo login and checks that every row it can read is its own. |
| Minting real teacher accounts | `invites` policy refuses inserts from an `is_demo` teacher; the invite form is hidden. |
| One visitor locking the others out | Trigger `demo_lock_credentials` on `auth.users` ignores password / email changes made through the auth API for the demo login. |
| AI spending | `teachers.monthly_ai_budget_usd` = $5 + the cost of the pre-built quizzes (≈ $0.35). Deleting quizzes or the class no longer gives spending back: their cost moves to `ai_spend_carry` (true for every teacher). |
| Visitors deleting or editing the class | `private.demo_reset_all()` every night at 08:00 UTC (pg_cron job `demo-reset`): deletes everything the demo login owns and restores the snapshot, timestamps moved forward by the time since capture. Deck files of the snapshot cannot be deleted by the demo login. |
| Free plan pausing the project over a break | `.github/workflows/keepalive.yml` calls `/api/keepalive` (one anonymous read) every 3 days. |

The banner on every teacher page tells visitors the account is shared, the students are invented, and when it resets.

## Operating it

- Reset now: `select private.demo_reset_all();` in the SQL editor.
- Change the cap: `update private.demo_meta set base_budget_usd = 10;` then reset (the reset writes `monthly_ai_budget_usd`).
- Change the password (the reset restores the hash kept in the snapshot, so change both): `update auth.users set encrypted_password = extensions.crypt('<new>', extensions.gen_salt('bf')) where id = 'dddddddd-0000-4000-8000-000000000001'; update private.demo_meta set profile = profile || jsonb_build_object('password', (select encrypted_password from auth.users where id = teacher_id));`
- Change the content: edit the class as the demo teacher, then `select private.demo_capture('dddddddd-0000-4000-8000-000000000001', 5);` makes the current state the new snapshot.
- Turn it off: `select cron.unschedule('demo-reset'); delete from auth.users where id = 'dddddddd-0000-4000-8000-000000000001';` (cascades to everything).
- After a migration that adds a NOT NULL column without default to a snapshot table, re-capture: the restore fills missing keys with NULL.

## Setting it up on a database

1. Apply the migration.
2. Run `2-create-demo-account.sql` (project files `demo-account/`, not in git: it holds the password and the snapshot). It calls `private.demo_create_teacher`, loads the snapshot and resets once.
3. `node scripts/demo-upload-deck.mjs <url> <publishable key> demo.teacher@example.com <password> <dir of deck-chunks>` uploads the deck files as the demo teacher.
4. `node scripts/demo-isolation-check.mjs <url> <publishable key> demo.teacher@example.com <password> --probe-writes` must end with « All checks passed ».

The snapshot was built on the local stack with the real API (two quiz preparations, practice, brief, follow-up summary: $0.35).
