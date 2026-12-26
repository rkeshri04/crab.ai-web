-- =============================================================================
-- Crab.ai database schema: consolidated READ-ONLY snapshot
-- =============================================================================
-- Source of truth: supabase/migrations/ (apply with `supabase db push`).
-- This file is the end state of those migrations in one readable script, for
-- reference and for bootstrapping a blank project. Do NOT edit it by hand
-- without adding a matching migration. It was checked to produce the same
-- schema as the migrations.
--
-- Last synced with: 20261223000000_timed_transcript.sql
-- =============================================================================


-- pgvector, for the lecture index (recording_ai, recording_passages).
create extension if not exists vector with schema extensions;


-- -----------------------------------------------------------------------------
-- "private" schema: not exposed through the Data API (only "public" is).
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;  -- so RLS policies can call helpers


-- -----------------------------------------------------------------------------
-- Shared trigger function
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;


-- -----------------------------------------------------------------------------
-- folders
-- -----------------------------------------------------------------------------
CREATE TABLE public.folders (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_id UUID REFERENCES public.folders(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  -- Trash: when the row went there, and the id of the item the user deleted.
  deleted_at TIMESTAMP WITH TIME ZONE,
  deleted_with UUID,
  CONSTRAINT folders_name_length CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT folders_trash_pair CHECK ((deleted_at IS NULL) = (deleted_with IS NULL))
);

CREATE INDEX idx_folders_user_id ON public.folders(user_id);
CREATE INDEX idx_folders_parent_id ON public.folders(parent_id);
CREATE INDEX idx_folders_trash ON public.folders (user_id, deleted_at) WHERE deleted_at IS NOT NULL;
-- Sibling names are unique among folders not in Trash, ignoring case and
-- surrounding spaces. NULLS NOT DISTINCT covers top-level folders (parent_id null).
CREATE UNIQUE INDEX folders_sibling_name_key
  ON public.folders (user_id, parent_id, lower(btrim(name))) NULLS NOT DISTINCT
  WHERE deleted_at IS NULL;

-- Only the Trash functions write deleted_at and deleted_with. A column added to
-- this table later needs its own grant.
REVOKE INSERT, UPDATE ON public.folders FROM anon, authenticated;
GRANT INSERT (id, user_id, name, parent_id, created_at, updated_at),
      UPDATE (id, user_id, name, parent_id, created_at, updated_at)
  ON public.folders TO authenticated;

CREATE TRIGGER update_folders_updated_at
BEFORE UPDATE ON public.folders
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- The folder tree has no cycles (CF001), at most 10 levels (CF002) and one
-- owner, and nothing goes into a folder in Trash (P0002). Tree changes are
-- serialized per user.
create or replace function public.check_folder_parent()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_max_depth constant int := 10;
  v_id uuid := new.parent_id;
  v_next uuid;
  v_owner uuid;
  v_deleted_at timestamptz;
  v_ancestors int := 0;
  v_height int;
begin
  if new.parent_id is null then
    return new;
  end if;

  -- One tree change per user at a time: otherwise "move A into B" and
  -- "move B into A" could both pass the check and form a cycle.
  perform pg_advisory_xact_lock(hashtextextended('folders:' || new.user_id::text, 0));

  -- A parent that isn't found, or is someone else's, is dealt with below.
  select f.deleted_at into v_deleted_at
  from public.folders f
  where f.id = new.parent_id and f.user_id = new.user_id
  for share;
  if v_deleted_at is not null then
    raise exception 'parent folder is in Trash' using errcode = 'P0002';
  end if;

  -- Walk up from the new parent to the top level.
  while v_id is not null loop
    if v_id = new.id then
      raise exception 'folder cycle' using errcode = 'CF001';
    end if;
    v_ancestors := v_ancestors + 1;
    if v_ancestors >= c_max_depth then
      raise exception 'folder too deep' using errcode = 'CF002';
    end if;
    select f.parent_id, f.user_id into v_next, v_owner
    from public.folders f where f.id = v_id;
    -- A folder RLS hides isn't found here; the policy then rejects the write.
    -- This catches writes that bypass RLS.
    if found and v_owner <> new.user_id then
      raise exception 'parent belongs to another user' using errcode = '42501';
    end if;
    v_id := v_next;
  end loop;

  -- A moved folder brings its subtree with it (a new folder has height 1).
  -- Subfolders in Trash don't count, unless they went there with this folder.
  with recursive sub as (
    select new.id as id, 1 as height
    union all
    select f.id, s.height + 1
    from public.folders f join sub s on f.parent_id = s.id
    where s.height <= c_max_depth
      and (f.deleted_with is null or f.deleted_with = new.deleted_with)
  )
  select max(height) into v_height from sub;

  if v_ancestors + v_height > c_max_depth then
    raise exception 'folder too deep' using errcode = 'CF002';
  end if;
  return new;
end $$;

revoke execute on function public.check_folder_parent() from public, anon, authenticated;

create trigger check_folder_parent
before insert or update of parent_id, user_id on public.folders
for each row execute function public.check_folder_parent();

-- A folders policy can't query folders directly (infinite recursion), so
-- parent ownership is checked through this helper.
CREATE OR REPLACE FUNCTION private.is_own_folder(p_folder_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.folders f
    WHERE f.id = p_folder_id AND f.user_id = (SELECT auth.uid())
  );
$$;
REVOKE EXECUTE ON FUNCTION private.is_own_folder(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION private.is_own_folder(uuid) TO authenticated;

ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own folders"
ON public.folders FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create their own folders"
ON public.folders FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (folders.parent_id IS NULL OR private.is_own_folder(folders.parent_id))
);

CREATE POLICY "Users can update their own folders"
ON public.folders FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (folders.parent_id IS NULL OR private.is_own_folder(folders.parent_id))
);

CREATE POLICY "Users can delete their own folders"
ON public.folders FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));


-- -----------------------------------------------------------------------------
-- recordings
-- -----------------------------------------------------------------------------
CREATE TABLE public.recordings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'recording' CHECK (status IN ('recording', 'processing', 'ready')),
  duration INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  folder_id UUID,
  deleted_at TIMESTAMP WITH TIME ZONE,
  deleted_with UUID,
  CONSTRAINT recordings_folder_id_fkey FOREIGN KEY (folder_id)
    REFERENCES public.folders(id) ON DELETE SET NULL,
  CONSTRAINT recordings_title_length   CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT recordings_language_check CHECK (language IN ('en', 'es', 'fr', 'de', 'ja')),
  CONSTRAINT recordings_duration_range CHECK (duration IS NULL OR duration BETWEEN 0 AND 86400),
  CONSTRAINT recordings_trash_pair CHECK ((deleted_at IS NULL) = (deleted_with IS NULL))
);

CREATE INDEX idx_recordings_user_id ON public.recordings(user_id);
CREATE INDEX idx_recordings_folder_id ON public.recordings(folder_id);
CREATE INDEX idx_recordings_trash ON public.recordings (user_id, deleted_at) WHERE deleted_at IS NOT NULL;

REVOKE INSERT, UPDATE ON public.recordings FROM anon, authenticated;
GRANT INSERT (id, user_id, title, language, status, duration, folder_id, created_at, updated_at),
      UPDATE (id, user_id, title, language, status, duration, folder_id, created_at, updated_at)
  ON public.recordings TO authenticated;

-- Nothing is filed in a folder that is in Trash (P0002).
create or replace function public.check_recording_folder()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
begin
  if new.folder_id is null then
    return new;
  end if;

  -- A folder that isn't found, or is someone else's, is rejected by RLS.
  select f.deleted_at into v_deleted_at
  from public.folders f
  where f.id = new.folder_id and f.user_id = new.user_id
  for share;
  if v_deleted_at is not null then
    raise exception 'folder is in Trash' using errcode = 'P0002';
  end if;
  return new;
end $$;

revoke execute on function public.check_recording_folder() from public, anon, authenticated;

create trigger check_recording_folder
before insert or update of folder_id on public.recordings
for each row execute function public.check_recording_folder();

CREATE TRIGGER update_recordings_updated_at
BEFORE UPDATE OF title, language, status, duration ON public.recordings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.recordings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own recordings"
ON public.recordings FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

-- A recording may only be filed in a folder the same user owns.
CREATE POLICY "Users can create their own recordings"
ON public.recordings FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (
    recordings.folder_id IS NULL
    OR EXISTS (SELECT 1 FROM public.folders f
               WHERE f.id = recordings.folder_id AND f.user_id = (SELECT auth.uid()))
  )
);

