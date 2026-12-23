-- =============================================================================
-- A transcript with times, for answers that say when something was said
-- (see docs/plans/timed-citations-implementation.md, Phase 2)
-- =============================================================================
-- The filtered transcript in recording_ai now starts each paragraph with its
-- time: timed_transcript replaces clean_transcript. Whoever needs plain text
-- (the search index, the Planner scan, summaries) takes the times out.
--
-- NOT backward compatible: an app from before this reads clean_transcript. Deploy
-- the app right after pushing it. Runs in a single transaction, during which
-- saving a recording and asking a question wait.
-- =============================================================================

alter table public.recording_ai add column timed_transcript text;


-- ---------------------------------------------------------------------------
-- The filtered transcript of a recording with the time of each paragraph:
--   [0:00] Today we look at the cell membrane. [0:31] It is made of ...
-- Paragraphs, trimming and times must match transcriptParagraphs() and
-- formatDuration() in the app, so that a cited time is one the user can see.
-- NULL without any speech, or when it is too long to filter. Checks no
-- ownership, so no API role can call it.
-- ---------------------------------------------------------------------------
create or replace function private.timed_transcript(p_recording_id uuid)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_paragraph_seconds constant int := 30;
  c_filter_limit constant int := 1000000; -- filter_inappropriate_words()
  -- What trim() removes in JavaScript; btrim() alone removes only spaces.
  c_blank constant text := E' \t\n\u000b\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
  v_chunk record;
  v_paragraph_start bigint; -- so that no two integer times overflow when subtracted
  v_parts text[] := '{}';
  v_text text;
begin
  for v_chunk in
    select c.start_time, btrim(c.transcript, c_blank) as text
    from public.chunks c
    where c.recording_id = p_recording_id and btrim(c.transcript, c_blank) <> ''
    order by c.chunk_index
  loop
    if v_paragraph_start is null or v_chunk.start_time - v_paragraph_start >= c_paragraph_seconds then
      v_paragraph_start := v_chunk.start_time;
      v_parts := v_parts || format('[%s:%s]', v_chunk.start_time / 60, lpad((v_chunk.start_time % 60)::text, 2, '0'));
    end if;
    v_parts := v_parts || v_chunk.text;
  end loop;

  -- The filter turns paragraph breaks into spaces, so the times go in before it.
  v_text := array_to_string(v_parts, ' ');
  if v_text = '' or char_length(v_text) > c_filter_limit then
    return null;
  end if;
  return public.filter_inappropriate_words(v_text);
end;
$$;
revoke execute on function private.timed_transcript(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- A timed transcript as plain text. Must remove what withoutTimes() in the app
-- does. The digits are optional because the word filter also runs over the times:
-- a listed number turns [69:00] into [:00].
-- ---------------------------------------------------------------------------
create or replace function private.without_times(p_text text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select btrim(regexp_replace(p_text, '\[\d*:\d*\] ?', '', 'g'));
$$;
revoke execute on function private.without_times(text) from public, anon;
grant  execute on function private.without_times(text) to authenticated;


-- ---------------------------------------------------------------------------
-- Saving a recording stores the timed transcript instead of the plain one. The
-- grants of this function and those below are unchanged.
-- ---------------------------------------------------------------------------
create or replace function private.refresh_recording_ai(p_recording_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (
    select 1 from public.recordings where id = p_recording_id and user_id = v_uid
  ) then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;

  insert into public.recording_ai (recording_id, timed_transcript)
  values (p_recording_id, private.timed_transcript(p_recording_id))
  on conflict (recording_id) do update
    set timed_transcript = excluded.timed_transcript,
        summary = null,
        summary_updated_at = null,
        indexed_at = null;

  delete from public.recording_passages where recording_id = p_recording_id;
end;
$$;


-- ---------------------------------------------------------------------------
-- The summary and the index need a filtered transcript, which is now the timed
-- one. Otherwise unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.save_recording_summary(p_recording_id uuid, p_summary text)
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

  update public.recording_ai ra
  set summary = p_summary, summary_updated_at = now()
  from public.recordings r
  where ra.recording_id = p_recording_id
    and r.id = ra.recording_id
    and r.user_id = v_uid
    and ra.timed_transcript is not null;
end;
$$;

create or replace function public.save_recording_index(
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


-- ---------------------------------------------------------------------------
-- get_chat_sources: sizes come from the timed transcript.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- get_chat_texts: a request with "timed": true keeps the times. Without it the
-- text is plain, as before.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- Existing recordings get times and keep their summary. An index stays valid as
-- long as the plain text it was made from is the same; the few whose text differs
-- (a listed phrase split between two chunks is now removed) are indexed again.
-- ---------------------------------------------------------------------------
update public.recording_ai
set timed_transcript = private.timed_transcript(recording_id);

delete from public.recording_passages p
using public.recording_ai a
where a.recording_id = p.recording_id
  and private.without_times(a.timed_transcript) is distinct from a.clean_transcript;

update public.recording_ai
set indexed_at = null
where indexed_at is not null
  and private.without_times(timed_transcript) is distinct from clean_transcript;

alter table public.recording_ai drop column clean_transcript;
