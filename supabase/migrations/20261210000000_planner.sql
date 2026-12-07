-- =============================================================================
-- Planner (see docs/plans/usage-limits-and-planner-implementation.md, Phase 3)
-- =============================================================================
-- Exams, quizzes, assignments and class preparation, either found in a lecture
-- by a scan or added by the user, with the exam hints and which transcripts have
-- been scanned.
--
-- A scan stores model output without a click, so it can only add suggestions and
-- proposals. It never confirms, changes or deletes what the user has touched.
--
-- Backward compatible with the deployed app: nothing existing changes, except
-- that deleting a recording now also tidies its Planner rows. Runs in a single
-- transaction.
--
-- Errors the app maps to messages:
--   P0002  no such recording or proposal: not the caller's, gone, or in Trash
--   PL001  the recording isn't saved yet
--   PL002  this version of the transcript has already been scanned
--   PL003  the recording is being scanned
--   QU001, QU002  as for every counted use (see the usage limits)
--   22023  malformed input
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- due_date and due_time have no time zone: "Friday 5 pm" means the clock where
-- the class is.
-- Its references are checked at commit. While an account is deleted, its folders
-- and recordings go one after the other, each updating these rows, which would
-- fail an immediate check against whatever has already gone.
create table public.planner_items (
  id uuid not null default gen_random_uuid() primary key,
  user_id uuid not null default auth.uid()
    references auth.users(id) on delete cascade deferrable initially deferred,
  type text not null,
  title text not null,
  due_date date,
  due_time time,
  -- What the lecturer said about when, also when it gave no date.
  date_words text,
  notes text,
  -- The course of a manual item. A found item's course is its recording's
  -- folder; this keeps it once that recording is deleted.
  folder_id uuid references public.folders(id) on delete set null deferrable initially deferred,
  recording_id uuid references public.recordings(id) on delete set null deferrable initially deferred,
  quote text,
  -- What the user adds is confirmed; only a scan writes 'suggested'.
  status text not null default 'confirmed',
  done_at timestamptz,
  -- A different date a later scan heard, waiting for the user:
  -- { due_date, due_time, date_words, quote, recording_id }.
  proposed jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint planner_items_type check (type in ('exam', 'quiz', 'assignment', 'prep')),
  constraint planner_items_status check (status in ('suggested', 'confirmed', 'dismissed')),
  constraint planner_items_title_length check (char_length(title) between 1 and 200),
  constraint planner_items_date_words_length check (char_length(date_words) <= 200),
  constraint planner_items_notes_length check (char_length(notes) <= 2000),
  constraint planner_items_quote_length check (char_length(quote) <= 500),
  constraint planner_items_time_needs_date check (due_time is null or due_date is not null),
  constraint planner_items_proposed check (
    proposed is null or (
      jsonb_typeof(proposed) = 'object'
      and proposed ? 'due_date'
      and coalesce(char_length(proposed ->> 'date_words'), 0) <= 200
      and coalesce(char_length(proposed ->> 'quote'), 0) <= 500
    )
  )
);

create index idx_planner_items_due on public.planner_items (user_id, due_date);
create index idx_planner_items_recording on public.planner_items (recording_id) where recording_id is not null;
create index idx_planner_items_folder on public.planner_items (folder_id) where folder_id is not null;

create trigger update_planner_items_updated_at
before update on public.planner_items
for each row execute function public.update_updated_at_column();

-- What a lecturer said an exam will contain. Belongs to the lecture.
create table public.planner_hints (
  id uuid not null default gen_random_uuid() primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  recording_id uuid not null references public.recordings(id) on delete cascade,
  text text not null,
  quote text not null,
  created_at timestamptz not null default now(),
  constraint planner_hints_text_length check (char_length(text) between 1 and 300),
  constraint planner_hints_quote_length check (char_length(quote) between 1 and 500)
);

create index idx_planner_hints_user on public.planner_hints (user_id);
create index idx_planner_hints_recording on public.planner_hints (recording_id);

-- One row per recording that is being or has been scanned. No row means "not
-- checked yet".
create table public.planner_scans (
  recording_id uuid primary key references public.recordings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Of the transcript the scan read, so the same text isn't scanned twice.
  text_hash text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index idx_planner_scans_user on public.planner_scans (user_id);


-- ---------------------------------------------------------------------------
-- 2. Access
--    Supabase grants everything on new tables to the API roles, so start from
--    nothing. Users can't write recording_id, quote, date_words or proposed:
--    only the functions below do.
-- ---------------------------------------------------------------------------
alter table public.planner_items enable row level security;
alter table public.planner_hints enable row level security;
alter table public.planner_scans enable row level security;

revoke all on public.planner_items, public.planner_hints, public.planner_scans from public, anon, authenticated;

grant select, delete on public.planner_items to authenticated;
grant insert (id, user_id, type, title, due_date, due_time, notes, folder_id) on public.planner_items to authenticated;
grant update (type, title, due_date, due_time, notes, folder_id, status, done_at) on public.planner_items to authenticated;
grant select, delete on public.planner_hints to authenticated;
grant select on public.planner_scans to authenticated;

create policy "Users can view their own planner items"
on public.planner_items for select to authenticated
using (user_id = (select auth.uid()));

create policy "Users can add their own planner items"
on public.planner_items for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (planner_items.folder_id is null or private.is_own_folder(planner_items.folder_id))
);