CREATE POLICY "Users can update their own recordings"
ON public.recordings FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (
    recordings.folder_id IS NULL
    OR EXISTS (SELECT 1 FROM public.folders f
               WHERE f.id = recordings.folder_id AND f.user_id = (SELECT auth.uid()))
  )
);

CREATE POLICY "Users can delete their own recordings"
ON public.recordings FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));


-- -----------------------------------------------------------------------------
-- chunks: transcript text segments of a recording
-- -----------------------------------------------------------------------------
CREATE TABLE public.chunks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  recording_id UUID NOT NULL REFERENCES public.recordings(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  transcript TEXT,
  start_time INTEGER NOT NULL,
  end_time INTEGER NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  CONSTRAINT chunks_recording_id_chunk_index_key UNIQUE (recording_id, chunk_index),
  CONSTRAINT chunks_chunk_index_nonnegative CHECK (chunk_index >= 0),
  CONSTRAINT chunks_transcript_length CHECK (transcript IS NULL OR char_length(transcript) <= 200000)
);

ALTER TABLE public.chunks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view chunks of their recordings"
ON public.chunks FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.recordings r
               WHERE r.id = chunks.recording_id AND r.user_id = (SELECT auth.uid())));

CREATE POLICY "Users can create chunks for their recordings"
ON public.chunks FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.recordings r
                    WHERE r.id = chunks.recording_id AND r.user_id = (SELECT auth.uid())));

CREATE POLICY "Users can update chunks of their recordings"
ON public.chunks FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.recordings r
               WHERE r.id = chunks.recording_id AND r.user_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.recordings r
                    WHERE r.id = chunks.recording_id AND r.user_id = (SELECT auth.uid())));

CREATE POLICY "Users can delete chunks of their recordings"
ON public.chunks FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.recordings r
               WHERE r.id = chunks.recording_id AND r.user_id = (SELECT auth.uid())));


-- -----------------------------------------------------------------------------
-- recording_marks: moments the user marked, to find again. Apart from chunks,
-- whose text goes to the AI, the word filter and the search index.
-- -----------------------------------------------------------------------------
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


-- -----------------------------------------------------------------------------
-- profiles (created automatically on signup)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The name the app shows; empty means the one from sign-in.
  full_name TEXT
    CONSTRAINT profiles_full_name_check CHECK (char_length(full_name) <= 100),
  avatar_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  -- Preselected for a new recording. The codes are those of recordings.language.
  default_language TEXT NOT NULL DEFAULT 'en'
    CONSTRAINT profiles_default_language_check CHECK (default_language IN ('en', 'es', 'fr', 'de', 'ja'))
);

CREATE TRIGGER update_profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own profile"
ON public.profiles FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()));

CREATE POLICY "Users can update their own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));

-- SECURITY DEFINER is required: it runs for the auth system on signup.
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (
    NEW.id,
    LEFT(COALESCE(NEW.raw_user_meta_data->>'full_name', ''), 100),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', '')
  )
  ON CONFLICT (id) DO UPDATE
  SET full_name  = EXCLUDED.full_name,
      avatar_url = EXCLUDED.avatar_url;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_profile() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER on_auth_user_created_create_profile
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_profile();


-- -----------------------------------------------------------------------------
-- ai_conversations: AI chat history, one row per recording
-- -----------------------------------------------------------------------------
CREATE TABLE public.ai_conversations (
  recording_id UUID NOT NULL PRIMARY KEY REFERENCES public.recordings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  messages JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  CONSTRAINT ai_conversations_messages_is_array CHECK (jsonb_typeof(messages) = 'array'),
  CONSTRAINT ai_conversations_messages_size     CHECK (octet_length(messages::text) <= 2000000)
);

CREATE INDEX idx_ai_conversations_user_id ON public.ai_conversations(user_id);

CREATE OR REPLACE FUNCTION public.update_ai_conversations_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.update_ai_conversations_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER update_ai_conversations_updated_at
BEFORE UPDATE ON public.ai_conversations
FOR EACH ROW EXECUTE FUNCTION public.update_ai_conversations_updated_at();

ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own ai conversations"
ON public.ai_conversations FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

-- The conversation must belong to the caller AND be attached to the caller's own recording.
CREATE POLICY "Users can insert their own ai conversations"
ON public.ai_conversations FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.recordings r
              WHERE r.id = ai_conversations.recording_id AND r.user_id = (SELECT auth.uid()))
);

CREATE POLICY "Users can update their own ai conversations"
ON public.ai_conversations FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.recordings r
              WHERE r.id = ai_conversations.recording_id AND r.user_id = (SELECT auth.uid()))
);

CREATE POLICY "Users can delete their own ai conversations"
ON public.ai_conversations FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

