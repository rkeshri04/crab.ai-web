-- =============================================================================
-- Step 1 security hardening (see docs/migration-to-nextjs.md §3 and §5 Step 1)
-- =============================================================================
-- Fixes: C1 (get_dashboard_data data leak), H2 (ai_conversations hijack),
--        M3 (input limits), M4 (cross-user folder references),
--        L2 (non-atomic finalize, duplicate chunks), L3 (function hygiene).
-- Adds:  private.inappropriate_words + public.filter_inappropriate_words().
--
-- Backward compatible with the currently deployed Vite client:
--   * get_dashboard_data(p_user_id) keeps its signature (the argument is now ignored).
--   * All table shapes are unchanged; only policies and constraints are tightened.
--
-- New CHECK constraints are added NOT VALID: they apply to every new write but
-- never fail on existing rows. After running the pre-flight queries at the end
-- of this file, validate them with the commented ALTER ... VALIDATE statements.
--
-- Runs in a single transaction (supabase db push wraps each migration).
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 0. Clean up data that the new rules would reject (bad data only)
-- ---------------------------------------------------------------------------

-- H2: conversation rows whose owner is not the recording's owner. These can
-- only come from the hijack bug. The real owner can't read them (RLS), and
-- they block the owner's own history from saving.
DELETE FROM public.ai_conversations ac
USING public.recordings r
WHERE r.id = ac.recording_id
  AND r.user_id <> ac.user_id;

-- M4: recordings that point at a folder belonging to someone else.
UPDATE public.recordings r
SET folder_id = NULL
FROM public.folders f
WHERE f.id = r.folder_id
  AND f.user_id <> r.user_id;

-- M4: folders whose parent belongs to someone else.
UPDATE public.folders child
SET parent_id = NULL
FROM public.folders parent
WHERE parent.id = child.parent_id
  AND parent.user_id <> child.user_id;

-- L2: exact duplicate chunks (same recording, index and text), keeping the oldest.
-- If NON-identical duplicates exist, the unique constraint below fails and the
-- whole migration rolls back without changing anything. Investigate with the
-- pre-flight query at the bottom of this file.
DELETE FROM public.chunks c
USING public.chunks d
WHERE c.recording_id = d.recording_id
  AND c.chunk_index = d.chunk_index
  AND c.transcript IS NOT DISTINCT FROM d.transcript
  AND (c.created_at, c.id) > (d.created_at, d.id);


-- ---------------------------------------------------------------------------
-- 1. Constraints and indexes
-- ---------------------------------------------------------------------------

ALTER TABLE public.chunks
  ADD CONSTRAINT chunks_recording_id_chunk_index_key UNIQUE (recording_id, chunk_index);

-- The unique constraint's index leads with recording_id, so this one is redundant.
DROP INDEX IF EXISTS public.idx_chunks_recording_id;

CREATE INDEX IF NOT EXISTS idx_recordings_folder_id ON public.recordings(folder_id);

-- M3: input limits (NOT VALID = enforced on new writes only; validate later)
ALTER TABLE public.recordings
  ADD CONSTRAINT recordings_title_length   CHECK (char_length(title) BETWEEN 1 AND 200) NOT VALID,
  ADD CONSTRAINT recordings_language_check CHECK (language IN ('en', 'es', 'fr', 'de', 'ja')) NOT VALID,
  ADD CONSTRAINT recordings_duration_range CHECK (duration IS NULL OR duration BETWEEN 0 AND 86400) NOT VALID;

ALTER TABLE public.folders
  ADD CONSTRAINT folders_name_length CHECK (char_length(name) BETWEEN 1 AND 100) NOT VALID;

ALTER TABLE public.chunks
  ADD CONSTRAINT chunks_chunk_index_nonnegative CHECK (chunk_index >= 0) NOT VALID,
  ADD CONSTRAINT chunks_transcript_length CHECK (transcript IS NULL OR char_length(transcript) <= 200000) NOT VALID;

