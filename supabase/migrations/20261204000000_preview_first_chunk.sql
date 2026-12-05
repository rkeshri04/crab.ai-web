-- The dashboard preview is the recording's first chunk, whatever its index: a
-- recording resumed before any text was uploaded has no chunk 0.
-- Same function as in 20261130000100_security_hardening.sql otherwise
-- (CREATE OR REPLACE keeps its grants).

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
    WHERE ch.recording_id = r.id
    ORDER BY ch.chunk_index
    LIMIT 1
  ) c ON true
  WHERE r.user_id = v_uid;

  RETURN json_build_object('folders', v_folders, 'recordings', v_recordings);
END;
$$;
