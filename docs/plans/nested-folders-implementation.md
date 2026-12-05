# Plan: nested folders

Status: **final**. Phase 1 is completed and pushed to the hosted project, and
Phases 2 and 3 are completed; Phases 4 and 5 are not started.

Goal: a user can create folders inside folders (`test-a / sub-a / …`), as many
as they like, and record into any of them. Folders can be renamed, moved and
deleted from both the sidebar and the dashboard.

See [architecture.md](../architecture.md) for how the app works today.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Maximum depth | **10 levels.** The number of folders is unlimited. |
| 2 | Two sibling folders with the same name | Rejected. |
| 3 | What `/` shows | Top-level folders, then all recordings. Replaces "first folder is auto-selected". |
| 4 | Does a folder page include its subfolders' recordings? | No, direct only. Folder card counts include subfolders. |
| 5 | Deleting a folder | Deletes it and its subfolders. **Every recording is kept**, moved to the deleted folder's parent. Asks for confirmation. |
| 6 | Rename, move, delete | In scope, from a three-dots menu in the sidebar and on the folders themselves. |

**Why 10 and not 32:** study notes rarely go past 4 or 5 levels
(`Semester / Course / Week / Lecture`), and breadcrumbs, the sidebar and the
folder picker stay readable. Raising the limit later is a one-line migration.
Lowering it later is awkward, because deeper folders would already exist.

## Where we start

The database is already shaped for nesting. The app just doesn't use it.

| Layer | Today |
| --- | --- |
| `folders.parent_id` | Exists, nullable, references `folders(id)`, `ON DELETE CASCADE`, indexed. |
| RLS | A folder's parent must be the caller's own (`private.is_own_folder`). |
| `get_dashboard_data()` | Already returns every folder with its `parent_id`. |
| `recordings.folder_id` | Points at any folder, at any depth. |
| `createFolder` action | Always writes `parent_id: null`. |
| Dashboard | A flat grid of every folder; clicking one filters the recordings. |
| Sidebar | A flat list: folder, then its recordings. |
| Selected folder | React state (`selectedFolderId`), lost on reload. |
| Rename, move, delete | Not in the UI. |

### Existing data

`parent_id = null` means "top level", and it works as it is. The app has only
ever written `null`, so existing folders become the top-level folders. **No
backfill is needed.**

The one change existing rows can see: if the same user has two folders with the
same name side by side (including two top-level ones), the migration renames
the newer one to `name (2)`.

### Gaps to close

- **Cycles are possible.** Nothing stops a folder being its own ancestor. The
  UI can't do it, but the publishable key lets a signed-in user update
  `parent_id` directly. A cycle would hang any code that walks up the tree.
- **No depth bound.**
- **Duplicate names** among siblings are allowed.
- **Recordings can disappear.** `get_dashboard_data()` returns no recordings
  when the user has no folders, and a recording with `folder_id = null` appears
  under no folder in the sidebar.

## Design

### Storing the tree: adjacency list

Each folder stores only its parent.

| Approach | Create / move | Read a subtree | Verdict |
| --- | --- | --- | --- |
| **Adjacency list** (`parent_id`) | One row | Recursive query, or in memory | **Chosen.** Already in the schema; moving a folder is one update. |
| Materialized path / `ltree` | Move rewrites every descendant | Fast prefix query | Worth it for very large trees queried on the server. |
| Closure table | Extra rows for every ancestor pair | Fast joins | A second table to keep in step. |
| Nested sets | Insert or move renumbers many rows | Fast | Poor for data users edit. |

All of a user's folders already arrive in one RPC, so the client builds the tree
in memory: no recursive query per click and no new table. If a user ever has
many thousands of folders, loading children on demand can be added without
changing the schema.

### Rules

| Rule | Value | Enforced by |
| --- | --- | --- |
| Number of folders | Unlimited | — |
| Nesting depth | At most 10 levels | Database trigger, mirrored in the UI |
| No cycles | A folder can't be placed under itself or a descendant | Database trigger |
| Sibling names | Unique within a parent, ignoring case and surrounding spaces | Unique index |
| Parent ownership | Parent belongs to the same user | RLS (exists) + trigger |
| Where recordings go | A new recording needs a folder, at any depth. `folder_id = null` ("on Home") only comes from deleting or moving. | UI; `createRecording` checks ownership |

