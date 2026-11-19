# Exit Ticket Platform

A teacher-facing AI tool for the end of class. The teacher declares which slides were covered; students take a 5-minute quiz; the platform scores it, assigns targeted practice only to the students who need it, and sends the teacher a one-screen report on how the class did and how to open the next lesson.

Students never interact with an AI. They see a quiz and, when needed, practice exercises.

**Status:** MVP in development (beta, single teacher).

## How it works
1. **Unit setup:** the teacher uploads the unit's slides and materials once.
2. **End of class:** confirm the slide range, optional voice note, launch. Students join with a code.
3. **After class:** per-objective scoring, three outcomes (passed / fragile / not understood), practice grouped by misconception, re-check loop, teacher report.

Design details: [`docs/Exit_Ticket_Platform_MVP_Spec.docx`](docs/Exit_Ticket_Platform_MVP_Spec.docx).

## Stack
Next.js (App Router, TypeScript, Tailwind) · Supabase (Postgres, auth, RLS, realtime, storage) · Claude API (server-side only) · Vercel.

## Local setup
```bash
npm install
cp .env.example .env.local   # fill in Supabase and Anthropic keys
npm run dev
```

## Repository layout
```
src/app/            routes (teacher and student spaces to come)
src/lib/supabase/   browser and server Supabase clients
src/lib/ai/         model configuration and AI pipeline
supabase/migrations SQL schema migrations
docs/               product specification
```

## Privacy
Students are recorded as first name + last initial, with no email. AI calls receive pseudonymous IDs only. Student data is deleted at the end of each school year.
