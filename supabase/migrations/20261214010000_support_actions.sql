-- Follow-up actions (research checklist 4.1): when the class teacher or the
-- specialist records what was done for a student (reteach, small group,
-- tutoring referral, family contact, other), it is a support note of kind
-- 'action' with its type. Shared like the other notes (private.cares_for),
-- never sent to the AI, deleted with the student.

alter table public.support_notes drop constraint if exists support_notes_kind_check;
alter table public.support_notes
  add constraint support_notes_kind_check check (kind in ('note', 'referral', 'action'));

alter table public.support_notes
  add column action text check (action in ('reteach', 'small_group', 'tutoring', 'family', 'other'));
alter table public.support_notes
  add constraint support_notes_action_kind check ((kind = 'action') = (action is not null));

comment on column public.support_notes.action is
  'For kind = action: what was done (reteach, small_group, tutoring, family, other).';