### Navigation

Open a folder, see what's directly inside it, follow breadcrumbs back up, as in
Google Drive or a file manager.

| URL | Shows |
| --- | --- |
| `/` | Top-level folders, then all recordings, newest first, each labelled with its folder path. |
| `/f/[id]` | Breadcrumbs, this folder's subfolders, and the recordings directly in it. |
| `/r/[id]` | The recording, with breadcrumbs to its folder. |

The URL replaces `selectedFolderId`, so reload, Back/Forward and bookmarks work.

```
Home / test-a                          [⋮] [+ New Folder] [+ New Recording]

Folders
┌─────────────────────┐ ┌─────────────────────┐
│ sub-a            ⋮  │ │ sub-b            ⋮  │
│ 2 folders · 5 rec.  │ │ empty               │
└─────────────────────┘ └─────────────────────┘

Recordings
┌─────────────────────┐
│ Lecture 1        ⋮  │
└─────────────────────┘
```

### The three-dots menu

| On | Where the menu appears | Items |
| --- | --- | --- |
| A folder | Sidebar row, folder card, folder page header | Rename, Move to…, Delete |
| A recording | Sidebar row, recording card | Move to… |

- It opens as a small menu just below the dots.
- With a mouse, sidebar dots show on hover or keyboard focus. Touch screens
  have no hover, so there they're always visible. Cards always show them.
- Rename, move and delete open a dialog: centered on desktop, a bottom sheet on
  phones. The existing `DialogContent` already does both.
- Sidebar and cards use the same components and actions, so they can't drift
  apart.

Deleting recordings isn't part of this plan.

## Phase 1: database

One migration: `supabase/migrations/<timestamp>_nested_folders.sql`.

### 1. Pre-flight on the hosted project

Run in the dashboard's SQL editor before pushing. All read-only.

```sql
-- Folders that are part of, or hang below, a cycle. Expected: none.
with recursive reachable as (
  select id from public.folders where parent_id is null
  union all
  select f.id from public.folders f join reachable r on f.parent_id = r.id
)
select id, name, parent_id from public.folders
where id not in (select id from reachable);

-- Sibling folders that share a name (these get renamed).
select user_id, parent_id, lower(btrim(name)), count(*)
from public.folders group by 1, 2, 3 having count(*) > 1;
```

The linked project runs Postgres 17 (`supabase/.temp/postgres-version`), which
supports everything below. `config.toml` sets `major_version = 15` locally;
raise it to 17 so tests run on the same version.

### 2. Rename existing duplicates

Keep the oldest, suffix the others ` (2)`, ` (3)`, staying within 100
characters. If a suffixed name still collides, the index fails and the whole
migration rolls back.

### 3. Unique sibling names

```sql
create unique index folders_sibling_name_key
  on public.folders (user_id, parent_id, lower(btrim(name)))
  nulls not distinct; -- so top-level folders (parent_id null) are covered too
```

### 4. Cycle, depth and ownership trigger

```sql
create or replace function public.check_folder_parent()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  c_max_depth constant int := 10;
  v_id uuid := new.parent_id;
  v_next uuid;
  v_owner uuid;
  v_ancestors int := 0;
  v_height int;
begin
  if new.parent_id is null then return new; end if;

  -- One tree change per user at a time: otherwise "move A into B" and
  -- "move B into A" could both pass the check and form a cycle.
  perform pg_advisory_xact_lock(hashtextextended('folders:' || new.user_id::text, 0));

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
    select f.id, s.height + 1 from public.folders f join sub s on f.parent_id = s.id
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
```

### 5. Moving a recording must not look like activity

`recordings.updated_at` doubles as the recorder's last activity, and its trigger
fires on any update. Moving an unfinished recording would make it look live and
block recovery for 2 minutes. Limit the trigger to the columns that mean
something happened; the heartbeat and claim both set `status`.

```sql
drop trigger update_recordings_updated_at on public.recordings;
create trigger update_recordings_updated_at
before update of title, language, status, duration on public.recordings
for each row execute function public.update_updated_at_column();
```

### 6. Deleting a folder

One transaction: recordings move up first, then the folder goes and its
subfolders cascade.

