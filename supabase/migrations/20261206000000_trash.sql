-- =============================================================================
-- Trash (see docs/plans/nested-folders-implementation.md, Phase 6)
-- =============================================================================
-- Folders and recordings can be moved to Trash, restored, and are deleted for
-- good after 30 days.
--
--   * deleted_at    when the row went to Trash; null for a live row.
--   * deleted_with  the id of the item the user deleted. That item has
--                   deleted_with = id and is the one entry Trash shows;
--                   everything that went with it carries the same value and
--                   comes back with it.
--
-- parent_id and folder_id don't change on deletion: they remember where the
-- item was.
--
-- No backfill: every existing row is live. Backward compatible with the
-- deployed app, which keeps using delete_folder() until Phase 8 ships. Needs
-- pg_cron. Runs in a single transaction.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Columns and indexes
-- ---------------------------------------------------------------------------
alter table public.folders
  add column deleted_at timestamptz,
  add column deleted_with uuid,
  add constraint folders_trash_pair check ((deleted_at is null) = (deleted_with is null));

alter table public.recordings
  add column deleted_at timestamptz,
  add column deleted_with uuid,
  add constraint recordings_trash_pair check ((deleted_at is null) = (deleted_with is null));

-- Only live folders compete for a name.
drop index public.folders_sibling_name_key;
create unique index folders_sibling_name_key
  on public.folders (user_id, parent_id, lower(btrim(name)))
  nulls not distinct
  where deleted_at is null;

create index idx_folders_trash on public.folders (user_id, deleted_at) where deleted_at is not null;
create index idx_recordings_trash on public.recordings (user_id, deleted_at) where deleted_at is not null;


-- ---------------------------------------------------------------------------
-- 2. Only the Trash functions write deleted_at and deleted_with
--    Otherwise the publishable key would let a user trash a folder but not what
--    is inside it. A column added to these tables later needs its own grant.
-- ---------------------------------------------------------------------------
revoke insert, update on public.folders, public.recordings from anon, authenticated;

grant insert (id, user_id, name, parent_id, created_at, updated_at),
      update (id, user_id, name, parent_id, created_at, updated_at)
  on public.folders to authenticated;

grant insert (id, user_id, title, language, status, duration, folder_id, created_at, updated_at),
      update (id, user_id, title, language, status, duration, folder_id, created_at, updated_at)
  on public.recordings to authenticated;


-- ---------------------------------------------------------------------------
-- 3. Nothing can be created in, or moved into, a trashed folder (P0002)
--    Both triggers read the target folder FOR SHARE: a soft delete is an
--    ordinary update, which the foreign key doesn't block, so without the lock
--    a row could be filed into a folder while it is being trashed.
-- ---------------------------------------------------------------------------
create or replace function public.check_folder_parent()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_max_depth constant int := 10;
  v_id uuid := new.parent_id;
  v_next uuid;
  v_owner uuid;
  v_deleted_at timestamptz;
  v_ancestors int := 0;
  v_height int;
begin
  if new.parent_id is null then
    return new;
  end if;

  -- One tree change per user at a time: otherwise "move A into B" and
  -- "move B into A" could both pass the check and form a cycle.
  perform pg_advisory_xact_lock(hashtextextended('folders:' || new.user_id::text, 0));

  -- A parent that isn't found, or is someone else's, is dealt with below.
  select f.deleted_at into v_deleted_at
  from public.folders f
  where f.id = new.parent_id and f.user_id = new.user_id
  for share;
  if v_deleted_at is not null then
    raise exception 'parent folder is in Trash' using errcode = 'P0002';
  end if;

  -- Walk up from the new parent to the top level.
  while v_id is not null loop
    if v_id = new.id then
      raise exception 'folder cycle' using errcode = 'CF001';
    end if;
    v_ancestors := v_ancestors + 1;
    if v_ancestors >= c_max_depth then
      raise exception 'folder too deep' using errcode = 'CF002';
    end if;
    select f.parent_id, f.user_id into v_next, v_owner
    from public.folders f where f.id = v_id;
    -- A folder RLS hides isn't found here; the policy then rejects the write.
    -- This catches writes that bypass RLS.
    if found and v_owner <> new.user_id then
      raise exception 'parent belongs to another user' using errcode = '42501';
    end if;
    v_id := v_next;
  end loop;

  -- A moved folder brings its subtree with it (a new folder has height 1).
  -- Subfolders in Trash don't count, unless they went there with this folder.
  with recursive sub as (
    select new.id as id, 1 as height
    union all
    select f.id, s.height + 1
    from public.folders f join sub s on f.parent_id = s.id
    where s.height <= c_max_depth
      and (f.deleted_with is null or f.deleted_with = new.deleted_with)
  )
  select max(height) into v_height from sub;

  if v_ancestors + v_height > c_max_depth then
    raise exception 'folder too deep' using errcode = 'CF002';
  end if;
  return new;