ALTER TABLE public.ai_conversations
  ADD CONSTRAINT ai_conversations_messages_is_array CHECK (jsonb_typeof(messages) = 'array') NOT VALID,
  ADD CONSTRAINT ai_conversations_messages_size     CHECK (octet_length(messages::text) <= 2000000) NOT VALID;


-- ---------------------------------------------------------------------------
-- 1b. "private" schema: NOT exposed through the Data API (only "public" is).
--     Holds helpers and data clients must never reach directly.
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
-- authenticated needs USAGE only so RLS policies can call the helper below.
-- Tables in this schema still grant nothing to authenticated.
GRANT USAGE ON SCHEMA private TO authenticated;

-- A folders policy can't query folders directly (infinite recursion), so the
-- parent-ownership check goes through this SECURITY DEFINER helper. It only
-- answers "does the CALLER own this folder?".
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


-- ---------------------------------------------------------------------------
-- 2. RLS policies: rewritten with (select auth.uid()), scoped TO authenticated,
--    and explicit WITH CHECK on every UPDATE.
-- ---------------------------------------------------------------------------

-- folders ------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view their own folders"   ON public.folders;
DROP POLICY IF EXISTS "Users can create their own folders" ON public.folders;
DROP POLICY IF EXISTS "Users can update their own folders" ON public.folders;
DROP POLICY IF EXISTS "Users can delete their own folders" ON public.folders;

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

-- recordings ---------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view their own recordings"   ON public.recordings;
DROP POLICY IF EXISTS "Users can create their own recordings" ON public.recordings;
DROP POLICY IF EXISTS "Users can update their own recordings" ON public.recordings;
DROP POLICY IF EXISTS "Users can delete their own recordings" ON public.recordings;

CREATE POLICY "Users can view their own recordings"
ON public.recordings FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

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

-- chunks -------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view chunks of their recordings"    ON public.chunks;
DROP POLICY IF EXISTS "Users can create chunks for their recordings" ON public.chunks;
DROP POLICY IF EXISTS "Users can update chunks of their recordings"  ON public.chunks;
DROP POLICY IF EXISTS "Users can delete chunks of their recordings"  ON public.chunks;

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

-- profiles -----------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view their own profile"   ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;

CREATE POLICY "Users can view their own profile"
ON public.profiles FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()));

CREATE POLICY "Users can update their own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));

-- ai_conversations (H2) ----------------------------------------------------
DROP POLICY IF EXISTS "Users can view their own ai conversations"   ON public.ai_conversations;
DROP POLICY IF EXISTS "Users can insert their own ai conversations" ON public.ai_conversations;
DROP POLICY IF EXISTS "Users can update their own ai conversations" ON public.ai_conversations;
DROP POLICY IF EXISTS "Users can delete their own ai conversations" ON public.ai_conversations;

CREATE POLICY "Users can view their own ai conversations"
ON public.ai_conversations FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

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


-- ---------------------------------------------------------------------------
-- 3. Trigger functions (L3): fixed search_path, no unnecessary SECURITY DEFINER
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.update_updated_at_column()           SECURITY INVOKER SET search_path = '';
ALTER FUNCTION public.update_ai_conversations_updated_at() SET search_path = '';
-- Must stay SECURITY DEFINER: it inserts into public.profiles on behalf of the auth system.
-- Its body already schema-qualifies public.profiles.
ALTER FUNCTION public.handle_new_user_profile()            SET search_path = '';

-- Trigger functions are never meant to be called through the API.
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column()           FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_ai_conversations_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_profile()            FROM PUBLIC, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. get_dashboard_data (C1)
-- ---------------------------------------------------------------------------
-- New no-argument version: always returns the CALLER's data. SECURITY INVOKER,
-- so RLS applies as a second layer on top of the explicit user filter.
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
  WHERE f.user_id = v_uid;

  -- Same behavior as before: no folders means no recordings are returned.
  IF v_folders::text = '[]' THEN
    RETURN json_build_object('folders', '[]'::json, 'recordings', '[]'::json);
  END IF;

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
    WHERE ch.recording_id = r.id AND ch.chunk_index = 0
    LIMIT 1
  ) c ON true
  WHERE r.user_id = v_uid;

  RETURN json_build_object('folders', v_folders, 'recordings', v_recordings);
