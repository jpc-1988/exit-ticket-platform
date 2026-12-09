# Exit Ticket Platform — project rules

AI exit-ticket and differentiation platform for middle-school teachers (grades 6–8).
Full design: `docs/Exit_Ticket_Platform_MVP_Spec.docx`. Read it before changing product behaviour.

## Non-negotiable product rules
- **Teacher-facing AI only.** Students never interact with a model: no chat, no AI-generated text produced live in response to student input. Student-facing feedback is pre-written at generation time.
- **No student names to the model.** AI calls receive pseudonymous IDs only. The name ↔ ID mapping never leaves the database.
- **Formative only.** Nothing feeds a gradebook.
- **No visible comparison between students.** No leaderboards, rankings, podiums or tier names on student screens. Student wording: "Done for today", "Optional practice", "Practice for next class".
- **No teacher review step** before quizzes/exercises go out by default. Quality comes from grounding, an automatic checker pass, and item analysis. Exception, off by default: a class can turn on « Relire les exercices avant envoi » (`sections.review_practice`, for the pilot), see Practice.
- Student-facing content (interface, quizzes, exercises) is in the **class's working language** (`sections.language`, default French). Student UI strings live in `src/lib/i18n/student.ts`; never hard-code student-visible text.
- Teacher-facing text is in the **teacher's language** (`teachers.language`: fr, en, es; switch on the home page). UI strings live in `src/lib/i18n/teacher/` (fr.ts is the source and the type; en.ts and es.ts must match); `requireTeacher()` returns `t` and `lang`. AI text written for the teacher (objectives, error labels, misconceptions, rubrics, checker notes, briefs, follow-up summaries) follows the language snapshotted in `sessions.settings.teacher_language` (or the teacher's current language when they ask for a rewrite).

## Design (calm and focused)
- Tokens in `src/app/globals.css` (direction A « Registre », being rolled out): white page, ink `#0b1f2a`, `wash` `#f3f5f6`, radius scale flattened to 2–4 px; the Tailwind palettes are re-tuned there (neutral = cool greys, blue = the one accent, `blue-700` `#0a4f8a`, green = right, amber = "not yet", red = teacher alerts only). Typeface: Public Sans (self-hosted via `@fontsource-variable/public-sans`), tabular figures on `body`.
- Student screens use `src/components/student-ui.tsx`: one question per screen, segmented progress bar, large `Choice` cards, `Feedback` panel, one `MainButton` at the bottom. Never red on student screens.
- Teacher class page: « Quiz de fin de cours » first, then « À suivre », the brief, the quiz list; students, codes and settings in the side column.

