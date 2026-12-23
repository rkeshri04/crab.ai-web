-- =============================================================================
-- Marked moments: times in a recording the user wants to find again
-- (see docs/plans/better-transcription-implementation.md, Phase 5)
-- =============================================================================
-- A table of its own, not a column of chunks: chunk text goes to the AI, the
-- word filter and the search index, and none of them should see marks.
--
-- Backward compatible with the deployed app: nothing reads or writes it yet.
-- =============================================================================

create table public.recording_marks (
  recording_id uuid not null references public.recordings(id) on delete cascade,
  at_seconds integer not null,
  created_at timestamptz not null default now(),
  -- Sending a mark again changes nothing, and two in one second are one.
  primary key (recording_id, at_seconds),
  -- A recording lasts at most 24 hours, as for recordings.duration.
  constraint recording_marks_at_seconds check (at_seconds between 0 and 86400)
);

alter table public.recording_marks enable row level security;
revoke all on public.recording_marks from public, anon, authenticated;
-- No update: a mark is added or removed.
grant select, delete on public.recording_marks to authenticated;
grant insert (recording_id, at_seconds) on public.recording_marks to authenticated;

create policy "Users can view marks of their recordings"
on public.recording_marks for select to authenticated
using (exists (select 1 from public.recordings r
               where r.id = recording_marks.recording_id and r.user_id = (select auth.uid())));

create policy "Users can mark their recordings"
on public.recording_marks for insert to authenticated
with check (exists (select 1 from public.recordings r
                    where r.id = recording_marks.recording_id and r.user_id = (select auth.uid())));

create policy "Users can remove marks of their recordings"
on public.recording_marks for delete to authenticated
using (exists (select 1 from public.recordings r
               where r.id = recording_marks.recording_id and r.user_id = (select auth.uid())));