end $$;

create or replace function public.check_recording_folder()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
begin
  if new.folder_id is null then
    return new;
  end if;

  -- A folder that isn't found, or is someone else's, is rejected by RLS.
  select f.deleted_at into v_deleted_at
  from public.folders f
  where f.id = new.folder_id and f.user_id = new.user_id
  for share;
  if v_deleted_at is not null then
    raise exception 'folder is in Trash' using errcode = 'P0002';
  end if;
  return new;
end $$;

revoke execute on function public.check_recording_folder() from public, anon, authenticated;

create trigger check_recording_folder
before insert or update of folder_id on public.recordings
for each row execute function public.check_recording_folder();


-- ---------------------------------------------------------------------------
-- 4. Internal helpers (never callable through the API)
-- ---------------------------------------------------------------------------

-- p_name, or p_name with " (2)", " (3)", ... if a live folder in p_parent_id
-- already has it. Stays within 100 characters.
create or replace function private.free_folder_name(p_user_id uuid, p_parent_id uuid, p_name text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text := p_name;
  v_suffix text;
  v_n int := 1;
begin
  while exists (
    select 1 from public.folders f
    where f.user_id = p_user_id
      and f.parent_id is not distinct from p_parent_id
      and f.deleted_at is null
      and lower(btrim(f.name)) = lower(btrim(v_name))
  ) loop
    v_n := v_n + 1;
    v_suffix := format(' (%s)', v_n);
    v_name := rtrim(left(btrim(p_name), 100 - char_length(v_suffix))) || v_suffix;
  end loop;
  return v_name;
end $$;

revoke execute on function private.free_folder_name(uuid, uuid, text) from public, anon, authenticated;

-- Deletes one Trash entry for good, if it went to Trash before p_deleted_before.
-- Returns false if there is no such entry.
create or replace function private.delete_trash_entry(
  p_user_id uuid,
  p_entry_id uuid,
  p_deleted_before timestamptz default 'infinity'
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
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
    return false;
  end if;

  -- Recordings first and explicitly: deleting their folder would only set
  -- folder_id to null, leaving them in Trash with no entry that owns them.
  delete from public.recordings r where r.user_id = p_user_id and r.deleted_with = p_entry_id;

  -- Subfolders that are their own entry are detached, or the cascade on
  -- parent_id would delete them too.
  update public.folders c
  set parent_id = null
  from public.folders p
  where c.parent_id = p.id
    and p.user_id = p_user_id and p.deleted_with = p_entry_id
    and c.deleted_with is distinct from p_entry_id;

  delete from public.folders f where f.user_id = p_user_id and f.deleted_with = p_entry_id;
  return true;
end $$;

revoke execute on function private.delete_trash_entry(uuid, uuid, timestamptz) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 5. Trash functions
--    SECURITY DEFINER because users can't write the Trash columns, so each one
--    takes the user from auth.uid() and filters by it. They hold the per-user
--    lock the folder tree already uses.
--    P0002 = not the caller's, or not there (any more); CF003 = a recording is
--    still live. The 2 minutes mirror ACTIVE_WINDOW_MS in the app.
-- ---------------------------------------------------------------------------

-- Moves a folder, its subfolders and their recordings to Trash, as one entry.
-- What is already in Trash keeps its own entry.
create or replace function public.trash_folder(p_folder_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_subtree uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  with recursive sub as (
    select f.id from public.folders f
    where f.id = p_folder_id and f.user_id = v_uid and f.deleted_at is null
    union all
    select f.id from public.folders f join sub s on f.parent_id = s.id
    where f.user_id = v_uid and f.deleted_at is null
  )
  select array_agg(sub.id) into v_subtree from sub;
  if v_subtree is null then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;

  -- Folders first: once they are marked, nothing more can be filed in them.
  update public.folders f
  set deleted_at = now(), deleted_with = p_folder_id
  where f.id = any (v_subtree);

  -- Lock the recordings, then look at them: a heartbeat in flight is waited for.
  perform 1 from public.recordings r
  where r.folder_id = any (v_subtree) and r.user_id = v_uid and r.deleted_at is null
  for update;

  if exists (
    select 1 from public.recordings r
    where r.folder_id = any (v_subtree) and r.user_id = v_uid and r.deleted_at is null
      and r.status = 'recording' and r.updated_at > now() - interval '2 minutes'
  ) then
    raise exception 'a recording is in progress' using errcode = 'CF003'; -- undoes the above
  end if;

  update public.recordings r
  set deleted_at = now(), deleted_with = p_folder_id
  where r.folder_id = any (v_subtree) and r.user_id = v_uid and r.deleted_at is null;
end $$;

-- Moves one recording to Trash.
create or replace function public.trash_recording(p_recording_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_live boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select r.status = 'recording' and r.updated_at > now() - interval '2 minutes'
  into v_live
  from public.recordings r
  where r.id = p_recording_id and r.user_id = v_uid and r.deleted_at is null
  for update;
  if not found then
    raise exception 'recording not found' using errcode = 'P0002';
  end if;
  if v_live then
    raise exception 'a recording is in progress' using errcode = 'CF003';
  end if;

  update public.recordings r
  set deleted_at = now(), deleted_with = p_recording_id
  where r.id = p_recording_id;
end $$;

-- Restores an entry and everything that went to Trash with it: to where it was,
-- else into the nearest live folder above, else Home. Home too if a folder's
-- subtree would now pass 10 levels. A folder whose name has been taken gets
-- " (2)", " (3)", ...
-- Returns { "folder_id": where it landed (null = Home), "name": its name now }.
create or replace function public.restore_from_trash(p_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_depth constant int := 10;
  v_uid uuid := (select auth.uid());
  v_is_folder boolean;
  v_target uuid;
  v_next uuid;
  v_deleted_at timestamptz;
  v_depth int;
  v_height int;
  v_name text;
  v_member record;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select true, f.parent_id into v_is_folder, v_target
  from public.folders f
  where f.id = p_id and f.deleted_with = p_id and f.user_id = v_uid;
  if not found then
    select false, r.folder_id into v_is_folder, v_target
    from public.recordings r
    where r.id = p_id and r.deleted_with = p_id and r.user_id = v_uid;
    if not found then
      raise exception 'not in Trash' using errcode = 'P0002';
    end if;
  end if;

  -- The nearest live folder, starting where the item was.
  while v_target is not null loop
    select f.parent_id, f.deleted_at into v_next, v_deleted_at
    from public.folders f where f.id = v_target and f.user_id = v_uid;
    exit when found and v_deleted_at is null;
    v_target := v_next;
  end loop;

  if not v_is_folder then
    update public.recordings r
    set folder_id = v_target, deleted_at = null, deleted_with = null
    where r.id = p_id
    returning r.title into v_name;
    return json_build_object('folder_id', v_target, 'name', v_name);
  end if;

  -- The depth is checked here: the trigger doesn't count subfolders that are
  -- still marked as deleted.
  with recursive up as (
    select f.parent_id from public.folders f where f.id = v_target
    union all
    select f.parent_id from public.folders f join up u on f.id = u.parent_id
  )
  select count(*) into v_depth from up;

  with recursive sub as (
    select p_id as id, 1 as height
    union all
    select f.id, s.height + 1
    from public.folders f join sub s on f.parent_id = s.id
    where f.deleted_with = p_id
  )
  select max(height) into v_height from sub;

  if v_depth + v_height > c_max_depth then
    v_target := null;
  end if;

  update public.folders f
  set parent_id = v_target,
      name = private.free_folder_name(v_uid, v_target, f.name),
      deleted_at = null,
      deleted_with = null
  where f.id = p_id
  returning f.name into v_name;

  -- One at a time, so that each name is checked against those already back.
  for v_member in
    select f.id, f.parent_id, f.name from public.folders f
    where f.user_id = v_uid and f.deleted_with = p_id
    order by f.created_at, f.id
  loop
    update public.folders f
    set name = private.free_folder_name(v_uid, v_member.parent_id, v_member.name),
        deleted_at = null,
        deleted_with = null
    where f.id = v_member.id;
  end loop;

  update public.recordings r
  set deleted_at = null, deleted_with = null
  where r.user_id = v_uid and r.deleted_with = p_id;

  return json_build_object('folder_id', v_target, 'name', v_name);
end $$;

-- Deletes one entry for good. Chunks and AI data cascade from the recordings.
create or replace function public.delete_forever(p_id uuid)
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
  if not private.delete_trash_entry(v_uid, p_id) then
    raise exception 'not in Trash' using errcode = 'P0002';
  end if;
end $$;

-- Deletes every entry the caller has.
create or replace function public.empty_trash()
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
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  perform private.delete_trash_entry(v_uid, e.id)
  from (
    select f.id from public.folders f where f.user_id = v_uid and f.deleted_with = f.id
    union all
    select r.id from public.recordings r where r.user_id = v_uid and r.deleted_with = r.id
  ) e;
end $$;

-- The caller's Trash, newest first: one object per entry.
--   kind             'folder' or 'recording'
--   id, name, deleted_at
--   path             names of the folders it was in, from the top; [] = Home
--   folder_count     subfolders that went with it
--   recording_count  recordings that went with it
create or replace function public.get_trash()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_entries json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  with entries as (
    select 'folder' as kind, f.id, f.name, f.deleted_at, f.parent_id as container_id
    from public.folders f
    where f.user_id = v_uid and f.deleted_with = f.id
    union all
    select 'recording', r.id, r.title, r.deleted_at, r.folder_id
    from public.recordings r
    where r.user_id = v_uid and r.deleted_with = r.id
  )
  select coalesce(json_agg(json_build_object(
      'kind', e.kind, 'id', e.id, 'name', e.name, 'deleted_at', e.deleted_at,
      'path', (
        with recursive up as (
          select f.name, f.parent_id, 1 as distance
          from public.folders f where f.id = e.container_id
          union all
          select f.name, f.parent_id, u.distance + 1
          from public.folders f join up u on f.id = u.parent_id
        )
        select coalesce(json_agg(up.name order by up.distance desc), '[]'::json) from up
      ),
      'folder_count', (
        select count(*) from public.folders f
        where f.user_id = v_uid and f.deleted_with = e.id and f.id <> e.id
      ),
      'recording_count', (
        select count(*) from public.recordings r
        where r.user_id = v_uid and r.deleted_with = e.id and r.id <> e.id
      )
    ) order by e.deleted_at desc, e.id), '[]'::json)
  into v_entries
  from entries e;

  return v_entries;
end $$;

-- Deletes every user's entries older than 30 days. Run by the daily job only.
create or replace function private.purge_trash()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff constant timestamptz := now() - interval '30 days';
begin
  perform private.delete_trash_entry(e.user_id, e.id, v_cutoff)
  from (
    select f.user_id, f.id from public.folders f
    where f.deleted_with = f.id and f.deleted_at < v_cutoff
    union all
    select r.user_id, r.id from public.recordings r
    where r.deleted_with = r.id and r.deleted_at < v_cutoff
    order by user_id
  ) e;
end $$;

revoke execute on function public.trash_folder(uuid) from public, anon;
revoke execute on function public.trash_recording(uuid) from public, anon;
revoke execute on function public.restore_from_trash(uuid) from public, anon;
revoke execute on function public.delete_forever(uuid) from public, anon;
revoke execute on function public.empty_trash() from public, anon;
revoke execute on function public.get_trash() from public, anon;
revoke execute on function private.purge_trash() from public, anon, authenticated;

grant execute on function public.trash_folder(uuid) to authenticated;
grant execute on function public.trash_recording(uuid) to authenticated;
grant execute on function public.restore_from_trash(uuid) to authenticated;
grant execute on function public.delete_forever(uuid) to authenticated;
grant execute on function public.empty_trash() to authenticated;
grant execute on function public.get_trash() to authenticated;


-- ---------------------------------------------------------------------------
-- 6. delete_folder(): kept until Phase 8 is deployed. It still keeps every
--    recording, and now leaves Trash entries from inside the folder intact:
--    a trashed subfolder moves up with everything else instead of being removed
--    by the cascade.
-- ---------------------------------------------------------------------------
create or replace function public.delete_folder(p_folder_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_parent uuid;
  v_subtree uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select f.parent_id into v_parent
  from public.folders f
  where f.id = p_folder_id and f.user_id = v_uid and f.deleted_at is null;
  if not found then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;

  with recursive sub as (
    select p_folder_id as id
    union
    select f.id from public.folders f join sub s on f.parent_id = s.id
    where f.deleted_at is null
  )
  select array_agg(sub.id) into v_subtree from sub;

  -- Lock the subtree before moving recordings out of it. A recording being
  -- filed into it right now then either commits first (and is moved below) or
  -- fails because its folder is gone, instead of silently landing on Home.
  perform 1 from public.folders f where f.id = any (v_subtree) for update;

  update public.recordings r
  set folder_id = v_parent
  where r.folder_id = any (v_subtree) and r.user_id = v_uid;

  update public.folders f
  set parent_id = v_parent
  where f.parent_id = any (v_subtree) and f.user_id = v_uid and f.deleted_at is not null;

  delete from public.folders f where f.id = p_folder_id; -- subfolders cascade
end $$;


-- ---------------------------------------------------------------------------
-- 7. get_dashboard_data(): live rows only. Same JSON shape (CREATE OR REPLACE
--    keeps its grants).
-- ---------------------------------------------------------------------------
create or replace function public.get_dashboard_data()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_folders json;
  v_recordings json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select coalesce(json_agg(json_build_object(
      'id', f.id, 'name', f.name, 'parent_id', f.parent_id,
      'created_at', f.created_at, 'updated_at', f.updated_at
    ) order by f.created_at asc), '[]'::json)
  into v_folders
  from public.folders f
  where f.user_id = v_uid and f.deleted_at is null;

  select coalesce(json_agg(json_build_object(
      'id', r.id, 'title', r.title, 'created_at', r.created_at,
      'duration', coalesce(r.duration, 0), 'status', r.status,
      'language', r.language, 'folder_id', r.folder_id,
      'preview', coalesce(c.transcript, 'No transcript available yet...')
    ) order by r.created_at desc), '[]'::json)
  into v_recordings
  from public.recordings r
  left join lateral (
    select ch.transcript from public.chunks ch
    where ch.recording_id = r.id
    order by ch.chunk_index
    limit 1
  ) c on true
  where r.user_id = v_uid and r.deleted_at is null;

  return json_build_object('folders', v_folders, 'recordings', v_recordings);
end $$;


-- ---------------------------------------------------------------------------
-- 8. The daily cleanup. It runs in the database because the app only ever holds
--    the publishable key. Scheduling the same job name again replaces it.
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('purge-trash', '17 3 * * *', 'select private.purge_trash()');