## Structure and settings
- Level (`courses`) → units (shared by the level's classes) and classes (`sections`).
- Settings live on the class: language, thresholds, quiz length, item count, open-question count, difficulty. They are the defaults of each quiz; a quiz snapshots what it used in `sessions.settings`.

## Pedagogy defaults (teacher-configurable per class)
- Tiers per student on the **whole quiz** (2 items per objective are too few to classify a student): passed ≥80%, fragile 50–79%, not understood <50% (`quiz_results`). Unanswered = wrong.
- Objectives frame the quiz and the class report (per-objective success rates in `objective_scores`), not the student's level.
- Each quiz has an error catalogue (`sessions.errors`: key, label, short label for tables, objective), covering short-answer errors too. Every MCQ distractor carries an `error_key`; the short-answer grader assigns one (`responses.error_key`). Same wrong idea across items = same key. Quizzes from before the catalogue fall back to the distractor's text as key (`src/lib/errors.ts`).
- Quiz items must be independent: no item gives away another's answer (prompt rule + checker rule).
- Passed → nothing (spaced review in later quizzes). Not understood → mandatory ~15 min + re-check; flag teacher after 2 failed rounds. Fragile → no generated practice: if they share a mandatory group's error they get that set's round 1 as optional practice (`assignments.optional`, no re-check, no due date); otherwise spaced review only.
- Absent students are never counted as failing.
- Targeted spaced review is a per-quiz option (« Révision ciblée »): 1–3 extra questions on the class's frequent errors from its last 2 closed quizzes (`lib/review.ts` candidates, `lib/ai/review.ts` writer). Items are `is_spaced_review` with `review_of {session_id, error_key}`, added on top of today's items (the form suggests extra time), never counted in the level. They settle earlier errors as fixed / persistent in the student history (`classHistory`).
- Brief for the next class (`lib/brief.ts`, Sonnet, aggregates + slide text, no names): written in `after()` at close (stage "quiz") and again once the exercises' due date has passed (stage "exercises"), claimed via `sessions.brief_claimed_at` (a claim also fails when that stage, or a later one, is already written, so two page loads never write it twice). Students to see are computed by code (`lib/to-see.ts`).

## Engineering
- Next.js (App Router, TypeScript) + Supabase (Postgres, auth, RLS, storage, realtime).
- Anthropic SDK calls happen **only server-side** (`import "server-only"`). Model choice lives in `src/lib/ai/models.ts`.
- MCQ scoring, item analysis and tiering are deterministic code, never a model. Short answers are graded by a model, and the teacher can confirm or change each grade in « Par question » (`setShortAnswerGrade`, `src/lib/grading-check.ts`): `graded_by = 'teacher'`, the model's grade kept in `responses.model_score`, never regraded; levels update on « Recalculer les niveaux »; `/qualite` shows teacher / model agreement (same, AI more generous, AI stricter). Keep that logic in pure modules (`src/lib/scoring-core.ts`, `src/lib/exercises/plan.ts`, `src/lib/exercises/recheck.ts`, `src/lib/item-audit.ts`) with tests in `src/lib/__tests__/` (vitest, `npm test`). CI (`.github/workflows/ci.yml`) runs tsc, eslint and the tests on every push to main and every PR.
- AI outputs are structured JSON validated with zod.
- Every table has row-level security. A student can read only their own data.
- Schema changes go in `supabase/migrations/` as SQL files.
- Never commit secrets; `.env.local` is git-ignored, `.env.example` lists the variables.
- Minimal student data: first name + last initial, no email.

## Auth and data access (see supabase/migrations/)
- Teachers: Supabase Auth email + password. Routes under `/enseignant`.
- Students: class code + personal login code → `src/lib/auth/student-sign-in.ts` creates/uses an auth user with a synthetic email `s-<student id>@students.invalid` and `app_metadata.role = "student"`. Routes under `/eleve`.
- Student sign-in is rate-limited in the database (`private.student_login_failures`, RPC `student_login_attempt` / `_succeeded`, service role only): failed attempts per class code (15 / 15 min, 60 / 24 h) and per HMAC-hashed client IP (60 / 15 min), rows deleted after 24 h. A blocked attempt never checks the codes. The class page shows a block with « Débloquer la connexion » (`unblockStudentLogin`).
- `src/proxy.ts` keeps each role in its own space.
- Students have RLS read access to their own rows only, and **no** access to `items`, `exercise_sets` or `rechecks` (answer keys). Serve that content from the server with `createAdminClient()` after stripping answers.
- `createAdminClient()` (secret key) is server-only and bypasses RLS: use it only for student sign-in, serving stripped content, and the AI pipeline.
- After every migration: run the Supabase security advisor and regenerate `src/lib/supabase/database.types.ts`.

## Staging and tests (`docs/staging.md`)
- Never test on production (`hsvkgjntrvxfjiywursp`). Claude tests on the local Supabase stack (`supabase start`, Docker) with `supabase/seed.sql` and `scripts/anthropic-mock.mjs` in place of the Anthropic API (no cost); Vercel previews use the hosted staging project `exit-ticket-staging` (`gjtcghevgnamrzonjese`): its URL, publishable key and secret key are set for Preview only in Vercel, production's for Production only; previews have no Anthropic key, so AI actions fail there.
- A new migration goes to the local stack first, then staging, then production.
- The seed refuses to run where any other staff account exists. Its teacher's password is random and never goes in a chat or a commit.

## Quiz preparation (`src/lib/ai/prepare.ts`)
- Resumable steps, state in `sessions.generation.prep`, saved after each step: plan (objectives, error catalogue, one slot per item: focus + answer idea) → items written in parallel (2 per call, each writer sees the whole plan, review questions alongside) → checker in parallel (each call sees the whole quiz for independence) → refused items rewritten in parallel → re-check → finish (items, join code, `ready`).
- Never fail on one bad call: each call is retried alone, from the 3rd try with `MODELS.fallback`; a slot that can't be written or fixed is left out (the page says so), unverifiable items stay flagged. Only an impossible plan stops it, and « Reprendre » resumes from that step.
- `prepareQuiz` creates the session and redirects at once; `after()` starts the steps, the quiz page (`PreparationPanel` → `advancePreparation`) drives and shows them. `prep_claimed_at` keeps two requests apart. Plan and writers share system prompt + slides so the lesson is cached once.

## Materials
- PDF decks are stored as page chunks (`materials.metadata.chunks`); the PDF pages are what the AI reads, images included. PPTX decks are parsed in the browser and not stored.
- Google Slides import (`GoogleSlidesImport` → `importGoogleSlides`, `src/lib/google/`): Google Picker + scope `drive.file` only (non-sensitive, covers only the picked file). The browser gets a short-lived token (Google Identity Services); the server action uses it once and never stores or logs it. The server exports the deck to PDF (Drive `files.export`, 10 MB cap, then the file's `exportLinks` on docs.google.com), splits it into the same chunks as a manual PDF, and adds speaker notes and videos from the Slides API. Notes are matched to pages only when the page count equals all slides or the non-skipped ones; otherwise the PDF is kept without notes. Shown only when `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `_API_KEY` and `_APP_ID` are set.
- Video titles: YouTube/Vimeo oEmbed (`src/lib/materials/video-titles.ts`) or the slide's alt text, stored per deck in `materials.metadata.video_titles` and passed to the AI as context. Videos are never watched; without a transcript the AI still asks nothing about their content.
- Google Classroom roster (`classroom-import.tsx`): off unless `NEXT_PUBLIC_GOOGLE_CLASSROOM=on` (sensitive scopes: Google verification or the school admin trusting the client ID). Runs in the browser with `classroom.courses.readonly` + `classroom.rosters.readonly` only (never `classroom.profile.emails`), fills the paste box with first name + last initial, skips students already in the class; the teacher submits through the usual `importStudents`.
- Raw slide text keeps everything pdf.js extracted. Always pass it through `meaningfulText()` (`src/lib/materials/text.ts`) before display or AI context: it drops decorative label lines such as grid/frame letters and numbers.

## Practice (exercises)
- Published as soon as the teacher closes a quiz: `publishExercises` → `syncExercises` (`src/lib/exercises/publish.ts`), a few sets per call, the client loops until done.
- Grouping is deterministic (`src/lib/exercises/plan.ts`): tier × shared error key (≥2 students; main error first, then secondary errors), the rest of a tier in one "plusieurs" group. Teacher overrides (`quiz_results.tier_override`) re-sync assignments; started work is never removed; sets left without students are kept but hidden.
- Teacher follow-up: the class page's « À suivre » lists students to see (two failed re-checks), students who failed the round-1 re-check (round 2 under way, shown at once so the teacher can act before the next lesson), mandatory practice not done (late first) and checker-flagged sets. Each student has a review page (`/enseignant/sessions/[id]/eleves/[studentId]`): quiz answers, practice steps, both re-checks, printable. After two failed re-checks, a teacher-only AI summary (Haiku, answers only, no name) is written in `after()` and stored in `flags.details`.
- A mandatory set holds two rounds, each ending with a 5-MCQ re-check scored in code (pass = 4/5, the quiz's 80 % bar; sets written before Dec 2026 hold 3 and keep 2/3, `recheckPassMark`). Fail round 2 → `flags.recheck_failed`. Optional sets: one round, no re-check.
- Quality loop per set: write → Haiku review → targeted correction (the model returns only replacement passages, up to 2 rounds) → review. Still failing → published anyway with a `bad_exercise` flag shown in the class's "À suivre". Reviewer notes are in the teacher's language. The re-check must test the same idea as the missed quiz questions, be new (not a reworded quiz question) and not harder: writer rule, reviewer rule (it sees every quiz question and the missed ones) and a word-overlap check in code (`src/lib/exercises/overlap.ts`, ≥70 % of content words = copy, fails the review so the correction loop rewrites it).
- Generation log: each set keeps `exercise_sets.generation` (models, `VERCEL_GIT_COMMIT_SHA`, writer inputs, first draft, every review and correction; no student data).
- « Relire avant envoi » (`sections.review_practice`, class settings, off by default): new sets are `held`, their assignments get `release_at = HELD_UNTIL` (year 9999) so students see nothing; the quiz page's practice panel offers « Envoyer » / « Tout envoyer », « Réécrire » (deletes the set, the next publishing pass writes a new one) and « Ne pas envoyer » (`withheld`: assignments deleted, never re-assigned). Rewrite and withhold are logged in `ai_feedback` as `edited` (`regenerated` / `deleted`). Teacher lists and counts only use released assignments.
- Exercise feedback is pre-written and sent with the steps (practice, low stakes); re-check answer keys stay on the server.
- The lesson context is sent with prompt caching (`cacheable()`), so several sets per quiz pay for the slides about once.

## Staff roles and the learning specialist
- Accounts are invite-only: `invites` codes, checked by the BEFORE INSERT trigger `private.check_invite()` on auth.users (student emails `s-<id>@students.invalid` pass). GoTrue sets `app_metadata` after the insert, so the staff role travels as `raw_app_meta_data.staff_role` and pages read it from `teachers.role` (`requireStaff` / `requireTeacher` / `requireSpecialist` in `src/lib/teacher.ts`), never from the JWT. The proxy only separates students from staff.
- A specialist is linked to the teacher who invited her (`teacher_specialists`) and reads only the classes the teacher shares (`section_shares`, toggled in the class page side column), through RLS helpers `private.shared_*`. RLS helper functions must be granted EXECUTE to `authenticated`, or every policy calling them fails.
- Students to follow (`src/lib/support.ts`) come from rules in code, never a model: two failed re-checks, an error that persists, three quizzes in a row under 50 %, ≥2 mandatory sets late, teacher referral. A closed case reappears at the next signal.
- Follow-up (`support_status` set by the specialist, `support_notes` incl. teacher referrals and actions taken: kind `action` with `action` in reteach / small_group / tutoring / family / other, recorded by the teacher or the specialist, `accommodations`) is shared by the class teacher and the specialist (`private.cares_for`), never sent to the AI. Specialist page views go to `access_log`.
- Accommodations in effect: extra time (`deadlineFor(..., extraPct)`, quiz page and `canAnswer`) and a read-aloud button (`ReadAloud`, browser speech synthesis) on quiz and practice screens. `plain_language` exists in the table but is not offered yet.
- Each teacher has a monthly AI cap (`teachers.monthly_ai_budget_usd`, `src/lib/ai/budget.ts`), checked before every AI action.

## Transparency and end of year
- `/transparence` is public (fr/en/es, `src/lib/i18n/transparency.ts`): what the AI does and never does, data kept, who sees what, where it goes, retention. Keep it true to the code when behaviour changes.
- « Clôturer l'année » (`/enseignant/fin-annee`, reminder banner on the home page June–August): `public.close_year(sections)` in one transaction stores anonymous per-quiz statistics in `sessions.archive_stats` (`private.quiz_stats`: counts, averages, tiers, error frequencies, per-item and practice totals incl. re-check attempts, on-time counts and per-set round-1 figures, no student id), closes open quizzes, deletes the classes' students (everything about them cascades) and logs `year_closures`. Quizzes, units and classes stay.
- An archived quiz shows its kept statistics; no brief is written and no practice is offered for it (`briefDue` returns null when `archive_stats` is set).
- Deleting a student row (any path) deletes their auth user (trigger `students_delete_auth_user`).

## Results and AI quality (`/enseignant/cours/[id]/bilan` and `/qualite`, `?classe=` filter)
- Plain counts computed in code (`src/lib/impact.ts`), never a model; live rows, or `archive_stats` once the year is closed. A percentage is shown only from 10 cases, and the page says the figures are descriptive (few students, no control group). The results page prints cleanly for leadership.
- Results: practice → re-check (round 1, round 2, passed after practice, failed twice), errors revisited by spaced review (fixed / persistent, grouped by short label), quiz after quiz per class, participation (answered / expected, mandatory practice done and on time) and AI cost.
- Quality (`src/lib/item-audit.ts`): per question, from ≥8 answers: doubtful key (one wrong answer ≥40 % and more than the key), too easy (≥95 %), too hard (≤20 %), excluded, unverified; options never chosen are a per-quiz count, not a flag (normal in small classes). Per quiz: planned → kept, rewritten (`generation.rewritten_items`, new quizzes), unverified, fallback-model calls, cost. Per practice set: reviewer flag, re-check everyone passes (≥4) or nobody passes (≥3).
- At close, `finalizeSession` turns a doubtful key into a `bad_item` flag (never changes the key); unresolved `bad_item` flags show in the class's « À suivre » under « Questions à vérifier ».

## Teacher feedback on the AI's output (`ai_feedback`, `src/lib/feedback.ts`)
- « Bon » / « Problème » (`FeedbackControl`) next to each AI-written question (quiz editor before close, « Par question » after), practice set, brief point (target `<brief written_at>:<index|acquis>`, so a rewritten brief starts fresh) and error label (« Erreurs fréquentes »). "Problem" needs ≥1 reason from a closed list per kind (`REASONS_BY_KIND`, mirrored in the table's check) and takes an optional comment (≤500). One click verdict per teacher and target; clicking it again removes it.
- Edits in the quiz editor are implicit feedback: `logItemEdit` logs `verdict = 'edited'` with `edit.kind` (manual, regenerated, request, deleted) and the question as it was. Questions the teacher added (`items.teacher_written`) are not AI output and are never logged or judged.
- `snapshot` keeps the text judged, read on the server (never from the browser). No student data in feedback; RLS: the teacher's own rows on quizzes they own; the specialist sees none. Year end keeps it.
- Recorded and shown only (« Signalé par vous » on `/qualite`, counts, no rate): feedback never reaches a prompt. If that changes, put it after the slides (not in the cached prefix) and update `/transparence`.
- « Retirer du score » on a closed quiz's question (`setRemovedFromScore`): sets `excluded` + `teacher_excluded`, re-runs `finalizeSession` (no new grading cost), re-syncs practice and rewrites the brief. Refused for spaced review and for the last scored question (`canRemoveFromScore`). « Remettre dans le score » undoes only teacher removals; item analysis may exclude the question again.

## Question bank (`src/lib/bank-core.ts` rules + tests, `src/lib/bank.ts` loader, `/enseignant/unites/[id]/banque`)
- No copy table: the bank is the `items` of a unit's quizzes, grouped by question text (`groupKey`), so copies (« Copier dans cette classe », reuse) count once with pooled answers (`item_answer_stats` view, security invoker; `archive_stats.items` after year end).
- Reusable (code, never a model): ≥8 answers, no doubtful key (answers or a `bad_item` flag), not too easy (≥95 %) / too hard (≤20 %), not excluded, checker passed, no « Problème » verdict, not spaced review, not hidden (`items.bank_hidden`, set on every copy). Nothing to review by hand.
- Eligible for a new quiz: same student and teacher language, source slides inside today's range, never a question this class had this school year (1 August, or `archive_stats` set); this year's questions of other classes only with « Y compris… » (on by default, JP accepts the answer-sharing risk).
- At preparation (« Banque de questions » in the form, on by default, `sessions.settings.bank`), the plan sees up to 2× item count candidates after the slides (not in the cached prefix) and may keep up to half the quiz (`applyReuse`). Kept questions keep their text, their wrong options are tied to the new catalogue (`adoptBankItem`, earlier errors imported if needed), and still go through the checker; a refused one is rewritten as new. `items.bank_source_id` records provenance; `generation.bank` has offered / reused / estimated writing cost saved.
- Not shared with colleagues (needs the multi-teacher model).