END;
$$;

-- Legacy signature kept ONLY so the deployed Vite bundle keeps working.
-- The argument is ignored. Drop this function at cutover (Step 6).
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

REVOKE EXECUTE ON FUNCTION public.get_dashboard_data()     FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_dashboard_data(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_dashboard_data()     TO authenticated;
GRANT  EXECUTE ON FUNCTION public.get_dashboard_data(uuid) TO authenticated;


-- ---------------------------------------------------------------------------
-- 5. finalize_recording (L2): insert chunks and mark ready in ONE transaction.
--    Idempotent: retrying with the same chunks updates instead of duplicating.
--    p_chunks: [{ "chunk_index": 0, "transcript": "...", "start_time": 0, "end_time": 30 }, ...]
-- ---------------------------------------------------------------------------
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

  -- Ownership check (RLS also enforces it); locks the row against concurrent finalizes.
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
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finalize_recording(uuid, integer, jsonb) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.finalize_recording(uuid, integer, jsonb) TO authenticated;


-- ---------------------------------------------------------------------------
-- 6. Profanity word list: a table the API can't reach, plus a filter function
-- ---------------------------------------------------------------------------
-- The list lives in a schema that is NOT exposed through the Data API, so
-- clients can never download it. Manage words in the dashboard's Table Editor
-- (schema "private") or with SQL:
--   insert into private.inappropriate_words (word) values ('example') on conflict do nothing;
CREATE TABLE IF NOT EXISTS private.inappropriate_words (
  word text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inappropriate_words_word_length CHECK (char_length(btrim(word)) BETWEEN 1 AND 100)
);
ALTER TABLE private.inappropriate_words ENABLE ROW LEVEL SECURITY;  -- defense in depth; no policies
REVOKE ALL ON private.inappropriate_words FROM PUBLIC, anon, authenticated;

-- Server-side version of the old client filter (src/lib/utils.ts):
-- removes whole-word, case-insensitive matches, then collapses runs of
-- whitespace and trims. Words are regex-escaped (the old code didn't escape them).
-- SECURITY DEFINER is required to read the private list. The function returns
-- only the cleaned text, never the list itself.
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


-- =============================================================================
-- Post-migration (run by hand in the SQL editor; not part of this migration)
-- =============================================================================
-- Pre-flight: rows that would violate the NOT VALID constraints
--   select id, char_length(title) from public.recordings where char_length(title) not between 1 and 200;
--   select id, language from public.recordings where language not in ('en','es','fr','de','ja');
--   select id, duration from public.recordings where duration is not null and duration not between 0 and 86400;
--   select id, char_length(name) from public.folders where char_length(name) not between 1 and 100;
--   select id from public.chunks where chunk_index < 0 or char_length(transcript) > 200000;
--   select recording_id from public.ai_conversations
--     where jsonb_typeof(messages) <> 'array' or octet_length(messages::text) > 2000000;
-- If the migration failed on the unique constraint, find the non-identical duplicates:
--   select recording_id, chunk_index, count(*) from public.chunks group by 1,2 having count(*) > 1;
-- Once all of the above return nothing:
--   alter table public.recordings       validate constraint recordings_title_length;
--   alter table public.recordings       validate constraint recordings_language_check;
--   alter table public.recordings       validate constraint recordings_duration_range;
--   alter table public.folders          validate constraint folders_name_length;
--   alter table public.chunks           validate constraint chunks_chunk_index_nonnegative;
--   alter table public.chunks           validate constraint chunks_transcript_length;
--   alter table public.ai_conversations validate constraint ai_conversations_messages_is_array;
--   alter table public.ai_conversations validate constraint ai_conversations_messages_size;