```sql
create or replace function public.delete_folder(p_folder_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_parent uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('folders:' || v_uid::text, 0));

  select parent_id into v_parent from public.folders
  where id = p_folder_id and user_id = v_uid;
  if not found then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;

  with recursive sub as (
    select p_folder_id as id
    union
    select f.id from public.folders f join sub s on f.parent_id = s.id
  )
  update public.recordings r set folder_id = v_parent
  from sub where r.folder_id = sub.id and r.user_id = v_uid;

  delete from public.folders where id = p_folder_id;
end $$;

revoke execute on function public.delete_folder(uuid) from public, anon;
grant execute on function public.delete_folder(uuid) to authenticated;
```

### 7. Dashboard data and generated files

- `get_dashboard_data()`: remove the "no folders → no recordings" early return.
  The JSON shape doesn't change.
- Update `supabase/schema.sql`, and add `delete_folder` to
  `src/lib/supabase/database.types.ts`.

### Tests

In `tests/database/rls_isolation.test.sql` (raise `plan()`):

- Self-parent, and moving a folder under its own grandchild, raise `CF001`.
- Level 10 works; level 11 raises `CF002`, including by moving a subtree.
- Duplicate sibling names raise `23505` (top level and nested, differing only in
  case); the same name under different parents works.
- Another user can't nest under, move into or delete the owner's folder.
- `delete_folder` removes the subtree and keeps every recording, moved to the
  parent, or to `null` for a top-level folder.
- Changing only `folder_id` leaves `updated_at` alone; a status update still
  changes it.
- A user with recordings but no folders gets the recordings.

**Done when** `pnpm test:db` passes.

## Phase 2: server and shared logic

No visible change yet.

| File | Change |
| --- | --- |
| `src/lib/folder-tree.ts` (new) | Pure helpers: a `byId` / `childrenOf` index from the flat list; `pathTo(id)`; `depthOf(id)`; `heightOf(id)`; `descendantsOf(id)`; recursive counts. Siblings sorted by name. Every walk keeps a visited set, and a folder with a missing parent counts as top-level. |
| `src/lib/validation.ts` | Schemas for create (`name`, `parentId`), rename, move folder, move recording and delete; `MAX_FOLDER_DEPTH = 10`. |
| `src/server/actions/folders.ts` | `createFolder`, `renameFolder`, `moveFolder`, `deleteFolder` (calls the RPC). |
| `src/server/actions/recordings.ts` | `moveRecording({ recordingId, folderId })`; `null` means Home. |
| `src/app/(app)/DashboardScreen.tsx` | Pass `parentId: null` to `createFolder` for now. |

Each action follows the existing pattern: `getCurrentUser()`, zod, query as the
user, return an `ActionResult`. Error codes become messages:

| Code | Message |
| --- | --- |
| `23505` | A folder with that name already exists here. |
| `CF001` | A folder can't be moved into itself. |
| `CF002` | Folders can't be nested more than 10 levels deep. |
| `P0002`, or no row | That folder (or recording) no longer exists. |

**Tests:** `tests/unit/folder-tree.test.ts` (empty list, deep chain, several
roots, orphan, cycle in bad data, counts) and the new schemas in
`validation.test.ts`.

**Done when** `pnpm test`, `pnpm typecheck` and `pnpm lint` pass.

## Phase 3: browsing and creating subfolders

| Area | Change |
| --- | --- |
| Route `/f/[id]` | `page.tsx` validates the id and checks the folder is the caller's (`notFound()` otherwise), as `/r/[id]` does; renders `DashboardScreen` for that folder. Add `loading.tsx`. |
| `src/proxy.ts` | Add `/f/[id]` to `PROTECTED`. |
| `UserDataContext` / `UserDataProvider` | Remove `selectedFolderId`; expose the folder index. |
| `Dashboard.tsx` | Takes the current folder id. Breadcrumbs, child folder cards with counts, recordings as in [Navigation](#navigation). The greeting stays on `/`; a folder page is titled with the folder's name. An empty folder shows a short message and both actions. |
| New `FolderBreadcrumbs` | `Home / … / parent / current`. Long paths collapse in the middle and long names truncate, so it fits at 390 px. |
| `NewFolderModal` | Says where the folder will go and creates it there. Shows the action's error in the dialog (today it's only logged). At level 10, "New Folder" is disabled with the reason. |
| `Sidebar.tsx` | A recursive tree. The chevron expands; the name opens the folder. Top level starts expanded, deeper levels collapsed, and the ancestors of the open folder or recording expand by themselves. Indentation stops growing after about 6 levels. Recordings with no folder are listed below the tree. |
| `AppShell.tsx` | Map `/f/[id]` to the sidebar's active item. |
| `RecoveryProvider.tsx` | `onDashboard` is `pathname === "/"` today; include `/f/[id]`, so unfinished recordings are rechecked and listed there too. |

