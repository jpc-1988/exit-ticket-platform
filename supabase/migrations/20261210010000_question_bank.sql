-- Question bank.
--
-- No copy of questions: the bank is a query over the items of a unit's
-- earlier quizzes (src/lib/bank.ts), grouped by question text so that a
-- question copied or reused in several classes counts once, with the answers
-- of all its copies. Which questions are reusable is decided in code
-- (src/lib/bank-core.ts), never by a model.
--
-- bank_hidden     the teacher hid the question from the bank for good
--                 (« Masquer » in the unit's « Banque »); set on every copy.
-- bank_source_id  the earlier question this one was taken from at
--                 preparation (null for a newly written question).

alter table public.items add column bank_hidden boolean not null default false;
alter table public.items add column bank_source_id uuid references public.items (id) on delete set null;
create index items_bank_source_idx on public.items (bank_source_id) where bank_source_id is not null;

-- Answers per question, without any student id: number answered, sum of
-- scores, and how many chose each of the 4 options. Security invoker, so the
-- caller's row-level security applies: a teacher sees their own quizzes, a
-- specialist the shared ones, a student nothing (no access to items).
create view public.item_answer_stats with (security_invoker = on) as
select
  i.session_id,
  i.id as item_id,
  count(r.item_id)::int as answered,
  coalesce(sum(r.score), 0)::float8 as score_sum,
  array[
    count(*) filter (where r.answer ->> 'choice' = '0'),
    count(*) filter (where r.answer ->> 'choice' = '1'),
    count(*) filter (where r.answer ->> 'choice' = '2'),
    count(*) filter (where r.answer ->> 'choice' = '3')
  ]::int[] as choices
from public.items i
join public.responses r on r.item_id = i.id
group by i.session_id, i.id;

revoke all on public.item_answer_stats from anon, public;
grant select on public.item_answer_stats to authenticated, service_role;
