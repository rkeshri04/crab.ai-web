-- =============================================================================
-- Crab.ai database schema: consolidated READ-ONLY snapshot
-- =============================================================================
-- Source of truth: supabase/migrations/ (apply with `supabase db push`).
-- This file is the end state of those migrations in one readable script, for
-- reference and for bootstrapping a blank project. Do NOT edit it by hand
-- without adding a matching migration. It was checked to produce the same
-- schema as the migrations.
--
-- Last synced with: 20261206000000_trash.sql
-- =============================================================================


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
-- profiles (created automatically on signup)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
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
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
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

-- TEMPORARY legacy signature for the deployed Vite bundle. The argument is
-- IGNORED. Remove at the Next.js cutover (migration Step 6).
CREATE OR REPLACE FUNCTION public.get_dashboard_data(p_user_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN public.get_dashboard_data();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_dashboard_data(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_dashboard_data(uuid) TO authenticated;


-- -----------------------------------------------------------------------------
-- delete_folder(): deletes a folder and its subfolders and keeps every
-- recording, moved to the deleted folder's parent. What was in Trash stays
-- there. Runs as the caller. To be dropped once the app uses Trash.
-- -----------------------------------------------------------------------------
create or replace function public.delete_folder(p_folder_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_parent uuid;
  v_subtree uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select f.parent_id into v_parent
  from public.folders f
  where f.id = p_folder_id and f.user_id = v_uid and f.deleted_at is null;
  if not found then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;

  with recursive sub as (
    select p_folder_id as id
    union
    select f.id from public.folders f join sub s on f.parent_id = s.id
    where f.deleted_at is null
  )
  select array_agg(sub.id) into v_subtree from sub;

  -- Lock the subtree before moving recordings out of it. A recording being
  -- filed into it right now then either commits first (and is moved below) or
  -- fails because its folder is gone, instead of silently landing on Home.
  perform 1 from public.folders f where f.id = any (v_subtree) for update;

  update public.recordings r
  set folder_id = v_parent
  where r.folder_id = any (v_subtree) and r.user_id = v_uid;

  update public.folders f
  set parent_id = v_parent
  where f.parent_id = any (v_subtree) and f.user_id = v_uid and f.deleted_at is not null;

  delete from public.folders f where f.id = p_folder_id; -- subfolders cascade
end $$;

revoke execute on function public.delete_folder(uuid) from public, anon;
grant execute on function public.delete_folder(uuid) to authenticated;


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
-- recording_ai: filtered transcript + cached summary (read-only for users)
-- Written only by finalize_recording() and save_recording_summary().
-- Defined after finalize_recording(); plpgsql resolves the helper at call time.
-- -----------------------------------------------------------------------------
CREATE TABLE public.recording_ai (
  recording_id uuid PRIMARY KEY REFERENCES public.recordings(id) ON DELETE CASCADE,
  -- The transcript (chunks joined in order) with inappropriate words removed.
  -- NULL when there is no transcript text yet, or it is too long to filter.
  clean_transcript text,
  summary text,
  summary_updated_at timestamptz,
  CONSTRAINT recording_ai_summary_length CHECK (summary IS NULL OR char_length(summary) <= 100000)
);

ALTER TABLE public.recording_ai ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recording_ai FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.recording_ai TO authenticated;

CREATE POLICY "Users can view the AI cache of their recordings"
ON public.recording_ai FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.recordings r
               WHERE r.id = recording_ai.recording_id AND r.user_id = (SELECT auth.uid())));


-- Rebuilds the caller's clean transcript from the chunks and drops the old
-- summary (it was written for the old text). SECURITY DEFINER because users
-- can't write recording_ai; it checks ownership itself.
CREATE OR REPLACE FUNCTION private.refresh_recording_ai(p_recording_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_text text;
  v_clean text;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.recordings WHERE id = p_recording_id AND user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'recording not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT btrim(string_agg(COALESCE(c.transcript, ''), E'\n\n' ORDER BY c.chunk_index))
  INTO v_text
  FROM public.chunks c
  WHERE c.recording_id = p_recording_id;

  IF v_text IS NULL OR v_text = '' OR char_length(v_text) > 1000000 THEN
    v_clean := NULL;
  ELSE
    v_clean := public.filter_inappropriate_words(v_text);
  END IF;

  INSERT INTO public.recording_ai (recording_id, clean_transcript)
  VALUES (p_recording_id, v_clean)
  ON CONFLICT (recording_id) DO UPDATE
    SET clean_transcript = EXCLUDED.clean_transcript,
        summary = NULL,
        summary_updated_at = NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.refresh_recording_ai(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION private.refresh_recording_ai(uuid) TO authenticated;


-- Stores a generated summary for the caller's own recording. Does nothing for
-- anyone else's recording or one without a clean transcript.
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
    AND ra.clean_transcript IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_recording_summary(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.save_recording_summary(uuid, text) TO authenticated;


-- ---------------------------------------------------------------------------
-- The daily Trash cleanup. It runs in the database because the app only ever holds
--    the publishable key. Scheduling the same job name again replaces it.
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('purge-trash', '17 3 * * *', 'select private.purge_trash()');