Until Phase 4, "New Recording" works inside a folder and is disabled on `/`.

Accessibility: breadcrumbs in a `nav` with `aria-current`; folder cards and
chevrons are real links and buttons (the cards are clickable `div`s today), the
chevrons with `aria-expanded` and a label.

**Tests:**

- `tests/e2e/dashboard.spec.ts`: replace the auto-select and "click to select"
  expectations. Add: create a subfolder two levels down; it shows in the grid
  and sidebar; reload stays there; Back goes up; breadcrumbs navigate; a
  duplicate name shows the error; another user's `/f/[id]` is a 404.
- `global-setup.ts` / `data.ts`: nested folders for the read-only user `alice`,
  and a new user for the tests that change folders.

**Done when** a user can build `test-a / sub-a / sub-sub-a` and move around it.

## Phase 4: recording placement

| Area | Change |
| --- | --- |
| New `FolderPicker` | The tree as an indented list in the existing `Select`; the chosen value shows the full path. |
| `NewRecordingModal` | "Save to", preset to the current folder, changeable. On `/` it starts empty and must be chosen, so "New Recording" is enabled there whenever a folder exists. |
| After Stop & Save | Return to the recording's folder instead of `/`. The folder id comes from the recordings list, so resumed recordings work too; fall back to `/`. |
| `/r/[id]` | Breadcrumbs to the folder (also in its `loading.tsx`). |
| `RecordingCard` | Folder path, shown on `/`. |

**Tests:** record from `/` into a nested folder; the default is the current
folder; Stop & Save lands there. Update `recording.spec.ts` and
`recovery.spec.ts` as needed.

**Done when** a recording can be made in a folder at any depth.

## Phase 5: rename, move, delete

| Area | Change |
| --- | --- |
| `components/ui/dropdown-menu.tsx` (new) | Built on `@radix-ui/react-dropdown-menu` (a new dependency, from the same family as the dialog and select), for keyboard and screen-reader support. |
| New `FolderActionsProvider` | Mounted in `AppShell`. Owns the dialogs and calls the actions, then `refreshDashboard()`. Because the dialogs live here and not in the sidebar, they stay open when the phone menu closes. |
| New `ItemMenu` | The dots button and its menu, used by sidebar rows, cards and the folder header. Clicking it doesn't also open the folder or recording. |
| `RenameFolderDialog` | The current name, preselected. Errors show in the dialog. |
| `MoveDialog` | `FolderPicker` plus "Home". For a folder, itself, its descendants and any destination that would pass 10 levels are disabled. The database stays the real guard. |
| `DeleteFolderDialog` | Names the folder and states what happens, for example: "3 subfolders will be deleted. 5 recordings will move to *test-a*." Buttons: Cancel, and a destructive Delete, disabled while it runs. |
| After deleting | If the open page was the folder or one inside it, go to the parent (or `/`). |

**Tests:**

- E2E: rename, move and delete from the sidebar and from a card; recordings
  survive a delete; deleting the open folder goes up; the duplicate-name error
  shows.
- `mobile-layout.spec.ts`: the dots are visible without hover, the dialogs are
  bottom sheets, and a deep path doesn't overflow.
- Re-capture screenshots with `pnpm e2e:baseline` and review the differences.

**Docs:** update `architecture.md` (component tree, protected routes, actions,
database objects, source map) and the README if it mentions folders.

**Done when** all tests pass and the three actions work on desktop and phone.

## Rollout

The app isn't in production yet, but the hosted Supabase project holds data, so
the migration is still applied with care.

1. Run the Phase 1 pre-flight queries.
2. Back up the data (dashboard, or `supabase db dump --data-only`).
3. `supabase migration list` to confirm only the new migration is pending, then
   `supabase db push`. The current app keeps working with it.
4. Deploy the app as the phases are finished.

## Out of scope

Deleting recordings, a trash with restore, drag and drop, sharing, search and
per-folder AI features.
