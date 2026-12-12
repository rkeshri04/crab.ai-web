-- =============================================================================
-- Lecture routing: the index that finds the lectures a chat question is about
-- (see docs/plans/lecture-routing-implementation.md, Phase 4)
-- =============================================================================
-- Every recording can have an index card (a short description of the lecture)
-- and passages (overlapping pieces of its transcript), each stored as a vector.
-- rank_chat_sources() returns how close each recording's best card and best
-- passage are to a question, and the app orders the lectures by that.
--
-- The vectors are 1024 numbers (bge-m3), stored as halfvec (2 KB each). A
-- passage keeps its vector and its position in the filtered transcript, not its
-- text: the transcript is already stored once.
--
-- Backward compatible with the deployed app: nothing reads or writes the new
-- objects yet, and the only change to an existing function is that saving a
-- recording again also clears its index. Runs in a single transaction.
--
-- Errors the app maps to messages:
--   P0002  no such recording: not the caller's, gone, in Trash, or no transcript
--   22023  malformed input
-- =============================================================================

create extension if not exists vector with schema extensions;


-- ---------------------------------------------------------------------------
-- The card, beside the summary. Users read it and can't write it.
-- ---------------------------------------------------------------------------
alter table public.recording_ai
  add column index_card text,
  add column index_card_embedding extensions.halfvec(1024),
  add constraint recording_ai_index_card_length
    check (index_card is null or char_length(index_card) <= 800),
  -- A card and its vector are stored together or not at all.
  add constraint recording_ai_index_card_pair
    check ((index_card is null) = (index_card_embedding is null));


-- ---------------------------------------------------------------------------
-- Passages. Written only by save_recording_index().
-- ---------------------------------------------------------------------------
create table public.recording_passages (
  recording_id uuid not null references public.recordings(id) on delete cascade,
  -- Always the recording's owner. Kept here so the policy and the ranking need
  -- no join, and so an account deletion reaches the rows directly.
  user_id uuid not null references auth.users(id) on delete cascade,
  seq int not null,
  -- Where the passage begins in the recording's clean transcript, in characters.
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
-- Saving a recording again clears its index with its summary: both were made
-- from the old text. Same function as before, plus the three lines for the index.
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
        index_card = null,
        index_card_embedding = null;

  delete from public.recording_passages where recording_id = p_recording_id;
end;
$$;
revoke execute on function private.refresh_recording_ai(uuid) from public, anon;
grant  execute on function private.refresh_recording_ai(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- Replaces a recording's index. SECURITY DEFINER because users can't write the
-- index tables; it checks ownership itself.
--   p_card, p_card_embedding  both null for no card
--   p_passages  at most 3000 of { "seq": n, "start": n, "embedding": [1024 numbers] }
-- Raises P0002 for a recording that isn't the caller's, is in Trash, or has no
-- filtered transcript to have been indexed from.
-- ---------------------------------------------------------------------------
create or replace function public.save_recording_index(
  p_recording_id uuid,
  p_card text,
  p_card_embedding extensions.halfvec,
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

  if (p_card is null) <> (p_card_embedding is null)
     or (p_card is not null and btrim(p_card) = '')
     or (p_card_embedding is not null and extensions.vector_dims(p_card_embedding) <> c_dimensions) then
    raise exception 'a card needs text and a vector of % numbers, or neither', c_dimensions using errcode = '22023';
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

  update public.recording_ai
  set index_card = p_card, index_card_embedding = p_card_embedding
  where recording_id = p_recording_id;

  delete from public.recording_passages where recording_id = p_recording_id;
  insert into public.recording_passages (recording_id, user_id, seq, start, embedding)
  select p_recording_id, v_uid, (p.e ->> 'seq')::int, (p.e ->> 'start')::int,
         (p.e -> 'embedding')::text::extensions.halfvec(1024)
  from jsonb_array_elements(p_passages) as p(e);
end;
$$;
revoke execute on function public.save_recording_index(uuid, text, extensions.halfvec, jsonb) from public, anon;
grant  execute on function public.save_recording_index(uuid, text, extensions.halfvec, jsonb) to authenticated;


-- ---------------------------------------------------------------------------
-- How close each of the caller's recordings is to a question.
--   p_query          the question's vector (1024 numbers)
--   p_recording_ids  the recordings to rank, at most 5000; others, foreign
--                    ones and those in Trash are left out
-- Returns one row per recording that has a card or passages: the cosine distance
-- of its card and of its nearest passage (0 the same, 2 opposite; null where it
-- has none). Recordings without an index are not returned. Exact search, no
-- approximate index: it only ever scans one user's rows.
-- ---------------------------------------------------------------------------
create or replace function public.rank_chat_sources(
  p_query extensions.halfvec,
  p_recording_ids uuid[]
)
returns table (id uuid, card double precision, passage double precision)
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

  return query
  select r.id,
         (a.index_card_embedding operator(extensions.<=>) p_query)::double precision,
         (select min(p.embedding operator(extensions.<=>) p_query)::double precision
          from public.recording_passages p
          where p.recording_id = r.id)
  from public.recordings r
  left join public.recording_ai a on a.recording_id = r.id
  where r.id = any (p_recording_ids)
    and r.user_id = v_uid
    and r.deleted_at is null
    and (a.index_card_embedding is not null
         or exists (select 1 from public.recording_passages p where p.recording_id = r.id));
end;
$$;
revoke execute on function public.rank_chat_sources(extensions.halfvec, uuid[]) from public, anon;
grant  execute on function public.rank_chat_sources(extensions.halfvec, uuid[]) to authenticated;
