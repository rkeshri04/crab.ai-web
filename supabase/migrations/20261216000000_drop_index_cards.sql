-- =============================================================================
-- Lecture routing without index cards
-- (see docs/plans/lecture-routing-implementation.md, Phase 7)
-- =============================================================================
-- A lecture is now found only by its passages, ranked by its nearest one. On two
-- held-out sets the cards sent the same lectures as the passages alone, so the
-- card text, its vector and the model call that wrote it all go.
--
-- Without a card, the card's vector can no longer say that a lecture was indexed:
-- a lecture may have no passages (a transcript too short to cut). recording_ai
-- gets indexed_at instead, set when the index is saved and cleared when the
-- recording is saved again.
--
-- Not backward compatible with the app that has the cards (Phases 5 and 6): it
-- calls save_recording_index() and rank_chat_sources() with their old arguments
-- and results. The deployed app doesn't call either, so only localhost is
-- affected. Runs in a single transaction.
--
-- Errors the app maps to messages (unchanged):
--   P0002  no such recording: not the caller's, gone, in Trash, or no transcript
--   22023  malformed input
-- =============================================================================


-- ---------------------------------------------------------------------------
-- indexed_at replaces the card as the sign that a recording has an index.
-- Recordings that already have passages count as indexed, so they aren't
-- indexed again. Users read it with the rest of the row and can't write it.
-- ---------------------------------------------------------------------------
alter table public.recording_ai add column indexed_at timestamptz;

update public.recording_ai a
set indexed_at = now()
where exists (select 1 from public.recording_passages p where p.recording_id = a.recording_id);

alter table public.recording_ai
  drop constraint recording_ai_index_card_length,
  drop constraint recording_ai_index_card_pair,
  drop column index_card,
  drop column index_card_embedding;


-- ---------------------------------------------------------------------------
-- Saving a recording again clears its index with its summary: both were made
-- from the old text. Same function as before, with indexed_at in place of the
-- card columns.
-- ---------------------------------------------------------------------------
create or replace function private.refresh_recording_ai(p_recording_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_text text;
  v_clean text;
begin
  if v_uid is null or not exists (
    select 1 from public.recordings where id = p_recording_id and user_id = v_uid
  ) then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;

  select btrim(string_agg(coalesce(c.transcript, ''), E'\n\n' order by c.chunk_index))
  into v_text
  from public.chunks c
  where c.recording_id = p_recording_id;

  if v_text is null or v_text = '' or char_length(v_text) > 1000000 then
    v_clean := null;
  else
    v_clean := public.filter_inappropriate_words(v_text);
  end if;

  insert into public.recording_ai (recording_id, clean_transcript)
  values (p_recording_id, v_clean)
  on conflict (recording_id) do update
    set clean_transcript = excluded.clean_transcript,
        summary = null,
        summary_updated_at = null,
        indexed_at = null;

  delete from public.recording_passages where recording_id = p_recording_id;
end;
$$;
revoke execute on function private.refresh_recording_ai(uuid) from public, anon;
grant  execute on function private.refresh_recording_ai(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- Replaces a recording's index. SECURITY DEFINER because users can't write the
-- index tables; it checks ownership itself.
--   p_passages  at most 3000 of { "seq": n, "start": n, "embedding": [1024 numbers] }
--               An empty array is valid: the recording is indexed and has nothing
--               to find (a transcript too short to cut), so it isn't tried again.
-- Raises P0002 for a recording that isn't the caller's, is in Trash, or has no
-- filtered transcript to have been indexed from.
-- ---------------------------------------------------------------------------
-- The argument list changes, so create or replace would leave the old function
-- callable beside the new one.
drop function public.save_recording_index(uuid, text, extensions.halfvec, jsonb);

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
    and a.clean_transcript is not null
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
-- The result's columns change, so create or replace can't be used.
drop function public.rank_chat_sources(extensions.halfvec, uuid[]);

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
