-- One conversation per recording. The baseline makes recording_id the primary
-- key of ai_conversations, but the hosted table was created before it with a
-- wider key, so append_ai_messages found no key to match on (42P10) and saved
-- nothing. A database built from these migrations already has the right key.
--
-- Nothing is deleted: should a recording have two conversations, this fails and
-- leaves the table as it was.
do $$
declare
  v_key name;
  v_columns name[];
begin
  select c.conname, array_agg(a.attname)
  into v_key, v_columns
  from pg_catalog.pg_constraint c
  join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.conrelid = 'public.ai_conversations'::regclass and c.contype = 'p'
  group by c.conname;

  if v_columns = array['recording_id']::name[] then
    return;
  end if;
  if v_key is not null then
    execute format('alter table public.ai_conversations drop constraint %I', v_key);
  end if;
  alter table public.ai_conversations add constraint ai_conversations_pkey primary key (recording_id);
end;
$$;
