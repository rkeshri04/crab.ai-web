-- =============================================================================
-- Nested folders (see docs/plans/nested-folders-implementation.md, Phase 1)
-- =============================================================================
-- folders.parent_id already exists. This makes the tree safe to use:
--   * sibling folders can't share a name,
--   * no cycles, and at most 10 levels,
--   * deleting a folder keeps every recording,
--   * moving a recording no longer counts as recorder activity,
--   * recordings are returned even when the user has no folders.
--
-- No backfill: parent_id = null already means "top level". The one change to
-- existing rows: duplicate sibling names get a " (2)", " (3)", ... suffix.
--
-- Needs Postgres 15+ (NULLS NOT DISTINCT). Backward compatible with the
-- deployed app. Runs in a single transaction.
--
-- Run the pre-flight queries at the end of this file before pushing.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Rename existing duplicates: the oldest keeps its name, within 100
--    characters. If a suffixed name still collides, the index below fails and
--    the whole migration rolls back.
-- ---------------------------------------------------------------------------
with ranked as (
  select id,
         row_number() over (
           partition by user_id, parent_id, lower(btrim(name))
           order by created_at, id
         ) as n
  from public.folders
)
update public.folders f
set name = rtrim(left(btrim(f.name), 100 - char_length(format(' (%s)', r.n)))) || format(' (%s)', r.n)
from ranked r
where r.id = f.id and r.n > 1;


-- ---------------------------------------------------------------------------
-- 2. Unique sibling names, ignoring case and surrounding spaces
-- ---------------------------------------------------------------------------
create unique index folders_sibling_name_key
  on public.folders (user_id, parent_id, lower(btrim(name)))
  nulls not distinct; -- so top-level folders (parent_id null) are covered too


-- ---------------------------------------------------------------------------
-- 3. Cycle, depth and ownership trigger
--    CF001 = cycle, CF002 = too deep. MAX_FOLDER_DEPTH in the app mirrors
--    c_max_depth.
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
  v_ancestors int := 0;
  v_height int;
begin
  if new.parent_id is null then
    return new;
  end if;

  -- One tree change per user at a time: otherwise "move A into B" and
  -- "move B into A" could both pass the check and form a cycle.
  perform pg_advisory_xact_lock(hashtextextended('folders:' || new.user_id::text, 0));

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
  with recursive sub as (
    select new.id as id, 1 as height
    union all
    select f.id, s.height + 1
    from public.folders f join sub s on f.parent_id = s.id
    where s.height <= c_max_depth
  )
  select max(height) into v_height from sub;

  if v_ancestors + v_height > c_max_depth then
    raise exception 'folder too deep' using errcode = 'CF002';
  end if;
  return new;
end $$;

revoke execute on function public.check_folder_parent() from public, anon, authenticated;

create trigger check_folder_parent
before insert or update of parent_id, user_id on public.folders
for each row execute function public.check_folder_parent();


-- ---------------------------------------------------------------------------
-- 4. Moving a recording must not look like activity
--    recordings.updated_at doubles as the recorder's last activity. Moving an
--    unfinished recording would otherwise make it look live and block recovery.
--    The heartbeat and claim both set status, so they still count.
-- ---------------------------------------------------------------------------
drop trigger update_recordings_updated_at on public.recordings;

create trigger update_recordings_updated_at
before update of title, language, status, duration on public.recordings
for each row execute function public.update_updated_at_column();


-- ---------------------------------------------------------------------------
-- 5. delete_folder(): deletes a folder and its subfolders and keeps every
--    recording, moved to the deleted folder's parent. One transaction.
--    P0002 = not the caller's folder, or already gone.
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
  where f.id = p_folder_id and f.user_id = v_uid;
  if not found then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;

  with recursive sub as (
    select p_folder_id as id
    union
    select f.id from public.folders f join sub s on f.parent_id = s.id
  )
  select array_agg(sub.id) into v_subtree from sub;

  -- Lock the subtree before moving recordings out of it. A recording being
  -- filed into it right now then either commits first (and is moved below) or
  -- fails because its folder is gone, instead of silently landing on Home.
  perform 1 from public.folders f where f.id = any (v_subtree) for update;

  update public.recordings r
  set folder_id = v_parent
  where r.folder_id = any (v_subtree) and r.user_id = v_uid;

  delete from public.folders f where f.id = p_folder_id; -- subfolders cascade
end $$;

revoke execute on function public.delete_folder(uuid) from public, anon;
grant execute on function public.delete_folder(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- 6. get_dashboard_data(): recordings are returned even without folders.
--    Otherwise unchanged (CREATE OR REPLACE keeps its grants).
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
  where f.user_id = v_uid;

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
  where r.user_id = v_uid;

  return json_build_object('folders', v_folders, 'recordings', v_recordings);
end $$;


-- =============================================================================
-- Pre-flight (run by hand in the SQL editor BEFORE pushing; all read-only)
-- =============================================================================
-- Folders that are part of, or hang below, a cycle. Expected: none.
--   with recursive reachable as (
--     select id from public.folders where parent_id is null
--     union all
--     select f.id from public.folders f join reachable r on f.parent_id = r.id
--   )
--   select id, name, parent_id from public.folders
--   where id not in (select id from reachable);
-- Sibling folders that share a name (these get renamed):
--   select user_id, parent_id, lower(btrim(name)), count(*)
--   from public.folders group by 1, 2, 3 having count(*) > 1;
