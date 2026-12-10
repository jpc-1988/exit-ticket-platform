# Exit Ticket Platform

An AI tool for middle-school teachers that works for the teacher, never in place of the student's thinking.

At the end of a lesson, students take a short quiz written from the teacher's own slides. The platform finds who has understood and which misconceptions remain, gives struggling students practice aimed at their specific error, and gives the teacher a brief on what to re-teach next lesson. Students never talk to an AI.

Demo video (4 min, captions, no sound; invented class and students): [docs/demo/exit-ticket-demo-en.mp4](docs/demo/exit-ticket-demo-en.mp4).

Designed and built by Jean-Philippe Chemineau, Humanities teacher (grades 6–8) at Washington International School, Washington, DC. Not yet used with students: a classroom pilot is planned for January 2027.

## Why

Tutoring is one of the best-evidenced ways to help students learn, and AI promises to bring it to every student. But when students turn to a chatbot, it often does the thinking for them, and the effort learning needs disappears. This project takes the opposite approach: the AI does the work a teacher has no time for (writing a fair quiz, diagnosing errors across a class, writing targeted practice), while students keep doing their own reasoning.

## How a lesson runs

1. **Setup, once per unit.** The teacher uploads the unit's slide deck (PDF, so the AI reads maps and images too) and any supporting documents.
2. **End of class.** The teacher picks the slides covered today. In about 1–2 minutes the platform prepares a quiz (multiple choice and open questions, 5–10 minutes), with an optional targeted review of errors from earlier lessons. Students join with a code on their own device.
3. **Results.** Scoring is automatic. Each student gets a level on the whole quiz (acquired, fragile, not acquired), and the class report shows success by objective and the most frequent errors.
4. **Practice.** Students who have not acquired the lesson get about 15 minutes of practice aimed at their main error, then a short re-check. A student who fails two rounds is flagged to the teacher, with a summary of where they are stuck to prepare a one-to-one.
5. **Next lesson.** The teacher gets a brief: what to re-teach first, why, and a 5-minute opening activity, exportable as slides (PDF or PowerPoint).

## Design principles

- **Teacher-facing AI only.** Students never interact with a model. Every question, hint and piece of feedback they see was written and checked before they started.
- **No student names to the model.** AI calls receive pseudonymous IDs only. Students are recorded as first name and last initial, with no email.
- **Deterministic decisions.** Scoring, levels, groups and item analysis are plain code, not AI. The teacher can override any student's level, and the practice follows.
- **Formative only.** Nothing feeds a gradebook. Students never see rankings, levels or comparisons. A wrong answer is shown in amber with "not yet" wording, never red.
- **Grounded and checked, with no review step required.** Questions come from the teacher's slides. Each quiz has a catalogue of common errors, and every wrong option maps to one. A second model checks every question for accuracy, grounding, independence (no question gives away another) and answers guessable from their form. Refused questions are rewritten, and anything still failing is removed or flagged to the teacher.
- **Calm interface.** One question per screen for students, a plain open typeface with aligned figures (Public Sans), and a teacher page ordered by what needs attention now.
- **Languages.** Students work in their class's language (French, English, Spanish and others). The teacher interface and everything the AI writes for the teacher are in French, English or Spanish.

## How the AI is used

| Task | Model | Notes |
|---|---|---|
| Quiz plan and questions | Claude Sonnet | Plan first, then questions written in parallel; the slides are cached so they are paid for about once |
| Question checking | Claude Haiku | Each call sees the whole quiz, to catch questions that give each other away |
| Practice sets | Claude Sonnet, checked by Haiku | Feedback for every wrong option is pre-written |
| Short-answer grading | Claude Haiku | Assigns a score and an error from the quiz's catalogue |
| Next-lesson brief, follow-up summaries | Sonnet / Haiku | Class aggregates and answers only, never names |

All AI outputs are structured JSON validated with zod. Quiz preparation runs as resumable steps: a failed call is retried on its own, then with a stronger model, and a cut connection resumes where it stopped. Measured on real lessons, a 10-question quiz on 5–15 slides takes about 1.5–2 minutes and $0.30–0.60 in API costs.

## Stack

Next.js (App Router, TypeScript, Tailwind) · Supabase (Postgres with row-level security on every table, auth, realtime, storage) · Anthropic Claude API, server-side only · Vercel.

## Repository layout

```
src/app/enseignant/   teacher space: units, classes, quiz preparation, results, follow-up
src/app/eleve/        student space: join, quiz, practice
src/app/projection/   screens for the classroom projector
src/lib/ai/           AI pipeline: quiz preparation, checking, practice, edits
src/lib/              scoring, grouping, review history, briefs (deterministic code)
src/lib/i18n/         student and teacher dictionaries
supabase/migrations/  SQL schema and row-level security policies
CLAUDE.md             product and engineering rules the code follows
docs/                 original product specification
```

## Local setup

```bash
npm install
cp .env.example .env.local   # Supabase URL and keys, Anthropic API key
npm run dev
```

Apply the SQL files in `supabase/migrations/` to your Supabase project in order.

## Status

Beta, tested end to end with test accounts only; no real students yet (pilot planned for January 2027). Not yet open to other schools. Accounts are invite-only; a learning specialist can follow the classes a teacher shares with her; at year end the teacher deletes all student data and keeps only anonymous class statistics. How the AI and the data are used is explained on the public page `/transparence`. Each level has a results page (practice and re-checks, errors revisited later, quiz-by-quiz trend, participation, AI cost) and an AI-quality audit computed from students' answers. Student sign-in has a durable per-class rate limit; scoring, tiering, practice grouping and re-checks are covered by automated tests (`npm test`) run in CI. Planned next: Google imports, teacher feedback on AI output, a question bank and a demo class for colleagues.
