-- =============================================================================
-- AI cache: the profanity-filtered transcript and the cached summary
-- =============================================================================
-- Before: every AI message loaded every chunk and ran the profanity filter over
-- the whole transcript, and every "Summarize" click paid for a full model run.
-- Now finalize_recording() filters the transcript once and stores it in
-- public.recording_ai, and the summary is stored there after it is generated.
--
-- recording_ai is read-only for users. Nothing a client sends can end up in
-- clean_transcript (it is computed here from the chunks), so a user can't
-- bypass the profanity filter by writing to it.
-- =============================================================================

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


-- finalize_recording(): same as before, plus the clean transcript refresh.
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


-- Existing recordings: fill the clean transcript once (summaries are made on first use).
INSERT INTO public.recording_ai (recording_id, clean_transcript)
SELECT r.id, public.filter_inappropriate_words(t.text)
FROM public.recordings r
CROSS JOIN LATERAL (
  SELECT btrim(string_agg(COALESCE(c.transcript, ''), E'\n\n' ORDER BY c.chunk_index)) AS text
  FROM public.chunks c
  WHERE c.recording_id = r.id
) t
WHERE t.text IS NOT NULL AND t.text <> '' AND char_length(t.text) <= 1000000
ON CONFLICT (recording_id) DO NOTHING;
