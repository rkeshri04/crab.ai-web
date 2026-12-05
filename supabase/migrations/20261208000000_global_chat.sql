-- =============================================================================
-- Chat across all recordings (see docs/plans/global-chat-implementation.md,
-- Phase 1)
-- =============================================================================
-- Saved chats, their messages and a daily count of answers per user.
--
-- Users read their own rows, and may rename or delete a chat. Messages and the
-- count are written only by the functions below.
--
-- Backward compatible with the deployed app: nothing existing changes. Runs in
-- a single transaction.
--
-- Errors the app maps to messages:
--   P0002  the chat isn't the caller's, or is gone
--   CH001  the day's answers are used up
--   CH002  an answer is already being written in this chat
--   CH003  there is no unanswered question
--   CH004  the chat is full
--   CH005  something mentioned isn't the caller's, or is gone or in Trash
--   22023  malformed input
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Tables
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

create table public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, -- UTC
  answers integer not null,
  primary key (user_id, day),
  constraint ai_usage_answers check (answers >= 0)
);


-- ---------------------------------------------------------------------------
-- 2. Access
--    Supabase grants everything on new tables to the API roles, so start from
--    nothing.
-- ---------------------------------------------------------------------------
alter table public.chats enable row level security;
alter table public.chat_messages enable row level security;
alter table public.ai_usage enable row level security;

revoke all on public.chats, public.chat_messages, public.ai_usage from public, anon, authenticated;

grant select, delete on public.chats to authenticated;
grant update (title) on public.chats to authenticated;
grant select on public.chat_messages, public.ai_usage to authenticated;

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

create policy "Users can view their own AI usage"
on public.ai_usage for select to authenticated
using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------
-- 3. Writing
--    SECURITY DEFINER because users can't write these tables, so each function
--    takes the user from auth.uid() and filters by it. The chat's row lock
--    keeps two tabs from writing to it at once.
-- ---------------------------------------------------------------------------

-- Answers one user may ask for per UTC day. To change the limit, replace this
-- function in a new migration.
create or replace function private.chat_daily_limit()
returns integer
language sql
immutable
set search_path = ''
as $$ select 50 $$;

revoke execute on function private.chat_daily_limit() from public, anon, authenticated;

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
-- day's limit. Returns the token finish_chat_answer() needs. A claim that was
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
  v_limit int := private.chat_daily_limit();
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

  -- One statement, so that claims in different chats can't pass the limit together.
  insert into public.ai_usage as u (user_id, day, answers)
  values (v_uid, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set answers = u.answers + 1
  where u.answers < v_limit;
  if not found then
    raise exception 'daily limit reached' using errcode = 'CH001';
  end if;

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
-- 4. Context for a question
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
--       chars (transcript length), summary_chars }] }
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
          -- Without a stored transcript (still recording, or too long to filter
          -- when saved) the chunks give the length.
          'chars', coalesce(
            char_length(a.clean_transcript),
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
           coalesce(q.summary, false) as summary
    from jsonb_to_recordset(p_requests) as q(id uuid, head int, tail int, summary boolean)
  loop
    select a.clean_transcript, a.summary into v_clean, v_summary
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
