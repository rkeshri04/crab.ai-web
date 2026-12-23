-- Saves a question and its answer by adding them to the recording's stored
-- conversation. The app used to write the whole conversation back, so two
-- questions asked at the same time could erase one another.

-- Runs as the caller, so the policies of ai_conversations decide: another
-- user's recording raises 42501. The row lock taken by the upsert makes a second
-- save wait for the first and add to its result.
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