create policy "Users can edit their own planner items"
on public.planner_items for update to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and (planner_items.folder_id is null or private.is_own_folder(planner_items.folder_id))
);

create policy "Users can delete their own planner items"
on public.planner_items for delete to authenticated
using (user_id = (select auth.uid()));

create policy "Users can view their own planner hints"
on public.planner_hints for select to authenticated
using (user_id = (select auth.uid()));

create policy "Users can delete their own planner hints"
on public.planner_hints for delete to authenticated
using (user_id = (select auth.uid()));

create policy "Users can view their own planner scans"
on public.planner_scans for select to authenticated
using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------
-- 3. Editing a suggestion confirms it
--    Here rather than in the app, because a rescan replaces suggestions: an
--    edit must never be left looking like one.
-- ---------------------------------------------------------------------------
create or replace function private.confirm_edited_planner_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.status := 'confirmed';
  return new;
end $$;

revoke execute on function private.confirm_edited_planner_item() from public, anon, authenticated;

create trigger confirm_edited_planner_item
before update of type, title, due_date, due_time, notes, folder_id, done_at on public.planner_items
for each row
when (
  old.status = 'suggested' and new.status = 'suggested'
  and (old.type, old.title, old.due_date, old.due_time, old.notes, old.folder_id, old.done_at)
      is distinct from
      (new.type, new.title, new.due_date, new.due_time, new.notes, new.folder_id, new.done_at)
)
execute function private.confirm_edited_planner_item();


-- ---------------------------------------------------------------------------
-- 4. Scanning
--    SECURITY DEFINER because users can't write these rows and columns, so each
--    function takes the user from auth.uid() and filters by it. The recording's
--    row lock keeps scans of it, and its deletion, from overlapping.
-- ---------------------------------------------------------------------------

