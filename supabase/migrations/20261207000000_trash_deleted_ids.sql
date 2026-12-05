-- =============================================================================
-- Trash: say which recordings were deleted for good
-- (see docs/plans/nested-folders-implementation.md, Phase 8)
-- =============================================================================
-- The app clears this browser's local copy of recordings that are deleted for
-- good, so delete_forever() and empty_trash() now return their ids. The ids come
-- from the delete itself: something restored from another device meanwhile is
-- never listed, which could clear text that hasn't been uploaded yet.
--
-- A return type can't be changed in place, so each function is dropped and
-- created again with the same grants. The deployed app doesn't call them.
-- private.purge_trash() calls the helper by name and ignores what it returns.
-- =============================================================================

drop function public.delete_forever(uuid);
drop function public.empty_trash();
drop function private.delete_trash_entry(uuid, uuid, timestamptz);

-- Deletes one Trash entry for good, if it went to Trash before p_deleted_before.
-- Returns the ids of the recordings it deleted (empty if it had none), or null if
-- there is no such entry.
create function private.delete_trash_entry(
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

-- Deletes one entry for good. Chunks and AI data cascade from the recordings.
-- Returns the ids of those recordings.
create function public.delete_forever(p_id uuid)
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
create function public.empty_trash()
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

revoke execute on function public.delete_forever(uuid) from public, anon;
revoke execute on function public.empty_trash() from public, anon;

grant execute on function public.delete_forever(uuid) to authenticated;
grant execute on function public.empty_trash() to authenticated;