-- Adds a question and its answer to a stored conversation. Runs as the caller,
-- so the policies above decide: another user's recording raises 42501. The row
-- lock taken by the upsert makes a second save wait for the first and add to its
-- result.
create or replace function public.append_ai_messages(p_recording_id uuid, p_messages jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  -- Anything but a list would be added as one malformed message.
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' then
    raise exception 'messages must be an array' using errcode = '22023';
  end if;

  insert into public.ai_conversations as c (recording_id, user_id, messages)
  values (p_recording_id, v_uid, p_messages)
  on conflict (recording_id) do update set messages = c.messages || excluded.messages;
end;
$$;
revoke execute on function public.append_ai_messages(uuid, jsonb) from public, anon;
grant  execute on function public.append_ai_messages(uuid, jsonb) to authenticated;


-- -----------------------------------------------------------------------------
-- get_dashboard_data(): the live folders + recordings (with first-chunk preview)
-- of the CALLER, in one request. Runs as the caller, so RLS applies.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_dashboard_data()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_folders json;
  v_recordings json;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(json_agg(json_build_object(
      'id', f.id, 'name', f.name, 'parent_id', f.parent_id,
      'created_at', f.created_at, 'updated_at', f.updated_at
    ) ORDER BY f.created_at ASC), '[]'::json)
  INTO v_folders
  FROM public.folders f
  WHERE f.user_id = v_uid AND f.deleted_at IS NULL;

  SELECT COALESCE(json_agg(json_build_object(
      'id', r.id, 'title', r.title, 'created_at', r.created_at,
      'duration', COALESCE(r.duration, 0), 'status', r.status,
      'language', r.language, 'folder_id', r.folder_id,
      'preview', COALESCE(c.transcript, 'No transcript available yet...')
    ) ORDER BY r.created_at DESC), '[]'::json)
  INTO v_recordings
  FROM public.recordings r
  LEFT JOIN LATERAL (
    SELECT ch.transcript FROM public.chunks ch
    WHERE ch.recording_id = r.id
    ORDER BY ch.chunk_index
    LIMIT 1
  ) c ON true
  WHERE r.user_id = v_uid AND r.deleted_at IS NULL;

  RETURN json_build_object('folders', v_folders, 'recordings', v_recordings);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_dashboard_data() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_dashboard_data() TO authenticated;


-- ---------------------------------------------------------------------------
-- Trash: internal helpers (never callable through the API)
-- ---------------------------------------------------------------------------

-- p_name, or p_name with " (2)", " (3)", ... if a live folder in p_parent_id
-- already has it. Stays within 100 characters.
create or replace function private.free_folder_name(p_user_id uuid, p_parent_id uuid, p_name text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text := p_name;
  v_suffix text;
  v_n int := 1;
begin
  while exists (
    select 1 from public.folders f
    where f.user_id = p_user_id
      and f.parent_id is not distinct from p_parent_id
      and f.deleted_at is null
      and lower(btrim(f.name)) = lower(btrim(v_name))
  ) loop
    v_n := v_n + 1;
    v_suffix := format(' (%s)', v_n);
    v_name := rtrim(left(btrim(p_name), 100 - char_length(v_suffix))) || v_suffix;
  end loop;
  return v_name;
end $$;

revoke execute on function private.free_folder_name(uuid, uuid, text) from public, anon, authenticated;

-- Deletes one Trash entry for good, if it went to Trash before p_deleted_before.
-- Returns the ids of the recordings it deleted (empty if it had none), or null if
-- there is no such entry.
create or replace function private.delete_trash_entry(
  p_user_id uuid,
  p_entry_id uuid,
  p_deleted_before timestamptz default 'infinity'
)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_recordings uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('folders:' || p_user_id::text, 0));

  -- Checked under the lock: the entry may just have been restored.
  if not exists (
    select 1 from public.folders f
    where f.id = p_entry_id and f.deleted_with = p_entry_id and f.user_id = p_user_id
      and f.deleted_at < p_deleted_before
    union all
    select 1 from public.recordings r
    where r.id = p_entry_id and r.deleted_with = p_entry_id and r.user_id = p_user_id
      and r.deleted_at < p_deleted_before
  ) then
    return null;
  end if;

  -- Recordings first and explicitly: deleting their folder would only set
  -- folder_id to null, leaving them in Trash with no entry that owns them.
  with gone as (
    delete from public.recordings r
    where r.user_id = p_user_id and r.deleted_with = p_entry_id
    returning r.id
  )
  select coalesce(array_agg(gone.id), '{}') into v_recordings from gone;

  -- Subfolders that are their own entry are detached, or the cascade on
  -- parent_id would delete them too.
  update public.folders c
  set parent_id = null
  from public.folders p
  where c.parent_id = p.id
    and p.user_id = p_user_id and p.deleted_with = p_entry_id
    and c.deleted_with is distinct from p_entry_id;

  delete from public.folders f where f.user_id = p_user_id and f.deleted_with = p_entry_id;
  return v_recordings;
end $$;

revoke execute on function private.delete_trash_entry(uuid, uuid, timestamptz) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- Trash functions
--    SECURITY DEFINER because users can't write the Trash columns, so each one
--    takes the user from auth.uid() and filters by it. They hold the per-user
--    lock the folder tree already uses.
--    P0002 = not the caller's, or not there (any more); CF003 = a recording is
--    still live. The 2 minutes mirror ACTIVE_WINDOW_MS in the app.
-- ---------------------------------------------------------------------------

-- Moves a folder, its subfolders and their recordings to Trash, as one entry.
-- What is already in Trash keeps its own entry.
create or replace function public.trash_folder(p_folder_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_subtree uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  with recursive sub as (
    select f.id from public.folders f
    where f.id = p_folder_id and f.user_id = v_uid and f.deleted_at is null
    union all
    select f.id from public.folders f join sub s on f.parent_id = s.id
    where f.user_id = v_uid and f.deleted_at is null
  )
  select array_agg(sub.id) into v_subtree from sub;
  if v_subtree is null then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;

  -- Folders first: once they are marked, nothing more can be filed in them.
  update public.folders f
  set deleted_at = now(), deleted_with = p_folder_id
  where f.id = any (v_subtree);

  -- Lock the recordings, then look at them: a heartbeat in flight is waited for.
  perform 1 from public.recordings r
  where r.folder_id = any (v_subtree) and r.user_id = v_uid and r.deleted_at is null
  for update;

  if exists (
    select 1 from public.recordings r
    where r.folder_id = any (v_subtree) and r.user_id = v_uid and r.deleted_at is null
      and r.status = 'recording' and r.updated_at > now() - interval '2 minutes'
  ) then
    raise exception 'a recording is in progress' using errcode = 'CF003'; -- undoes the above
  end if;

  update public.recordings r
  set deleted_at = now(), deleted_with = p_folder_id
  where r.folder_id = any (v_subtree) and r.user_id = v_uid and r.deleted_at is null;
end $$;

-- Moves one recording to Trash.
create or replace function public.trash_recording(p_recording_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_live boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select r.status = 'recording' and r.updated_at > now() - interval '2 minutes'
  into v_live
  from public.recordings r
  where r.id = p_recording_id and r.user_id = v_uid and r.deleted_at is null
  for update;
  if not found then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;
  if v_live then
    raise exception 'a recording is in progress' using errcode = 'CF003';
  end if;

  update public.recordings r
  set deleted_at = now(), deleted_with = p_recording_id
  where r.id = p_recording_id;
end $$;

-- Restores an entry and everything that went to Trash with it: to where it was,
-- else into the nearest live folder above, else Home. Home too if a folder's
-- subtree would now pass 10 levels. A folder whose name has been taken gets
-- " (2)", " (3)", ...
-- Returns { "folder_id": where it landed (null = Home), "name": its name now }.
create or replace function public.restore_from_trash(p_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_depth constant int := 10;
  v_uid uuid := (select auth.uid());
  v_is_folder boolean;
  v_target uuid;
  v_next uuid;
  v_deleted_at timestamptz;
  v_depth int;
  v_height int;
  v_name text;
  v_member record;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select true, f.parent_id into v_is_folder, v_target
  from public.folders f
  where f.id = p_id and f.deleted_with = p_id and f.user_id = v_uid;
  if not found then
    select false, r.folder_id into v_is_folder, v_target
    from public.recordings r
    where r.id = p_id and r.deleted_with = p_id and r.user_id = v_uid;
    if not found then
      raise exception 'not in Trash' using errcode = 'P0002';
    end if;
  end if;

  -- The nearest live folder, starting where the item was.
  while v_target is not null loop
    select f.parent_id, f.deleted_at into v_next, v_deleted_at
    from public.folders f where f.id = v_target and f.user_id = v_uid;
    exit when found and v_deleted_at is null;
    v_target := v_next;
  end loop;

  if not v_is_folder then
    update public.recordings r
    set folder_id = v_target, deleted_at = null, deleted_with = null
    where r.id = p_id
    returning r.title into v_name;
    return json_build_object('folder_id', v_target, 'name', v_name);
  end if;

  -- The depth is checked here: the trigger doesn't count subfolders that are
  -- still marked as deleted.
  with recursive up as (
    select f.parent_id from public.folders f where f.id = v_target
    union all
    select f.parent_id from public.folders f join up u on f.id = u.parent_id
  )
  select count(*) into v_depth from up;

  with recursive sub as (
    select p_id as id, 1 as height
    union all
    select f.id, s.height + 1
    from public.folders f join sub s on f.parent_id = s.id
    where f.deleted_with = p_id
  )
  select max(height) into v_height from sub;

  if v_depth + v_height > c_max_depth then
    v_target := null;
  end if;

  update public.folders f
  set parent_id = v_target,
      name = private.free_folder_name(v_uid, v_target, f.name),
      deleted_at = null,
      deleted_with = null
  where f.id = p_id
  returning f.name into v_name;

  -- One at a time, so that each name is checked against those already back.
  for v_member in
    select f.id, f.parent_id, f.name from public.folders f
    where f.user_id = v_uid and f.deleted_with = p_id
    order by f.created_at, f.id
  loop
    update public.folders f
    set name = private.free_folder_name(v_uid, v_member.parent_id, v_member.name),
        deleted_at = null,
        deleted_with = null
    where f.id = v_member.id;
  end loop;

  update public.recordings r
  set deleted_at = null, deleted_with = null
  where r.user_id = v_uid and r.deleted_with = p_id;

  return json_build_object('folder_id', v_target, 'name', v_name);
end $$;

-- Deletes one entry for good. Chunks and AI data cascade from the recordings.
-- Returns the ids of those recordings.
create or replace function public.delete_forever(p_id uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_recordings uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_recordings := private.delete_trash_entry(v_uid, p_id);
  if v_recordings is null then
    raise exception 'not in Trash' using errcode = 'P0002';
  end if;
  return v_recordings;
end $$;

-- Deletes every entry the caller has. Returns the ids of the recordings deleted.
create or replace function public.empty_trash()
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_entry uuid;
  v_recordings uuid[] := '{}';
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  for v_entry in
    select f.id from public.folders f where f.user_id = v_uid and f.deleted_with = f.id
    union all
    select r.id from public.recordings r where r.user_id = v_uid and r.deleted_with = r.id
  loop
    v_recordings := v_recordings || private.delete_trash_entry(v_uid, v_entry);
  end loop;
  return v_recordings;
end $$;

-- The caller's Trash, newest first: one object per entry.
--   kind             'folder' or 'recording'
--   id, name, deleted_at
--   path             names of the folders it was in, from the top; [] = Home
--   folder_count     subfolders that went with it
--   recording_count  recordings that went with it
create or replace function public.get_trash()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_entries json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  with entries as (
    select 'folder' as kind, f.id, f.name, f.deleted_at, f.parent_id as container_id
    from public.folders f
    where f.user_id = v_uid and f.deleted_with = f.id
    union all
    select 'recording', r.id, r.title, r.deleted_at, r.folder_id
    from public.recordings r
    where r.user_id = v_uid and r.deleted_with = r.id
  )
  select coalesce(json_agg(json_build_object(
      'kind', e.kind, 'id', e.id, 'name', e.name, 'deleted_at', e.deleted_at,
      'path', (
        with recursive up as (
          select f.name, f.parent_id, 1 as distance
          from public.folders f where f.id = e.container_id
          union all
          select f.name, f.parent_id, u.distance + 1
          from public.folders f join up u on f.id = u.parent_id
        )
        select coalesce(json_agg(up.name order by up.distance desc), '[]'::json) from up
      ),
      'folder_count', (
        select count(*) from public.folders f
        where f.user_id = v_uid and f.deleted_with = e.id and f.id <> e.id
      ),
      'recording_count', (
        select count(*) from public.recordings r
        where r.user_id = v_uid and r.deleted_with = e.id and r.id <> e.id
      )
    ) order by e.deleted_at desc, e.id), '[]'::json)
  into v_entries
  from entries e;

  return v_entries;
end $$;

-- Deletes every user's entries older than 30 days. Run by the daily job only.
create or replace function private.purge_trash()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff constant timestamptz := now() - interval '30 days';
begin
  perform private.delete_trash_entry(e.user_id, e.id, v_cutoff)
  from (
    select f.user_id, f.id from public.folders f
    where f.deleted_with = f.id and f.deleted_at < v_cutoff
    union all
    select r.user_id, r.id from public.recordings r
    where r.deleted_with = r.id and r.deleted_at < v_cutoff
    order by user_id
  ) e;
end $$;

revoke execute on function public.trash_folder(uuid) from public, anon;
revoke execute on function public.trash_recording(uuid) from public, anon;
revoke execute on function public.restore_from_trash(uuid) from public, anon;
revoke execute on function public.delete_forever(uuid) from public, anon;
revoke execute on function public.empty_trash() from public, anon;
revoke execute on function public.get_trash() from public, anon;
revoke execute on function private.purge_trash() from public, anon, authenticated;

grant execute on function public.trash_folder(uuid) to authenticated;
grant execute on function public.trash_recording(uuid) to authenticated;
grant execute on function public.restore_from_trash(uuid) to authenticated;
grant execute on function public.delete_forever(uuid) to authenticated;
grant execute on function public.empty_trash() to authenticated;
grant execute on function public.get_trash() to authenticated;


-- -----------------------------------------------------------------------------
-- finalize_recording(): insert chunks + mark the recording ready, atomically.
-- Idempotent on retry. Runs as the caller (RLS applies).
-- p_chunks: [{ "chunk_index": 0, "transcript": "...", "start_time": 0, "end_time": 30 }, ...]
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_recording(
  p_recording_id uuid,
  p_duration integer,
  p_chunks jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_chunks IS NULL OR jsonb_typeof(p_chunks) <> 'array' THEN
    RAISE EXCEPTION 'p_chunks must be a JSON array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_chunks) > 5000 THEN
    RAISE EXCEPTION 'too many chunks' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.recordings
  WHERE id = p_recording_id AND user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'recording not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.chunks (recording_id, chunk_index, transcript, start_time, end_time)
  SELECT p_recording_id,
         (c->>'chunk_index')::integer,
         c->>'transcript',
         (c->>'start_time')::integer,
         (c->>'end_time')::integer
  FROM jsonb_array_elements(p_chunks) AS c
  ON CONFLICT (recording_id, chunk_index) DO UPDATE
    SET transcript = EXCLUDED.transcript,
        start_time = EXCLUDED.start_time,
        end_time   = EXCLUDED.end_time;

  UPDATE public.recordings
  SET status = 'ready', duration = p_duration
  WHERE id = p_recording_id;

  PERFORM private.refresh_recording_ai(p_recording_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalize_recording(uuid, integer, jsonb) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.finalize_recording(uuid, integer, jsonb) TO authenticated;


-- -----------------------------------------------------------------------------
-- Profanity word list + filter
-- -----------------------------------------------------------------------------
-- Manage words in the dashboard Table Editor (schema "private") or with SQL:
--   insert into private.inappropriate_words (word) values ('example') on conflict do nothing;
CREATE TABLE IF NOT EXISTS private.inappropriate_words (
  word text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inappropriate_words_word_length CHECK (char_length(btrim(word)) BETWEEN 1 AND 100)
);
ALTER TABLE private.inappropriate_words ENABLE ROW LEVEL SECURITY;  -- no policies: no client access
REVOKE ALL ON private.inappropriate_words FROM PUBLIC, anon, authenticated;

-- Removes whole-word, case-insensitive matches (words are regex-escaped),
-- collapses repeated whitespace and trims. Returns only the cleaned text.
CREATE OR REPLACE FUNCTION public.filter_inappropriate_words(p_text text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_text text := COALESCE(p_text, '');
  v_word text;
BEGIN
  IF char_length(v_text) > 1000000 THEN
    RAISE EXCEPTION 'text too long' USING ERRCODE = '22001';
  END IF;

  FOR v_word IN SELECT w.word FROM private.inappropriate_words w LOOP
    v_text := regexp_replace(
      v_text,
      '\m' || regexp_replace(v_word, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '\M',
      '',
      'gi'
    );
  END LOOP;

  RETURN btrim(regexp_replace(v_text, '\s{2,}', ' ', 'g'));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.filter_inappropriate_words(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.filter_inappropriate_words(text) TO authenticated;


-- -----------------------------------------------------------------------------
-- recording_ai: filtered, timed transcript + cached summary (read-only for users)
-- Written only by finalize_recording() and save_recording_summary().
-- Defined after finalize_recording(); plpgsql resolves the helper at call time.
-- -----------------------------------------------------------------------------
CREATE TABLE public.recording_ai (
  recording_id uuid PRIMARY KEY REFERENCES public.recordings(id) ON DELETE CASCADE,
  summary text,
  summary_updated_at timestamptz,
  -- When the passages of recording_passages were saved. Set by
  -- save_recording_index(), cleared when the recording is saved again. A
  -- lecture may have no passages, so only this says it was indexed.
  indexed_at timestamptz,
  -- The transcript with inappropriate words removed and the time of each
  -- paragraph; private.without_times() gives the plain text. NULL when there is
  -- no transcript text yet, or it is too long to filter.
  timed_transcript text,
  CONSTRAINT recording_ai_summary_length CHECK (summary IS NULL OR char_length(summary) <= 100000)
);

ALTER TABLE public.recording_ai ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recording_ai FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.recording_ai TO authenticated;

CREATE POLICY "Users can view the AI cache of their recordings"
ON public.recording_ai FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.recordings r
               WHERE r.id = recording_ai.recording_id AND r.user_id = (SELECT auth.uid())));


-- The filtered transcript of a recording with the time of each paragraph:
--   [0:00] Today we look at the cell membrane. [0:31] It is made of ...
-- Paragraphs, trimming and times must match transcriptParagraphs() and
-- formatDuration() in the app, so that a cited time is one the user can see.
-- NULL without any speech, or when it is too long to filter. Checks no
-- ownership, so no API role can call it.
CREATE OR REPLACE FUNCTION private.timed_transcript(p_recording_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  c_paragraph_seconds CONSTANT int := 30;
  c_filter_limit CONSTANT int := 1000000; -- filter_inappropriate_words()
  -- What trim() removes in JavaScript; btrim() alone removes only spaces.
  c_blank CONSTANT text := E' \t\n\u000b\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
  v_chunk record;
  v_paragraph_start bigint; -- so that no two integer times overflow when subtracted
  v_parts text[] := '{}';
  v_text text;
BEGIN
  FOR v_chunk IN
    SELECT c.start_time, btrim(c.transcript, c_blank) AS text
    FROM public.chunks c
    WHERE c.recording_id = p_recording_id AND btrim(c.transcript, c_blank) <> ''
    ORDER BY c.chunk_index
  LOOP
    IF v_paragraph_start IS NULL OR v_chunk.start_time - v_paragraph_start >= c_paragraph_seconds THEN
      v_paragraph_start := v_chunk.start_time;
      v_parts := v_parts || format('[%s:%s]', v_chunk.start_time / 60, lpad((v_chunk.start_time % 60)::text, 2, '0'));
    END IF;
    v_parts := v_parts || v_chunk.text;
  END LOOP;

  -- The filter turns paragraph breaks into spaces, so the times go in before it.
  v_text := array_to_string(v_parts, ' ');
  IF v_text = '' OR char_length(v_text) > c_filter_limit THEN
    RETURN NULL;
  END IF;
  RETURN public.filter_inappropriate_words(v_text);
END;
$$;
REVOKE EXECUTE ON FUNCTION private.timed_transcript(uuid) FROM PUBLIC, anon, authenticated;


-- A timed transcript as plain text. Must remove what withoutTimes() in the app
-- does. The digits are optional because the word filter also runs over the times:
-- a listed number turns [69:00] into [:00].
CREATE OR REPLACE FUNCTION private.without_times(p_text text)
RETURNS text
LANGUAGE SQL
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT btrim(regexp_replace(p_text, '\[\d*:\d*\] ?', '', 'g'));
$$;
REVOKE EXECUTE ON FUNCTION private.without_times(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION private.without_times(text) TO AUTHENTICATED;


-- Rebuilds the caller's filtered transcript from the chunks and drops
-- the old summary and index (they were made from the old text). SECURITY DEFINER
-- because users can't write recording_ai; it checks ownership itself.
CREATE OR REPLACE FUNCTION private.refresh_recording_ai(p_recording_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.recordings WHERE id = p_recording_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'recording not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.recording_ai (recording_id, timed_transcript)
  VALUES (p_recording_id, private.timed_transcript(p_recording_id))
  ON CONFLICT (recording_id) DO UPDATE
    SET timed_transcript = EXCLUDED.timed_transcript,
        summary = NULL,
        summary_updated_at = NULL,
        indexed_at = NULL;

  DELETE FROM public.recording_passages WHERE recording_id = p_recording_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.refresh_recording_ai(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION private.refresh_recording_ai(uuid) TO authenticated;


-- Stores a generated summary for the caller's own recording. Does nothing for
-- anyone else's recording or one without a filtered transcript.
CREATE OR REPLACE FUNCTION public.save_recording_summary(p_recording_id uuid, p_summary text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  UPDATE public.recording_ai ra
  SET summary = p_summary, summary_updated_at = now()
  FROM public.recordings r
  WHERE ra.recording_id = p_recording_id
    AND r.id = ra.recording_id
    AND r.user_id = v_uid
    AND ra.timed_transcript IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_recording_summary(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.save_recording_summary(uuid, text) TO authenticated;


-- ---------------------------------------------------------------------------
-- Chat across all recordings: saved chats, messages and answers per day
-- ---------------------------------------------------------------------------
create table public.chats (
  id uuid not null default gen_random_uuid() primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  -- When the chat was last used, which orders the list. Renaming doesn't count.
  updated_at timestamptz not null default now(),
  -- Set while an answer is being written: only the holder of the token can store it.
  answer_token uuid,
  answer_started_at timestamptz,
  constraint chats_title_length check (char_length(title) between 1 and 100),
  constraint chats_answer_pair check ((answer_token is null) = (answer_started_at is null))
);

create index idx_chats_recent on public.chats (user_id, updated_at desc, id);

create table public.chat_messages (
  id uuid not null default gen_random_uuid() primary key,
  chat_id uuid not null references public.chats(id) on delete cascade,
  seq integer not null,
  role text not null,
  content text not null,
  -- What the question was limited to: [{ "type", "id", "name" }]. [] = everything.
  mentions jsonb not null default '[]',
  -- What an answer was built from, as the app reports it.
  context jsonb,
  status text not null default 'complete',
  created_at timestamptz not null default now(),
  constraint chat_messages_order unique (chat_id, seq),
  constraint chat_messages_role check (role in ('user', 'assistant')),
  constraint chat_messages_status check (status in ('complete', 'stopped')),
  constraint chat_messages_content_length check (
    char_length(content) between 1 and case role when 'user' then 2000 else 100000 end
  ),
  constraint chat_messages_mentions check (
    jsonb_typeof(mentions) = 'array' and octet_length(mentions::text) <= 20000
  ),
  constraint chat_messages_context check (
    context is null or (jsonb_typeof(context) = 'object' and octet_length(context::text) <= 100000)
  )
);

-- ---------------------------------------------------------------------------
-- Chat access
--    Supabase grants everything on new tables to the API roles, so start from
--    nothing.
-- ---------------------------------------------------------------------------
alter table public.chats enable row level security;
alter table public.chat_messages enable row level security;

revoke all on public.chats, public.chat_messages from public, anon, authenticated;

grant select, delete on public.chats to authenticated;
grant update (title) on public.chats to authenticated;
grant select on public.chat_messages to authenticated;

create policy "Users can view their own chats"
on public.chats for select to authenticated
using (user_id = (select auth.uid()));

create policy "Users can rename their own chats"
on public.chats for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy "Users can delete their own chats"
on public.chats for delete to authenticated
using (user_id = (select auth.uid()));

create policy "Users can view the messages of their chats"
on public.chat_messages for select to authenticated
using (exists (select 1 from public.chats c
               where c.id = chat_messages.chat_id and c.user_id = (select auth.uid())));


-- ---------------------------------------------------------------------------
-- Chat writes
--    SECURITY DEFINER because users can't write these tables, so each function
--    takes the user from auth.uid() and filters by it. The chat's row lock
--    keeps two tabs from writing to it at once.
-- ---------------------------------------------------------------------------

-- Adds a question to a chat, or to a new one when p_chat_id is null, and returns
-- the chat's id. p_mentions: [{ "type": "folder" | "recording", "id": uuid }].
create or replace function public.send_chat_message(
  p_content text,
  p_chat_id uuid default null,
  p_mentions jsonb default '[]'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_messages constant int := 500;
  c_max_mentions constant int := 20;
  v_uid uuid := (select auth.uid());
  v_content text := regexp_replace(coalesce(p_content, ''), '^\s+|\s+$', '', 'g');
  v_chat_id uuid := p_chat_id;
  v_mentions jsonb := '[]';
  v_mention jsonb;
  v_type text;
  v_id uuid;
  v_name text;
  v_started timestamptz;
  v_count int;
  v_seq int;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if char_length(v_content) not between 1 and 2000 then
    raise exception 'a message must be 1 to 2000 characters' using errcode = '22023';
  end if;
  if p_mentions is null or jsonb_typeof(p_mentions) <> 'array'
     or jsonb_array_length(p_mentions) > c_max_mentions then
    raise exception 'mentions must be an array of at most 20' using errcode = '22023';
  end if;

  -- The names are looked up here, so a stored mention always names a real item,
  -- and still can after that item is gone.
  for v_mention in select e.value from jsonb_array_elements(p_mentions) with ordinality e order by e.ordinality loop
    v_type := v_mention ->> 'type';
    if v_type is null or v_type not in ('folder', 'recording')
       or coalesce(v_mention ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'invalid mention' using errcode = '22023';
    end if;
    v_id := (v_mention ->> 'id')::uuid;
    continue when v_mentions @> jsonb_build_array(jsonb_build_object('type', v_type, 'id', v_id));

    if v_type = 'folder' then
      select f.name into v_name from public.folders f
      where f.id = v_id and f.user_id = v_uid and f.deleted_at is null;
    else
      select r.title into v_name from public.recordings r
      where r.id = v_id and r.user_id = v_uid and r.deleted_at is null;
    end if;
    if not found then
      raise exception 'a mentioned item is not available' using errcode = 'CH005';
    end if;
    v_mentions := v_mentions || jsonb_build_object('type', v_type, 'id', v_id, 'name', v_name);
  end loop;

  if v_chat_id is null then
    -- Titled from the first line of the first question.
    insert into public.chats (user_id, title)
    values (v_uid, rtrim(left(split_part(v_content, E'\n', 1), 100), E' \t\r'))
    returning id into v_chat_id;
  else
    select c.answer_started_at into v_started
    from public.chats c
    where c.id = v_chat_id and c.user_id = v_uid
    for update;
    if not found then
      raise exception 'chat not found' using errcode = 'P0002';
    end if;
    -- Otherwise the answer being written would land under the new question.
    if v_started > now() - interval '5 minutes' then
      raise exception 'an answer is being written' using errcode = 'CH002';
    end if;
  end if;

  select count(*), coalesce(max(m.seq), 0) + 1 into v_count, v_seq
  from public.chat_messages m where m.chat_id = v_chat_id;
  -- One is kept free for the answer.
  if v_count >= c_max_messages - 1 then
    raise exception 'chat is full' using errcode = 'CH004';
  end if;

  insert into public.chat_messages (chat_id, seq, role, content, mentions)
  values (v_chat_id, v_seq, 'user', v_content, v_mentions);

  -- Dropping an expired claim means its answer can no longer be stored.
  update public.chats c
  set updated_at = now(), answer_token = null, answer_started_at = null
  where c.id = v_chat_id;

  return v_chat_id;
end $$;

-- Reserves the chat's unanswered question and counts one answer against the
-- user's limit. Returns the token finish_chat_answer() needs. A claim that was
-- never finished (a closed tab) expires after 5 minutes.
create or replace function public.claim_chat_answer(p_chat_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_started timestamptz;
  v_role text;
  v_token uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select c.answer_started_at into v_started
  from public.chats c
  where c.id = p_chat_id and c.user_id = v_uid
  for update;
  if not found then
    raise exception 'chat not found' using errcode = 'P0002';
  end if;
  if v_started > now() - interval '5 minutes' then
    raise exception 'an answer is being written' using errcode = 'CH002';
  end if;

  select m.role into v_role
  from public.chat_messages m
  where m.chat_id = p_chat_id
  order by m.seq desc
  limit 1;
  if v_role is distinct from 'user' then
    raise exception 'nothing to answer' using errcode = 'CH003';
  end if;

  perform private.consume_quota('chat_answers');

  update public.chats c
  set answer_token = v_token, answer_started_at = now()
  where c.id = p_chat_id;

  return v_token;
end $$;

-- Stores the answer and releases the claim. Blank content only releases it (the
-- model failed). Returns false, and stores nothing, if the token no longer holds:
-- already finished, or replaced by a later claim or question.
create or replace function public.finish_chat_answer(
  p_chat_id uuid,
  p_token uuid,
  p_content text,
  p_status text default 'complete',
  p_context jsonb default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_token uuid;
  v_answer boolean := coalesce(p_content, '') ~ '\S';
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('complete', 'stopped') then
    raise exception 'invalid status' using errcode = '22023';
  end if;

  select c.answer_token into v_token
  from public.chats c
  where c.id = p_chat_id and c.user_id = v_uid
  for update;
  if not found then
    raise exception 'chat not found' using errcode = 'P0002';
  end if;
  if v_token is null or v_token is distinct from p_token then
    return false;
  end if;

  if v_answer then
    insert into public.chat_messages (chat_id, seq, role, content, status, context)
    select p_chat_id, max(m.seq) + 1, 'assistant', left(p_content, 100000), p_status, p_context
    from public.chat_messages m where m.chat_id = p_chat_id;
  end if;

  update public.chats c
  set answer_token = null,
      answer_started_at = null,
      updated_at = case when v_answer then now() else c.updated_at end
  where c.id = p_chat_id;

  return true;
end $$;

revoke execute on function public.send_chat_message(text, uuid, jsonb) from public, anon;
revoke execute on function public.claim_chat_answer(uuid) from public, anon;
revoke execute on function public.finish_chat_answer(uuid, uuid, text, text, jsonb) from public, anon;

grant execute on function public.send_chat_message(text, uuid, jsonb) to authenticated;
grant execute on function public.claim_chat_answer(uuid) to authenticated;
grant execute on function public.finish_chat_answer(uuid, uuid, text, text, jsonb) to authenticated;


-- ---------------------------------------------------------------------------
-- Chat context for a question
--    Two steps, so that only the text that will be sent is read out: sizes
--    first, then the chosen parts. Both run as the caller (RLS), leave out rows
--    in Trash and return one JSON value, which the API's row limit doesn't cut.
-- ---------------------------------------------------------------------------

-- The recordings a question covers: all of them when both arrays are empty,
-- otherwise those named and those under a named folder, at any depth. Names that
-- match nothing give an empty result, never everything.
--   { "total": how many are covered,
--     "recordings": the 500 newest, newest first: [{ id, title, path (folder
--       names from the top; [] = Home), created_at, duration, language, status,
--       chars (transcript length, with its times), summary_chars }] }
create or replace function public.get_chat_sources(
  p_folder_ids uuid[] default '{}',
  p_recording_ids uuid[] default '{}'
)
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_max_listed constant int := 500;
  v_uid uuid := (select auth.uid());
  v_everything boolean := coalesce(cardinality(p_folder_ids), 0) = 0
                          and coalesce(cardinality(p_recording_ids), 0) = 0;
  v_result json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  with recursive tree as (
    select f.id, array[f.name] as path
    from public.folders f
    where f.user_id = v_uid and f.deleted_at is null and f.parent_id is null
    union all
    select f.id, t.path || f.name
    from public.folders f join tree t on f.parent_id = t.id
    where f.user_id = v_uid and f.deleted_at is null
  ),
  chosen as (
    select f.id from public.folders f
    where f.id = any (p_folder_ids) and f.user_id = v_uid and f.deleted_at is null
    union
    select f.id from public.folders f join chosen c on f.parent_id = c.id
    where f.user_id = v_uid and f.deleted_at is null
  ),
  covered as (
    select r.id, r.title, r.folder_id, r.created_at, r.duration, r.language, r.status
    from public.recordings r
    where r.user_id = v_uid and r.deleted_at is null
      and (v_everything
           or r.id = any (p_recording_ids)
           or r.folder_id in (select c.id from chosen c))
  ),
  listed as (
    select * from covered order by created_at desc, id limit c_max_listed
  )
  select json_build_object(
    'total', (select count(*) from covered),
    'recordings', coalesce((
      select json_agg(json_build_object(
          'id', l.id,
          'title', l.title,
          'path', coalesce(to_json(t.path), '[]'::json),
          'created_at', l.created_at,
          'duration', coalesce(l.duration, 0),
          'language', l.language,
          'status', l.status,
          -- The stored length counts the times, 2 to 3% more than the plain text:
          -- taking them out of up to 500 transcripts just to count would be slow.
          -- Without a stored transcript (still recording, or too long to filter
          -- when saved) the chunks give the length.
          'chars', coalesce(
            char_length(a.timed_transcript),
            (select sum(char_length(c.transcript)) from public.chunks c where c.recording_id = l.id),
            0),
          'summary_chars', coalesce(char_length(a.summary), 0)
        ) order by l.created_at desc, l.id)
      from listed l
      left join tree t on t.id = l.folder_id
      left join public.recording_ai a on a.recording_id = l.id
    ), '[]'::json)
  ) into v_result;

  return v_result;
end $$;

-- The chosen text. p_requests: at most 500 of
--   { "id": recording, "head": characters from the start, "tail": from the end }
--   { "id": recording, "summary": true }
-- With "timed": true the first kind keeps the times of its paragraphs. A
-- recording that isn't saved yet, or is too long to filter, has none to keep.
-- Returns [{ id, head, tail, cut }]. A transcript that fits in head + tail comes
-- whole in head (cut false, tail ""). A summary comes in head. Recordings that
-- aren't the caller's or are in Trash are left out. Everything returned has been
-- through the profanity filter.
create or replace function public.get_chat_texts(p_requests jsonb)
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_filter_limit constant int := 1000000; -- filter_inappropriate_words()
  c_margin constant int := 200;
  v_uid uuid := (select auth.uid());
  v_request record;
  v_clean text;
  v_summary text;
  v_raw text;
  v_head text;
  v_tail text;
  v_cut boolean;
  v_result jsonb := '[]';
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_requests is null or jsonb_typeof(p_requests) <> 'array' or jsonb_array_length(p_requests) > 500 then
    raise exception 'requests must be an array of at most 500' using errcode = '22023';
  end if;

  for v_request in
    select distinct on (q.id)
           q.id,
           least(greatest(coalesce(q.head, 0), 0), c_filter_limit - c_margin) as head,
           least(greatest(coalesce(q.tail, 0), 0), c_filter_limit - c_margin) as tail,
           coalesce(q.summary, false) as summary,
           coalesce(q.timed, false) as timed
    from jsonb_to_recordset(p_requests) as q(id uuid, head int, tail int, summary boolean, timed boolean)
  loop
    select case when v_request.timed then a.timed_transcript else private.without_times(a.timed_transcript) end,
           a.summary
    into v_clean, v_summary
    from public.recordings r
    left join public.recording_ai a on a.recording_id = r.id
    where r.id = v_request.id and r.user_id = v_uid and r.deleted_at is null;
    continue when not found;

    v_tail := '';
    v_cut := false;
    if v_request.summary then
      continue when v_summary is null;
      v_head := v_summary; -- written from the filtered transcript
    else
      if v_clean is null then
        select btrim(string_agg(coalesce(c.transcript, ''), E'\n\n' order by c.chunk_index)) into v_raw
        from public.chunks c where c.recording_id = v_request.id;
        if coalesce(char_length(v_raw), 0) <= c_filter_limit then
          v_clean := public.filter_inappropriate_words(v_raw);
        end if;
      end if;

      if v_clean is null then
        -- Too long for one pass: filter each end with some to spare, so that a
        -- word split by the first cut is dropped by the second.
        v_head := left(public.filter_inappropriate_words(left(v_raw, v_request.head + c_margin)), v_request.head);
        v_tail := right(public.filter_inappropriate_words(right(v_raw, v_request.tail + c_margin)), v_request.tail);
        v_cut := true;
      elsif char_length(v_clean) <= v_request.head + v_request.tail then
        v_head := v_clean;
      else
        v_head := left(v_clean, v_request.head);
        v_tail := right(v_clean, v_request.tail);
        v_cut := true;
      end if;
    end if;

    v_result := v_result || jsonb_build_object('id', v_request.id, 'head', v_head, 'tail', v_tail, 'cut', v_cut);
  end loop;

  return v_result::json;
end $$;

revoke execute on function public.get_chat_sources(uuid[], uuid[]) from public, anon;
revoke execute on function public.get_chat_texts(jsonb) from public, anon;

grant execute on function public.get_chat_sources(uuid[], uuid[]) to authenticated;
grant execute on function public.get_chat_texts(jsonb) to authenticated;


-- ---------------------------------------------------------------------------
-- Passages. Written only by save_recording_index().
-- ---------------------------------------------------------------------------
create table public.recording_passages (
  recording_id uuid not null references public.recordings(id) on delete cascade,
  -- Always the recording's owner. Kept here so the policy and the ranking need
  -- no join, and so an account deletion reaches the rows directly.
  user_id uuid not null references auth.users(id) on delete cascade,
  seq int not null,
  -- Where the passage begins in the recording's filtered transcript without its times, in characters.
  start int not null,
  embedding extensions.halfvec(1024) not null,
  primary key (recording_id, seq),
  constraint recording_passages_seq check (seq >= 0),
  constraint recording_passages_start check (start >= 0)
);

create index idx_recording_passages_user on public.recording_passages (user_id);

alter table public.recording_passages enable row level security;
revoke all on public.recording_passages from public, anon, authenticated;
grant select on public.recording_passages to authenticated;

create policy "Users can view the passages of their recordings"
on public.recording_passages for select to authenticated
using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------
-- Replaces a recording's index. SECURITY DEFINER because users can't write the
-- index tables; it checks ownership itself.
--   p_passages  at most 3000 of { "seq": n, "start": n, "embedding": [1024 numbers] }
--               An empty array is valid: the recording is indexed and has nothing
--               to find (a transcript too short to cut), so it isn't tried again.
-- Raises P0002 for a recording that isn't the caller's, is in Trash, or has no
-- filtered transcript to have been indexed from.
-- ---------------------------------------------------------------------------
create function public.save_recording_index(
  p_recording_id uuid,
  p_passages jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_dimensions constant int := 1024;
  c_max_passages constant int := 3000;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_passages is null or jsonb_typeof(p_passages) <> 'array'
     or jsonb_array_length(p_passages) > c_max_passages then
    raise exception 'passages must be an array of at most %', c_max_passages using errcode = '22023';
  end if;
  -- Each element is checked before any is cast, so a bad one is a clear error
  -- and not whatever the cast happens to raise.
  if exists (
    select 1 from jsonb_array_elements(p_passages) as p(e)
    where jsonb_typeof(p.e) is distinct from 'object'
       or not coalesce((p.e ->> 'seq') ~ '^[0-9]{1,9}$', false)
       or not coalesce((p.e ->> 'start') ~ '^[0-9]{1,9}$', false)
       -- case, because the planner may run a condition before the one that guards it
       or not (case when jsonb_typeof(p.e -> 'embedding') = 'array'
                    then jsonb_array_length(p.e -> 'embedding') = c_dimensions
                    else false end)
  ) then
    raise exception 'each passage needs seq, start and an embedding of % numbers', c_dimensions using errcode = '22023';
  end if;

  -- The row lock keeps a save and a re-save of the recording from interleaving.
  perform 1
  from public.recordings r
  join public.recording_ai a on a.recording_id = r.id
  where r.id = p_recording_id and r.user_id = v_uid and r.deleted_at is null
    and a.timed_transcript is not null
  for update of r;
  if not found then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;

  delete from public.recording_passages where recording_id = p_recording_id;
  insert into public.recording_passages (recording_id, user_id, seq, start, embedding)
  select p_recording_id, v_uid, (p.e ->> 'seq')::int, (p.e ->> 'start')::int,
         (p.e -> 'embedding')::text::extensions.halfvec(1024)
  from jsonb_array_elements(p_passages) as p(e);

  update public.recording_ai set indexed_at = now() where recording_id = p_recording_id;
end;
$$;
revoke execute on function public.save_recording_index(uuid, jsonb) from public, anon;
grant  execute on function public.save_recording_index(uuid, jsonb) to authenticated;


-- ---------------------------------------------------------------------------
-- How close each of the caller's recordings is to a question.
--   p_query          the question's vector (1024 numbers)
--   p_recording_ids  the recordings to rank, at most 5000; others, foreign
--                    ones and those in Trash are left out
-- Returns one row per recording that has passages: the cosine distance of its
-- nearest passage (0 the same, 2 opposite). Recordings without passages are not
-- returned. Exact search, no approximate index: it only ever scans one user's
-- rows.
-- ---------------------------------------------------------------------------
create function public.rank_chat_sources(
  p_query extensions.halfvec,
  p_recording_ids uuid[]
)
returns table (id uuid, passage double precision)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_dimensions constant int := 1024;
  c_max_ids constant int := 5000;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_query is null or extensions.vector_dims(p_query) <> c_dimensions then
    raise exception 'the query must be a vector of % numbers', c_dimensions using errcode = '22023';
  end if;
  if p_recording_ids is null or cardinality(p_recording_ids) > c_max_ids then
    raise exception 'recording_ids must be an array of at most %', c_max_ids using errcode = '22023';
  end if;

  -- Every column is qualified: id and passage are also the result's variables.
  return query
  select r.id,
         min(p.embedding operator(extensions.<=>) p_query)::double precision
  from public.recordings r
  join public.recording_passages p on p.recording_id = r.id
  where r.id = any (p_recording_ids)
    and r.user_id = v_uid
    and r.deleted_at is null
  group by r.id;
end;
$$;
revoke execute on function public.rank_chat_sources(extensions.halfvec, uuid[]) from public, anon;
grant  execute on function public.rank_chat_sources(extensions.halfvec, uuid[]) to authenticated;


-- ---------------------------------------------------------------------------
-- The daily Trash cleanup. It runs in the database because the app only ever holds
--    the publishable key. Scheduling the same job name again replaces it.
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('purge-trash', '17 3 * * *', 'select private.purge_trash()');


-- =============================================================================
-- Usage limits
-- =============================================================================
-- Each user is on a plan ("free" without a subscription row), and the database
-- counts uses of it, not rows. Users read these tables and write none of them.
-- claim_chat_answer (above) counts with private.consume_quota.
--
-- Errors: QU001 the user's limit (DETAIL "day" or "month"), QU002 the app's.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Usage tables
-- ---------------------------------------------------------------------------

-- One column per limit; empty means unlimited.
create table public.plans (
  id text primary key,
  name text not null,
  chat_answers_per_day integer,
  recording_answers_per_day integer,
  summaries_per_day integer,
  recordings_per_day integer,
  recordings_per_month integer,
  planner_scans_per_day integer,
  constraint plans_limits check (
    least(chat_answers_per_day, recording_answers_per_day, summaries_per_day,
          recordings_per_day, recordings_per_month, planner_scans_per_day) >= 0
  )
);

insert into public.plans (id, name, chat_answers_per_day, recording_answers_per_day, summaries_per_day,
                          recordings_per_day, recordings_per_month, planner_scans_per_day)
values
  ('free', 'Free', 25, 50, 15, 10, 150, 15),
  ('plus', 'Plus', 100, 100, 30, 25, 400, 50),
  ('pro', 'Pro', 200, 200, 70, 50, 1000, 100);

-- Not a column of profiles, which users can update.
create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  updated_at timestamptz not null default now()
);

create trigger update_subscriptions_updated_at
before update on public.subscriptions
for each row execute function public.update_updated_at_column();

create table public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, -- UTC
  metric text not null,
  count integer not null,
  primary key (user_id, day, metric),
  constraint usage_metric check (
    metric in ('chat_answers', 'recording_answers', 'summaries', 'recordings', 'planner_scans')
  ),
  constraint usage_count check (count >= 0)
);

-- The model's free allocation is shared, so there is also one limit on the AI
-- requests of all users together. It holds one row.
create table private.app_limits (
  id boolean primary key default true,
  ai_requests_per_day integer, -- empty means unlimited
  constraint app_limits_single_row check (id),
  constraint app_limits_requests check (ai_requests_per_day >= 0)
);

insert into private.app_limits (ai_requests_per_day) values (500);

create table private.app_usage (
  day date primary key, -- UTC
  count integer not null,
  constraint app_usage_count check (count >= 0)
);


-- ---------------------------------------------------------------------------
-- Usage access
--    Supabase grants everything on new tables to the API roles, so start from
--    nothing.
-- ---------------------------------------------------------------------------
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage enable row level security;
alter table private.app_limits enable row level security;
alter table private.app_usage enable row level security;

revoke all on public.plans, public.subscriptions, public.usage from public, anon, authenticated;
revoke all on private.app_limits, private.app_usage from public, anon, authenticated;

grant select on public.plans, public.subscriptions, public.usage to authenticated;

create policy "Signed-in users can view the plans"
on public.plans for select to authenticated
using (true);

create policy "Users can view their own subscription"
on public.subscriptions for select to authenticated
using (user_id = (select auth.uid()));

create policy "Users can view their own usage"
on public.usage for select to authenticated
using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------
-- Counting
-- ---------------------------------------------------------------------------

-- Adds one use for the caller, or raises and adds nothing. Each count is checked
-- and raised in one statement, which locks its row until the transaction ends, so
-- parallel requests can't pass a limit together.
create or replace function private.consume_quota(p_metric text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day date := (now() at time zone 'utc')::date;
  v_plan public.plans;
  v_day_limit integer;
  v_month_limit integer;
  v_app_limit integer;
  v_added boolean;
  v_month_count bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select p.* into strict v_plan
  from public.plans p
  where p.id = coalesce((select s.plan_id from public.subscriptions s where s.user_id = v_uid), 'free');

  case p_metric
    when 'chat_answers' then v_day_limit := v_plan.chat_answers_per_day;
    when 'recording_answers' then v_day_limit := v_plan.recording_answers_per_day;
    when 'summaries' then v_day_limit := v_plan.summaries_per_day;
    when 'planner_scans' then v_day_limit := v_plan.planner_scans_per_day;
    when 'recordings' then
      v_day_limit := v_plan.recordings_per_day;
      v_month_limit := v_plan.recordings_per_month;
    else
      raise exception 'unknown metric' using errcode = '22023';
  end case;

  insert into public.usage as u (user_id, day, metric, count)
  select v_uid, v_day, p_metric, 1
  where v_day_limit is null or v_day_limit > 0
  on conflict (user_id, day, metric) do update set count = u.count + 1
  where v_day_limit is null or u.count < v_day_limit;
  v_added := found;

  -- Checked first: with both used up, the month's is the one that resets later.
  -- Read after the row above is locked, so it sees the requests that went before.
  if v_month_limit is not null then
    select coalesce(sum(u.count), 0) into v_month_count
    from public.usage u
    where u.user_id = v_uid and u.metric = p_metric
      and u.day between date_trunc('month', v_day)::date and v_day;
    if v_month_count + (case when v_added then 0 else 1 end) > v_month_limit then
      raise exception 'monthly limit reached' using errcode = 'QU001', detail = 'month';
    end if;
  end if;

  if not v_added then
    raise exception 'daily limit reached' using errcode = 'QU001', detail = 'day';
  end if;

  -- Everything but starting a recording is a request to the model.
  if p_metric <> 'recordings' then
    select l.ai_requests_per_day into v_app_limit from private.app_limits l;
    insert into private.app_usage as a (day, count)
    select v_day, 1
    where v_app_limit is null or v_app_limit > 0
    on conflict (day) do update set count = a.count + 1
    where v_app_limit is null or a.count < v_app_limit;
    if not found then
      raise exception 'the app has reached its daily limit' using errcode = 'QU002';
    end if;
  end if;
end $$;

revoke execute on function private.consume_quota(text) from public, anon, authenticated;

-- For the app's AI routes, which count before they call the model. The other
-- metrics are counted where their rows are written. A user who calls this
-- directly only uses up their own quota.
create or replace function public.consume_quota(p_metric text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_metric is null or p_metric not in ('recording_answers', 'summaries') then
    raise exception 'unknown metric' using errcode = '22023';
  end if;
  perform private.consume_quota(p_metric);
end $$;

revoke execute on function public.consume_quota(text) from public, anon;
grant execute on function public.consume_quota(text) to authenticated;

-- A trigger, because users can insert recordings without the app. Only starting
-- one is counted: saving, uploading and recovering update the row. Rows written
-- without a signed-in user (maintenance) have nobody to count against.
create or replace function private.count_new_recording()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    perform private.consume_quota('recordings');
  end if;
  return new;
end $$;

revoke execute on function private.count_new_recording() from public, anon, authenticated;

create trigger count_new_recording
before insert on public.recordings
for each row execute function private.count_new_recording();

-- The caller's plan with its limits (null = unlimited) and what is used today
-- and this month (UTC):
--   { "plan": "Free",
--     "metrics": [{ metric, day_limit, month_limit, day_used, month_used }] }
create or replace function public.get_my_limits()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day date := (now() at time zone 'utc')::date;
  v_result json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select json_build_object(
    'plan', p.name,
    'metrics', (
      select json_agg(json_build_object(
          'metric', m.metric,
          'day_limit', m.day_limit,
          'month_limit', m.month_limit,
          'day_used', (select coalesce(sum(u.count), 0) from public.usage u
                       where u.user_id = v_uid and u.metric = m.metric and u.day = v_day),
          'month_used', (select coalesce(sum(u.count), 0) from public.usage u
                         where u.user_id = v_uid and u.metric = m.metric
                           and u.day between date_trunc('month', v_day)::date and v_day)
        ) order by m.position)
      from (values
        (1, 'recordings', p.recordings_per_day, p.recordings_per_month),
        (2, 'chat_answers', p.chat_answers_per_day, null),
        (3, 'recording_answers', p.recording_answers_per_day, null),
        (4, 'summaries', p.summaries_per_day, null),
        (5, 'planner_scans', p.planner_scans_per_day, null)
      ) as m(position, metric, day_limit, month_limit)
    )
  ) into v_result
  from public.plans p
  where p.id = coalesce((select s.plan_id from public.subscriptions s where s.user_id = v_uid), 'free');

  return v_result;
end $$;

revoke execute on function public.get_my_limits() from public, anon;
grant execute on function public.get_my_limits() to authenticated;

-- =============================================================================
-- Planner
-- =============================================================================
-- Exams, quizzes, assignments and class preparation, the exam hints and which
-- transcripts have been scanned. A scan can only add suggestions and proposals.
--
-- Errors: P0002 not found, PL001 not saved yet, PL002 already scanned,
-- PL003 being scanned, plus QU001 and QU002.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- Planner tables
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
-- Planner access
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
-- Editing a suggestion confirms it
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
-- Scanning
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
-- Deleting a recording for good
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


-- -----------------------------------------------------------------------------
-- Delete account
--    SECURITY DEFINER because users can't delete from auth.users. No argument,
--    so a caller can only delete themselves; every table cascades. Returns the
--    ids of the recordings that went.
-- -----------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_recordings uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select coalesce(array_agg(r.id), '{}') into v_recordings
  from public.recordings r
  where r.user_id = v_uid;

  delete from auth.users u where u.id = v_uid;
  return v_recordings;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