-- Reserves a scan of the recording's current transcript and counts it against
-- the usage limits. A claim that was never finished expires after 5 minutes,
-- which is as long as the app's background job may run.
create or replace function public.claim_planner_scan(p_recording_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_status text;
  v_hash text;
  v_scan public.planner_scans;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select r.status into v_status
  from public.recordings r
  where r.id = p_recording_id and r.user_id = v_uid and r.deleted_at is null
  for update;
  if not found then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;
  if v_status <> 'ready' then
    raise exception 'the recording is not saved yet' using errcode = 'PL001';
  end if;

  -- Hashed here from the chunks, so a caller can't claim the text has changed.
  select md5(coalesce(string_agg(coalesce(c.transcript, ''), E'\n\n' order by c.chunk_index), ''))
  into v_hash
  from public.chunks c
  where c.recording_id = p_recording_id;

  select s.* into v_scan from public.planner_scans s where s.recording_id = p_recording_id;
  if v_scan.finished_at is null and v_scan.started_at > now() - interval '5 minutes' then
    raise exception 'the recording is being scanned' using errcode = 'PL003';
  end if;
  if v_scan.finished_at is not null and v_scan.text_hash = v_hash then
    raise exception 'already scanned' using errcode = 'PL002';
  end if;

  perform private.consume_quota('planner_scans');

  insert into public.planner_scans (recording_id, user_id, text_hash)
  values (p_recording_id, v_uid, v_hash)
  on conflict (recording_id) do update
    set text_hash = excluded.text_hash, started_at = now(), finished_at = null;
end $$;

-- Stores what a claimed scan found, replacing what an earlier scan of this
-- recording left untouched. Null p_items only releases the claim (the scan
-- failed), so it can be tried again at once. Returns false, and stores nothing,
-- if there is no open claim.
--   p_items      [{ type, title, quote, date_words, due_date, due_time }]
--   p_hints      [{ text, quote }]
--   p_proposals  [{ item_id, quote, date_words, due_date, due_time }]
create or replace function public.finish_planner_scan(
  p_recording_id uuid,
  p_items jsonb default null,
  p_hints jsonb default '[]',
  p_proposals jsonb default '[]'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_entries constant int := 200;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform 1 from public.recordings r
  where r.id = p_recording_id and r.user_id = v_uid
  for update;
  if not found then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;

  perform 1 from public.planner_scans s
  where s.recording_id = p_recording_id and s.finished_at is null;
  if not found then
    return false;
  end if;

  if p_items is null then
    delete from public.planner_scans s where s.recording_id = p_recording_id;
    return true;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > c_max_entries
     or p_hints is null or jsonb_typeof(p_hints) <> 'array' or jsonb_array_length(p_hints) > c_max_entries
     or p_proposals is null or jsonb_typeof(p_proposals) <> 'array'
     or jsonb_array_length(p_proposals) > c_max_entries then
    raise exception 'items, hints and proposals must be arrays of at most 200' using errcode = '22023';
  end if;

  update public.planner_items i
  set proposed = null
  where i.user_id = v_uid and i.proposed ->> 'recording_id' = p_recording_id::text;

  -- A suggestion that another lecture proposes to change stays: that proposal
  -- would be lost with it.
  delete from public.planner_items i
  where i.user_id = v_uid and i.recording_id = p_recording_id
    and i.status = 'suggested' and i.proposed is null;

  insert into public.planner_items
    (user_id, recording_id, status, type, title, quote, date_words, due_date, due_time)
  select v_uid, p_recording_id, 'suggested', x.type, x.title, x.quote, x.date_words, x.due_date, x.due_time
  from jsonb_to_recordset(p_items)
    as x(type text, title text, quote text, date_words text, due_date date, due_time time);

  delete from public.planner_hints h where h.user_id = v_uid and h.recording_id = p_recording_id;

  insert into public.planner_hints (user_id, recording_id, text, quote)
  select v_uid, p_recording_id, x.text, x.quote
  from jsonb_to_recordset(p_hints) as x(text text, quote text);

  -- Only a real difference is worth asking about, and never about something the
  -- user dismissed. A time that wasn't said changes nothing.
  update public.planner_items i
  set proposed = jsonb_build_object(
    'due_date', x.due_date,
    'due_time', x.due_time,
    'date_words', x.date_words,
    'quote', x.quote,
    'recording_id', p_recording_id
  )
  from jsonb_to_recordset(p_proposals)
    as x(item_id uuid, quote text, date_words text, due_date date, due_time time)
  where i.id = x.item_id and i.user_id = v_uid and i.status <> 'dismissed'
    and x.due_date is not null
    and (i.due_date is distinct from x.due_date
         or (x.due_time is not null and i.due_time is distinct from x.due_time));

  update public.planner_scans s set finished_at = now() where s.recording_id = p_recording_id;
  return true;
end $$;

-- The user's answer to a proposed change: take it, or keep their own date.
-- Either way they have looked at the item, so it is confirmed. The quote and the
-- link stay those of the lecture the item came from.
create or replace function public.resolve_planner_proposal(p_item_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_accept is null then
    raise exception 'accept or keep' using errcode = '22023';
  end if;

  update public.planner_items i
  set due_date = case when p_accept then (i.proposed ->> 'due_date')::date else i.due_date end,
      due_time = case when p_accept
                      then coalesce((i.proposed ->> 'due_time')::time, i.due_time)
                      else i.due_time end,
      date_words = case when p_accept then i.proposed ->> 'date_words' else i.date_words end,
      status = 'confirmed',
      proposed = null
  where i.id = p_item_id and i.user_id = v_uid and i.proposed is not null;
  if not found then
    raise exception 'no proposed change' using errcode = 'P0002';
  end if;
end $$;

revoke execute on function public.claim_planner_scan(uuid) from public, anon;
revoke execute on function public.finish_planner_scan(uuid, jsonb, jsonb, jsonb) from public, anon;
revoke execute on function public.resolve_planner_proposal(uuid, boolean) from public, anon;

grant execute on function public.claim_planner_scan(uuid) to authenticated;
grant execute on function public.finish_planner_scan(uuid, jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.resolve_planner_proposal(uuid, boolean) to authenticated;


-- ---------------------------------------------------------------------------
-- 5. Deleting a recording for good
--    Its suggestions and hints go with it (hints and the scan row by cascade).
--    What the user confirmed stays, in the same course, without the quote and
--    link. What they dismissed stays too, so that another lecture mentioning it
--    doesn't bring it back.
--
--    A trigger, because recordings are deleted by the Trash functions, the daily
--    cleanup and directly. SECURITY DEFINER to write the function-only columns;
--    it touches only the deleted row's owner.
-- ---------------------------------------------------------------------------
create or replace function private.release_planner_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.planner_items i
  set proposed = null
  where i.user_id = old.user_id and i.proposed ->> 'recording_id' = old.id::text;

  delete from public.planner_items i
  where i.user_id = old.user_id and i.recording_id = old.id and i.status = 'suggested';

  -- The folder may be going in the same delete (a whole account), so look it up.
  update public.planner_items i
  set folder_id = (select f.id from public.folders f where f.id = old.folder_id),
      recording_id = null,
      quote = null
  where i.user_id = old.user_id and i.recording_id = old.id;

  return old;
end $$;

revoke execute on function private.release_planner_items() from public, anon, authenticated;

create trigger release_planner_items
before delete on public.recordings
for each row execute function private.release_planner_items();
