-- Cross-user isolation, Step 1 hardening, nested folder, Trash, Chat, usage limit, Planner, lecture routing index, marked moments, timed transcript and settings (also account deletion) tests.
-- Run with: supabase test db   (needs `supabase start`, which needs Docker)
--
-- Mirrors the plain-SQL suite that was run against the migrations during
-- Step 1. Each test runs inside a transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
select plan(500);

-- ---------------------------------------------------------------------------
-- Fixtures (as postgres)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@x.test', '{"full_name":"Alice"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@x.test', '{}');
insert into public.folders (id, user_id, name) values
  ('f0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'A folder'),
  ('f0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'B folder');
insert into public.recordings (id, user_id, title, folder_id, status, duration) values
  ('10000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'A secret lecture', 'f0000000-0000-0000-0000-00000000000a', 'ready', 65),
  ('10000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'B lecture',        'f0000000-0000-0000-0000-00000000000b', 'ready', 10);
insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time) values
  ('10000000-0000-0000-0000-00000000000a', 0, 'A private transcript', 0, 30);
insert into private.inappropriate_words (word) values ('darn'), ('a.b'), ('(oops');

select ok((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'Alice',
          'signup trigger creates a profile');

-- ---------------------------------------------------------------------------
-- anon (not logged in)
-- ---------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select public.get_dashboard_data() $$, '42501', null, 'anon cannot call get_dashboard_data()');
select throws_ok($$ select public.finalize_recording('10000000-0000-0000-0000-00000000000a', 1, '[]') $$, '42501', null, 'anon cannot call finalize_recording');
select throws_ok($$ select public.filter_inappropriate_words('x') $$, '42501', null, 'anon cannot call filter_inappropriate_words');
select is_empty($$ select 1 from public.recordings $$, 'anon sees no recordings');
select is_empty($$ select 1 from public.chunks $$, 'anon sees no chunks');
select is_empty($$ select 1 from public.folders $$, 'anon sees no folders');
reset role;

-- ---------------------------------------------------------------------------
-- user B attacking user A
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);

select ok(public.get_dashboard_data()::text not like '%A secret lecture%',
          'C1: another user''s recordings are not in the dashboard');
select ok(public.get_dashboard_data()::text not like '%A folder%',
          'C1: nor are their folders');
select is_empty($$ select 1 from public.recordings where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $$, 'B cannot read A recordings');
select is_empty($$ select 1 from public.chunks where recording_id = '10000000-0000-0000-0000-00000000000a' $$, 'B cannot read A chunks');
select is_empty($$ select 1 from public.folders where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $$, 'B cannot read A folders');
select is_empty($$ select 1 from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$, 'B cannot read A profile');
-- RLS silently filters these to 0 rows; the effect is checked below as postgres.
update public.recordings set title = 'pwned' where id = '10000000-0000-0000-0000-00000000000a';
delete from public.chunks where recording_id = '10000000-0000-0000-0000-00000000000a';
select throws_ok($$ insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time)
                    values ('10000000-0000-0000-0000-00000000000a', 9, 'x', 0, 1) $$,
                 '42501', null, 'B cannot add chunks to A recording');
select throws_ok($$ insert into public.ai_conversations (recording_id, user_id, messages)
                    values ('10000000-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-000000000002', '[]') $$,
                 '42501', null, 'H2: B cannot create a conversation for A recording');
select throws_ok($$ update public.recordings set folder_id = 'f0000000-0000-0000-0000-00000000000a'
                    where id = '10000000-0000-0000-0000-00000000000b' $$,
                 '42501', null, 'M4: B cannot move a recording into A folder');
select throws_ok($$ insert into public.folders (name, parent_id) values ('child', 'f0000000-0000-0000-0000-00000000000a') $$,
                 '42501', null, 'M4: B cannot nest a folder under A folder');
select throws_ok($$ select public.finalize_recording('10000000-0000-0000-0000-00000000000a', 1, '[]') $$,
                 'P0002', null, 'B cannot finalize A recording');
select throws_ok($$ select count(*) from private.inappropriate_words $$, '42501', null, 'clients cannot read the word list');

-- input limits
select throws_ok($$ insert into public.recordings (user_id, title) values ('bbbbbbbb-0000-0000-0000-000000000002', repeat('x', 201)) $$,
                 '23514', null, 'title longer than 200 is rejected');
select throws_ok($$ insert into public.recordings (user_id, title, language) values ('bbbbbbbb-0000-0000-0000-000000000002', 't', 'xx') $$,
                 '23514', null, 'unknown language is rejected');
select throws_ok($$ insert into public.folders (name) values ('') $$, '23514', null, 'empty folder name is rejected');

reset role;
select is((select title from public.recordings where id = '10000000-0000-0000-0000-00000000000a'), 'A secret lecture',
          'B''s update of A recording changed nothing');
select is((select count(*)::int from public.chunks where recording_id = '10000000-0000-0000-0000-00000000000a'), 1,
          'B''s delete of A chunks removed nothing');
set local role authenticated;

-- ---------------------------------------------------------------------------
-- user A: normal flows still work
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((public.get_dashboard_data()::jsonb -> 'recordings' -> 0 ->> 'preview'), 'A private transcript',
          'owner sees own dashboard with preview');
select hasnt_function('public', 'get_dashboard_data', array['uuid'], 'no get_dashboard_data takes a user id');
select hasnt_function('public', 'delete_folder', 'folders are deleted only through Trash');
select lives_ok($$ insert into public.ai_conversations (recording_id, user_id, messages)
                   values ('10000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', '[]')
                   on conflict (recording_id) do update set messages = excluded.messages $$,
                'owner can upsert own conversation (same call as the client)');
select lives_ok($$ insert into public.folders (name, parent_id) values ('Sub', 'f0000000-0000-0000-0000-00000000000a') $$,
                'owner can nest a folder under own folder');
select lives_ok($$ select public.finalize_recording('10000000-0000-0000-0000-00000000000a', 70,
                   '[{"chunk_index":1,"transcript":"more","start_time":30,"end_time":70}]') $$,
                'owner can finalize own recording');
select lives_ok($$ select public.finalize_recording('10000000-0000-0000-0000-00000000000a', 70,
                   '[{"chunk_index":1,"transcript":"more","start_time":30,"end_time":70}]') $$,
                'finalize is idempotent on retry');
select is(public.filter_inappropriate_words('Well DARN it a.b axb'), 'Well it axb',
          'filter removes whole words case-insensitively and escapes regex characters');

-- append_ai_messages
select col_is_pk('public', 'ai_conversations', 'recording_id', 'a recording has one conversation');
select lives_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000a', '[{"role":"user","message":"q1"},{"role":"assistant","message":"a1"}]') $$,
                'owner can add to own conversation');
select lives_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000a', '[{"role":"user","message":"q2"}]') $$,
                'and add to it again');
select is((select jsonb_path_query_array(messages, '$[*].message') from public.ai_conversations where recording_id = '10000000-0000-0000-0000-00000000000a'),
          '["q1", "a1", "q2"]'::jsonb, 'new messages go after the stored ones');
select throws_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000a', '{"role":"user"}') $$,
                 '22023', null, 'only a list of messages can be added');
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000a', '[{"role":"user","message":"x"}]') $$,
                 '42501', null, 'B cannot add to A conversation');
select lives_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000b', '[{"role":"user","message":"b1"}]') $$,
                'the first messages start the conversation');
select is((select messages from public.ai_conversations where recording_id = '10000000-0000-0000-0000-00000000000b'),
          '[{"role": "user", "message": "b1"}]'::jsonb, 'with just those messages');
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000b', '[]') $$, '42501', null, 'a caller without a user cannot');
set local role anon;
select throws_ok($$ select public.append_ai_messages('10000000-0000-0000-0000-00000000000b', '[]') $$, '42501', null, 'nor can anon');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- recording_ai: filtered transcript + cached summary
-- ---------------------------------------------------------------------------
select is((select timed_transcript from public.recording_ai where recording_id = '10000000-0000-0000-0000-00000000000a'),
          '[0:00] A private transcript [0:30] more',
          'finalize stores the filtered transcript with its times');
select throws_ok($$ insert into public.recording_ai (recording_id, timed_transcript)
                    values ('10000000-0000-0000-0000-00000000000a', 'unfiltered') $$,
                 '42501', null, 'users cannot write recording_ai directly (no filter bypass)');
select throws_ok($$ update public.recording_ai set timed_transcript = 'unfiltered' $$,
                 '42501', null, 'users cannot update recording_ai directly');
select lives_ok($$ select public.save_recording_summary('10000000-0000-0000-0000-00000000000a', 'S') $$,
                'owner can cache a summary');
select is((select summary from public.recording_ai where recording_id = '10000000-0000-0000-0000-00000000000a'), 'S',
          'the summary is stored');

select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is_empty($$ select 1 from public.recording_ai $$, 'B cannot read A recording_ai');
select lives_ok($$ select public.save_recording_summary('10000000-0000-0000-0000-00000000000a', 'pwned') $$,
                'B saving a summary for A does nothing (no error)');
reset role;
select is((select summary from public.recording_ai where recording_id = '10000000-0000-0000-0000-00000000000a'), 'S',
          'B did not change A summary');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.finalize_recording('10000000-0000-0000-0000-00000000000a', 70,
                   '[{"chunk_index":1,"transcript":"changed","start_time":30,"end_time":70}]') $$,
                'owner saves the recording again');
select is((select summary from public.recording_ai where recording_id = '10000000-0000-0000-0000-00000000000a'), null,
          'saving again clears the old summary');

insert into public.recordings (id, user_id, title) values
  ('10000000-0000-0000-0000-00000000000c', 'aaaaaaaa-0000-0000-0000-000000000001', 'Resumed');
insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time) values
  ('10000000-0000-0000-0000-00000000000c', 1000, 'starts late', 0, 5);
select ok(public.get_dashboard_data()::text like '%starts late%',
          'the preview is the first chunk even when there is no chunk 0');

-- ---------------------------------------------------------------------------
-- nested folders
-- Fixtures belong to a third user, C, so each name and depth is controlled.
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values ('cccccccc-0000-0000-0000-000000000003', 'c@x.test');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

-- recordings without any folder
insert into public.recordings (id, user_id, title) values
  ('20000000-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 'C loose lecture');
select ok(public.get_dashboard_data()::text like '%C loose lecture%',
          'a user with recordings but no folders gets the recordings');

-- depth: c0...01 (level 1) down to c0...10 (level 10), one statement per level
select lives_ok($test$
  do $$
  begin
    for level in 1..10 loop
      insert into public.folders (id, name, parent_id) values (
        ('c0000000-0000-0000-0000-' || lpad(level::text, 12, '0'))::uuid,
        'Level ' || level,
        case when level > 1 then ('c0000000-0000-0000-0000-' || lpad((level - 1)::text, 12, '0'))::uuid end
      );
    end loop;
  end $$
$test$, 'folders can be nested 10 levels deep');
select throws_ok($$ insert into public.folders (name, parent_id) values ('Level 11', 'c0000000-0000-0000-0000-000000000010') $$,
                 'CF002', null, 'an 11th level is rejected');

-- a two-level subtree: Branch > Leaf
insert into public.folders (id, name) values ('c1000000-0000-0000-0000-000000000001', 'Branch');
insert into public.folders (id, name, parent_id) values
  ('c1000000-0000-0000-0000-000000000002', 'Leaf', 'c1000000-0000-0000-0000-000000000001');
select throws_ok($$ update public.folders set parent_id = 'c0000000-0000-0000-0000-000000000009'
                    where id = 'c1000000-0000-0000-0000-000000000001' $$,
                 'CF002', null, 'moving a subtree past level 10 is rejected');
select lives_ok($$ update public.folders set parent_id = 'c0000000-0000-0000-0000-000000000008'
                   where id = 'c1000000-0000-0000-0000-000000000001' $$,
                'a subtree can be moved so that it ends at level 10');
update public.folders set parent_id = null where id = 'c1000000-0000-0000-0000-000000000001';

-- cycles
select throws_ok($$ update public.folders set parent_id = id where id = 'c0000000-0000-0000-0000-000000000001' $$,
                 'CF001', null, 'a folder cannot be its own parent');
select throws_ok($$ insert into public.folders (id, name, parent_id)
                    values ('c2000000-0000-0000-0000-000000000001', 'Self', 'c2000000-0000-0000-0000-000000000001') $$,
                 'CF001', null, 'a new folder cannot be its own parent');
select throws_ok($$ update public.folders set parent_id = 'c0000000-0000-0000-0000-000000000003'
                    where id = 'c0000000-0000-0000-0000-000000000001' $$,
                 'CF001', null, 'a folder cannot be moved under its own grandchild');

-- sibling names
select throws_ok($$ insert into public.folders (name) values ('  bRANCH ') $$,
                 '23505', null, 'duplicate top-level names are rejected, ignoring case and spaces');
select throws_ok($$ insert into public.folders (name, parent_id) values ('LEAF', 'c1000000-0000-0000-0000-000000000001') $$,
                 '23505', null, 'duplicate nested sibling names are rejected');
select lives_ok($$ insert into public.folders (id, name) values ('c1000000-0000-0000-0000-000000000003', 'Leaf') $$,
                'the same name under a different parent works');
select throws_ok($$ update public.folders set parent_id = 'c1000000-0000-0000-0000-000000000001'
                    where id = 'c1000000-0000-0000-0000-000000000003' $$,
                 '23505', null, 'moving a folder next to one with the same name is rejected');

-- moving a recording is not recorder activity
insert into public.recordings (id, user_id, title, folder_id, updated_at) values
  ('20000000-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'In leaf',
   'c1000000-0000-0000-0000-000000000002', '2000-01-01T00:00:00Z');
update public.recordings set folder_id = 'c1000000-0000-0000-0000-000000000001'
  where id = '20000000-0000-0000-0000-000000000002';
select is((select updated_at from public.recordings where id = '20000000-0000-0000-0000-000000000002'),
          '2000-01-01T00:00:00Z'::timestamptz, 'moving a recording leaves updated_at alone');
update public.recordings set status = 'recording' where id = '20000000-0000-0000-0000-000000000002';
select is((select updated_at from public.recordings where id = '20000000-0000-0000-0000-000000000002'),
          now(), 'a status update (heartbeat) still changes updated_at');

-- another user can't touch C's tree
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ update public.folders set parent_id = 'c1000000-0000-0000-0000-000000000001'
                    where id = 'f0000000-0000-0000-0000-00000000000b' $$,
                 '42501', null, 'B cannot move a folder into C folder');
reset role;
select throws_ok($$ insert into public.folders (user_id, name, parent_id)
                    values ('bbbbbbbb-0000-0000-0000-000000000002', 'x', 'c1000000-0000-0000-0000-000000000001') $$,
                 '42501', null, 'the trigger rejects a foreign parent even when RLS is bypassed');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- Trash
-- Fixtures belong to a fourth user, D. Trash > Top > Middle > Bottom, with a
-- recording in each. now() is fixed inside this transaction, so a recording in
-- the "recording" state is live unless it is given an older updated_at.
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-000000000004', 'd@x.test');
-- D makes more recordings than a day allows, and limits aren't what is tested here.
insert into public.plans (id, name) values ('unlimited', 'Unlimited');
insert into public.subscriptions (user_id, plan_id) values ('dddddddd-0000-0000-0000-000000000004', 'unlimited');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-0000-0000-000000000004","role":"authenticated"}', true);

insert into public.folders (id, name) values ('d0000000-0000-0000-0000-000000000001', 'Top');
insert into public.folders (id, name, parent_id) values
  ('d0000000-0000-0000-0000-000000000002', 'Middle', 'd0000000-0000-0000-0000-000000000001');
insert into public.folders (id, name, parent_id) values
  ('d0000000-0000-0000-0000-000000000003', 'Bottom', 'd0000000-0000-0000-0000-000000000002'),
  ('d0000000-0000-0000-0000-000000000004', 'Earlier', 'd0000000-0000-0000-0000-000000000002');
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('30000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004', 'D in top',     'd0000000-0000-0000-0000-000000000001', 'ready'),
  ('30000000-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000004', 'D in middle',  'd0000000-0000-0000-0000-000000000002', 'ready'),
  ('30000000-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000004', 'D in bottom',  'd0000000-0000-0000-0000-000000000003', 'ready'),
  ('30000000-0000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000004', 'D in earlier', 'd0000000-0000-0000-0000-000000000004', 'ready'),
  ('30000000-0000-0000-0000-000000000005', 'dddddddd-0000-0000-0000-000000000004', 'D early rec',  'd0000000-0000-0000-0000-000000000002', 'ready');

-- the Trash columns can't be written directly
select throws_ok($$ update public.folders set deleted_at = now(), deleted_with = id
                    where id = 'd0000000-0000-0000-0000-000000000001' $$,
                 '42501', null, 'a user cannot mark a folder as deleted directly');
select throws_ok($$ update public.recordings set deleted_at = now(), deleted_with = id
                    where id = '30000000-0000-0000-0000-000000000001' $$,
                 '42501', null, 'a user cannot mark a recording as deleted directly');
select throws_ok($$ insert into public.folders (name, deleted_at, deleted_with) values ('x', now(), gen_random_uuid()) $$,
                 '42501', null, 'a user cannot insert a folder already in Trash');
select throws_ok($$ insert into public.recordings (user_id, title, deleted_at, deleted_with)
                    values ('dddddddd-0000-0000-0000-000000000004', 'x', now(), gen_random_uuid()) $$,
                 '42501', null, 'a user cannot insert a recording already in Trash');

-- trashing a folder; what was trashed before keeps its own entry
select lives_ok($$ select public.trash_folder('d0000000-0000-0000-0000-000000000004') $$, 'owner can trash a folder');
select lives_ok($$ select public.trash_recording('30000000-0000-0000-0000-000000000005') $$, 'owner can trash a recording');
select lives_ok($$ select public.trash_folder('d0000000-0000-0000-0000-000000000002') $$, 'owner can trash a folder with contents');
select results_eq(
  $$ select id from public.folders where deleted_with = 'd0000000-0000-0000-0000-000000000002' order by id $$,
  $$ values ('d0000000-0000-0000-0000-000000000002'::uuid), ('d0000000-0000-0000-0000-000000000003'::uuid) $$,
  'trashing a folder marks its subfolders');
select results_eq(
  $$ select id from public.recordings where deleted_with = 'd0000000-0000-0000-0000-000000000002' order by id $$,
  $$ values ('30000000-0000-0000-0000-000000000002'::uuid), ('30000000-0000-0000-0000-000000000003'::uuid) $$,
  'and their recordings');
select results_eq(
  $$ select deleted_with from public.recordings
     where id in ('30000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000005') order by id $$,
  $$ values ('d0000000-0000-0000-0000-000000000004'::uuid), ('30000000-0000-0000-0000-000000000005'::uuid) $$,
  'items trashed earlier keep their own entry');
select results_eq(
  $$ select x ->> 'name' from json_array_elements(public.get_dashboard_data() -> 'folders') x $$,
  $$ values ('Top') $$,
  'the dashboard data has no trashed folders');
select results_eq(
  $$ select x ->> 'title' from json_array_elements(public.get_dashboard_data() -> 'recordings') x $$,
  $$ values ('D in top') $$,
  'nor trashed recordings');
select results_eq(
  $$ select x ->> 'kind', x ->> 'name', x ->> 'path', (x ->> 'folder_count')::int, (x ->> 'recording_count')::int
     from json_array_elements(public.get_trash()) x order by 2 $$,
  $$ values ('recording', 'D early rec', '["Top", "Middle"]', 0, 0),
            ('folder', 'Earlier', '["Top", "Middle"]', 0, 1),
            ('folder', 'Middle', '["Top"]', 1, 2) $$,
  'get_trash lists one row per entry, with its path and what went with it');
select throws_ok($$ select public.trash_folder('d0000000-0000-0000-0000-000000000002') $$,
                 'P0002', null, 'a folder already in Trash cannot be trashed again');
select throws_ok($$ select public.trash_recording('30000000-0000-0000-0000-000000000002') $$,
                 'P0002', null, 'a recording already in Trash cannot be trashed again');

-- nothing can be put into a trashed folder
select throws_ok($$ insert into public.folders (name, parent_id) values ('New', 'd0000000-0000-0000-0000-000000000002') $$,
                 'P0002', null, 'a folder cannot be created in a trashed folder');
select throws_ok($$ update public.folders set parent_id = 'd0000000-0000-0000-0000-000000000003'
                    where id = 'd0000000-0000-0000-0000-000000000001' $$,
                 'P0002', null, 'a folder cannot be moved into a trashed folder');
select throws_ok($$ insert into public.recordings (user_id, title, folder_id)
                    values ('dddddddd-0000-0000-0000-000000000004', 'x', 'd0000000-0000-0000-0000-000000000002') $$,
                 'P0002', null, 'a recording cannot be created in a trashed folder');
select throws_ok($$ update public.recordings set folder_id = 'd0000000-0000-0000-0000-000000000003'
                    where id = '30000000-0000-0000-0000-000000000001' $$,
                 'P0002', null, 'a recording cannot be moved into a trashed folder');

-- another user can't see or touch D's Trash
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is(public.get_trash()::text, '[]', 'B does not see D Trash');
select throws_ok($$ select public.trash_folder('d0000000-0000-0000-0000-000000000001') $$,
                 'P0002', null, 'B cannot trash D folder');
select throws_ok($$ select public.trash_recording('30000000-0000-0000-0000-000000000001') $$,
                 'P0002', null, 'B cannot trash D recording');
select throws_ok($$ select public.restore_from_trash('d0000000-0000-0000-0000-000000000002') $$,
                 'P0002', null, 'B cannot restore D folder');
select throws_ok($$ select public.delete_forever('d0000000-0000-0000-0000-000000000002') $$,
                 'P0002', null, 'B cannot delete D folder forever');
select lives_ok($$ select public.empty_trash() $$, 'B can empty their own (empty) Trash');
select throws_ok($$ select private.purge_trash() $$, '42501', null, 'a signed-in user cannot call purge_trash');
set local role anon;
select throws_ok($$ select public.get_trash() $$, '42501', null, 'anon cannot call get_trash');
select throws_ok($$ select public.trash_folder('d0000000-0000-0000-0000-000000000001') $$, '42501', null, 'anon cannot call trash_folder');
select throws_ok($$ select public.trash_recording('30000000-0000-0000-0000-000000000001') $$, '42501', null, 'anon cannot call trash_recording');
select throws_ok($$ select public.restore_from_trash('d0000000-0000-0000-0000-000000000002') $$, '42501', null, 'anon cannot call restore_from_trash');
select throws_ok($$ select public.delete_forever('d0000000-0000-0000-0000-000000000002') $$, '42501', null, 'anon cannot call delete_forever');
select throws_ok($$ select public.empty_trash() $$, '42501', null, 'anon cannot call empty_trash');
select throws_ok($$ select private.purge_trash() $$, '42501', null, 'anon cannot call purge_trash');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-0000-0000-000000000004","role":"authenticated"}', true);
select is(json_array_length(public.get_trash()), 3, 'D Trash is untouched');

-- restore: to where it was, without what was trashed before it
select is(public.restore_from_trash('d0000000-0000-0000-0000-000000000002')::jsonb,
          '{"folder_id":"d0000000-0000-0000-0000-000000000001","name":"Middle"}'::jsonb,
          'a folder is restored to where it was');
select results_eq(
  $$ select count(*)::int from public.folders where id::text like 'd0%' and deleted_at is null
     union all
     select count(*)::int from public.recordings where deleted_at is null $$,
  $$ values (3), (3) $$,
  'with its contents, but not the items trashed before it');
select throws_ok($$ select public.restore_from_trash('d0000000-0000-0000-0000-000000000003') $$,
                 'P0002', null, 'only an entry can be restored, not something inside it');

-- restore: to the nearest live folder above
select public.trash_folder('d0000000-0000-0000-0000-000000000002');
select is(public.restore_from_trash('30000000-0000-0000-0000-000000000005')::jsonb,
          '{"folder_id":"d0000000-0000-0000-0000-000000000001","name":"D early rec"}'::jsonb,
          'a recording whose folder is in Trash is restored to the folder above');

-- restore: to Home
select public.trash_folder('d0000000-0000-0000-0000-000000000001');
select is(public.restore_from_trash('d0000000-0000-0000-0000-000000000004')::jsonb,
          '{"folder_id":null,"name":"Earlier"}'::jsonb,
          'with every folder above in Trash, it is restored to Home');

-- a trashed folder's name is free again; restoring then adds a suffix
select lives_ok($$ insert into public.folders (id, name) values ('d1000000-0000-0000-0000-000000000001', 'top') $$,
                'the name of a trashed folder can be used again');
insert into public.folders (name) values ('Top (2)');
select is(public.restore_from_trash('d0000000-0000-0000-0000-000000000001') ->> 'name', 'Top (3)',
          'a restored folder whose name is taken gets the next free suffix');

-- restore: to Home when the subtree no longer fits
select public.restore_from_trash('d0000000-0000-0000-0000-000000000002');
select public.trash_folder('d0000000-0000-0000-0000-000000000002'); -- Middle > Bottom, from inside Top
select lives_ok($test$
  do $$
  begin
    for level in 1..8 loop
      insert into public.folders (id, name, parent_id) values (
        ('d2000000-0000-0000-0000-' || lpad(level::text, 12, '0'))::uuid,
        'Deep ' || level,
        case when level > 1 then ('d2000000-0000-0000-0000-' || lpad((level - 1)::text, 12, '0'))::uuid end
      );
    end loop;
  end $$
$test$, 'fixture: a chain of 8 folders');
select lives_ok($$ update public.folders set parent_id = 'd2000000-0000-0000-0000-000000000008'
                   where id = 'd0000000-0000-0000-0000-000000000001' $$,
                'a folder moves to level 9: subfolders in Trash do not count towards the depth');
select is(public.restore_from_trash('d0000000-0000-0000-0000-000000000002') ->> 'folder_id', null,
          'a folder that would now pass 10 levels is restored to Home');

-- live recordings
insert into public.folders (id, name) values ('d3000000-0000-0000-0000-000000000001', 'Live');
insert into public.recordings (id, user_id, title, folder_id) values
  ('31000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004', 'D live', 'd3000000-0000-0000-0000-000000000001');
insert into public.recordings (id, user_id, title, updated_at) values
  ('31000000-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000004', 'D idle', now() - interval '3 minutes');
select throws_ok($$ select public.trash_recording('31000000-0000-0000-0000-000000000001') $$,
                 'CF003', null, 'a live recording cannot be trashed');
select throws_ok($$ select public.trash_folder('d3000000-0000-0000-0000-000000000001') $$,
                 'CF003', null, 'nor a folder containing one');
select is((select deleted_at from public.folders where id = 'd3000000-0000-0000-0000-000000000001'), null,
          'the refused folder stays out of Trash');
select lives_ok($$ select public.trash_recording('31000000-0000-0000-0000-000000000002') $$,
                'a recording idle for over 2 minutes can be trashed');

-- a device that was offline can still upload to a recording in Trash
select lives_ok($$ insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time)
                   values ('31000000-0000-0000-0000-000000000002', 0, 'late words', 0, 5)
                   on conflict (recording_id, chunk_index) do update set transcript = excluded.transcript $$,
                'chunks can be appended to a trashed recording');
select lives_ok($$ select public.finalize_recording('31000000-0000-0000-0000-000000000002', 10,
                   '[{"chunk_index":1,"transcript":"last words","start_time":5,"end_time":10}]') $$,
                'a trashed recording can be finalized');
select isnt((select deleted_at from public.recordings where id = '31000000-0000-0000-0000-000000000002'), null,
            'and stays in Trash');

-- delete_forever keeps an earlier entry from inside the deleted folder
insert into public.folders (id, name) values ('d4000000-0000-0000-0000-000000000001', 'Doomed');
insert into public.folders (id, name, parent_id) values
  ('d4000000-0000-0000-0000-000000000002', 'Doomed child', 'd4000000-0000-0000-0000-000000000001'),
  ('d4000000-0000-0000-0000-000000000003', 'Kept entry', 'd4000000-0000-0000-0000-000000000001');
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('32000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004', 'D doomed', 'd4000000-0000-0000-0000-000000000002', 'ready'),
  ('32000000-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000004', 'D kept',   'd4000000-0000-0000-0000-000000000003', 'ready'),
  ('32000000-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000004', 'D loose',  'd4000000-0000-0000-0000-000000000001', 'ready');
select public.finalize_recording('32000000-0000-0000-0000-000000000001', 5,
  '[{"chunk_index":0,"transcript":"gone","start_time":0,"end_time":5}]');
insert into public.ai_conversations (recording_id, user_id) values
  ('32000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004');
select public.trash_folder('d4000000-0000-0000-0000-000000000003');
select public.trash_recording('32000000-0000-0000-0000-000000000003');
select public.trash_folder('d4000000-0000-0000-0000-000000000001');
select results_eq(
  $$ select unnest(public.delete_forever('d4000000-0000-0000-0000-000000000001')) $$,
  $$ values ('32000000-0000-0000-0000-000000000001'::uuid) $$,
  'deleting a folder entry forever returns the recordings it deleted, not those of earlier entries');
reset role;
select is_empty(
  $$ select 1 from public.folders where id in ('d4000000-0000-0000-0000-000000000001', 'd4000000-0000-0000-0000-000000000002')
     union all select 1 from public.recordings where id = '32000000-0000-0000-0000-000000000001'
     union all select 1 from public.chunks where recording_id = '32000000-0000-0000-0000-000000000001'
     union all select 1 from public.recording_ai where recording_id = '32000000-0000-0000-0000-000000000001'
     union all select 1 from public.ai_conversations where recording_id = '32000000-0000-0000-0000-000000000001' $$,
  'it leaves no folders, recordings, chunks or AI rows');
select set_eq(
  $$ select parent_id, deleted_with from public.folders where id = 'd4000000-0000-0000-0000-000000000003'
     union all
     select folder_id, deleted_with from public.recordings
     where id in ('32000000-0000-0000-0000-000000000002', '32000000-0000-0000-0000-000000000003') $$,
  $$ values (null::uuid, 'd4000000-0000-0000-0000-000000000003'::uuid),
            ('d4000000-0000-0000-0000-000000000003'::uuid, 'd4000000-0000-0000-0000-000000000003'::uuid),
            (null::uuid, '32000000-0000-0000-0000-000000000003'::uuid) $$,
  'earlier entries from inside it stay in Trash, with their contents');

-- purge_trash: 31 days old goes, 29 days old stays
update public.folders set deleted_at = now() - interval '31 days' where deleted_with = 'd4000000-0000-0000-0000-000000000003';
update public.recordings set deleted_at = now() - interval '31 days' where deleted_with = 'd4000000-0000-0000-0000-000000000003';
update public.recordings set deleted_at = now() - interval '29 days' where id = '32000000-0000-0000-0000-000000000003';
select lives_ok($$ select private.purge_trash() $$, 'purge_trash runs');
select is_empty(
  $$ select 1 from public.folders where id = 'd4000000-0000-0000-0000-000000000003'
     union all select 1 from public.recordings where id = '32000000-0000-0000-0000-000000000002' $$,
  'purge_trash removes an entry 31 days old');
select isnt_empty($$ select 1 from public.recordings where id = '32000000-0000-0000-0000-000000000003' $$,
                  'and keeps one 29 days old');
select isnt_empty($$ select 1 from cron.job where jobname = 'purge-trash' and schedule = '17 3 * * *' $$,
                  'the daily cleanup is scheduled');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-0000-0000-000000000004","role":"authenticated"}', true);

-- the ids of deleted recordings
insert into public.recordings (id, user_id, title, status) values
  ('34000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004', 'D single', 'ready'),
  ('34000000-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000004', 'D emptied', 'ready');
insert into public.folders (id, name) values ('d6000000-0000-0000-0000-000000000001', 'Nothing inside');
select public.trash_recording('34000000-0000-0000-0000-000000000001');
select public.trash_folder('d6000000-0000-0000-0000-000000000001');
select is(public.delete_forever('34000000-0000-0000-0000-000000000001'),
          array['34000000-0000-0000-0000-000000000001']::uuid[],
          'deleting a recording entry returns its id');
select is(public.delete_forever('d6000000-0000-0000-0000-000000000001'), '{}'::uuid[],
          'an entry without recordings returns none, and is not reported missing');
select throws_ok($$ select public.delete_forever('d6000000-0000-0000-0000-000000000001') $$,
                 'P0002', null, 'once gone, it is');

-- empty_trash
insert into public.folders (id, name) values ('d5000000-0000-0000-0000-000000000002', 'Emptied with its recording');
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('33000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004', 'D inside', 'd5000000-0000-0000-0000-000000000002', 'ready');
select public.trash_recording('34000000-0000-0000-0000-000000000002');
select public.trash_folder('d5000000-0000-0000-0000-000000000002');
-- Not everything in this account's Trash was made just above, so it is read first.
create temp table expected_ids as select id from public.recordings where deleted_at is not null;
select set_eq(
  $$ select unnest(public.empty_trash()) $$,
  $$ select id from expected_ids $$,
  'emptying Trash returns every recording it deleted');
select is(public.get_trash()::text, '[]', 'Trash is empty afterwards');
select is(public.empty_trash(), '{}'::uuid[], 'emptying an empty Trash returns none');
select ok((select count(*) from expected_ids) >= 2, 'fixture: several recordings were emptied');
select is_empty($$ select 1 from public.folders where deleted_at is not null
                   union all select 1 from public.recordings where deleted_at is not null $$,
                'and no trashed rows are left behind');

-- ---------------------------------------------------------------------------
-- Chat across all recordings
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values
  ('eeeeeeee-0000-0000-0000-000000000005', 'e@x.test'),
  ('ffffffff-0000-0000-0000-000000000006', 'f@x.test');
insert into public.folders (id, user_id, name, parent_id) values
  ('e1000000-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000005', 'Biology', null),
  ('e1000000-0000-0000-0000-000000000002', 'eeeeeeee-0000-0000-0000-000000000005', 'Week 1', 'e1000000-0000-0000-0000-000000000001'),
  ('e1000000-0000-0000-0000-000000000003', 'eeeeeeee-0000-0000-0000-000000000005', 'Binned', null);
insert into public.recordings (id, user_id, title, folder_id, status, created_at) values
  ('e2000000-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000005', 'Cells', 'e1000000-0000-0000-0000-000000000001', 'ready', now() - interval '3 days'),
  ('e2000000-0000-0000-0000-000000000002', 'eeeeeeee-0000-0000-0000-000000000005', 'Unsaved', 'e1000000-0000-0000-0000-000000000002', 'recording', now() - interval '2 days'),
  ('e2000000-0000-0000-0000-000000000003', 'eeeeeeee-0000-0000-0000-000000000005', 'Loose', null, 'ready', now() - interval '1 day'),
  ('e2000000-0000-0000-0000-000000000004', 'eeeeeeee-0000-0000-0000-000000000005', 'Thrown away', 'e1000000-0000-0000-0000-000000000003', 'ready', now());
insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time) values
  ('e2000000-0000-0000-0000-000000000002', 0, 'live darn words', 0, 5),
  ('e2000000-0000-0000-0000-000000000003', 0, 'raw text', 0, 5);
insert into public.recording_ai (recording_id, timed_transcript, summary) values
  ('e2000000-0000-0000-0000-000000000001', 'abcdefghij', 'Sum'),
  ('e2000000-0000-0000-0000-000000000004', 'binned text', null);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}', true);
select public.trash_folder('e1000000-0000-0000-0000-000000000003');

-- sending
create temp table chat as select public.send_chat_message(
  E'  \nCompare the lectures\nin detail  ', null,
  '[{"type":"folder","id":"e1000000-0000-0000-0000-000000000001"},
    {"type":"recording","id":"e2000000-0000-0000-0000-000000000003"},
    {"type":"folder","id":"e1000000-0000-0000-0000-000000000001"}]') as id;
grant select on chat to authenticated, anon;
select is((select title from public.chats), 'Compare the lectures', 'a new chat is titled from the first line');
select is((select content from public.chat_messages), E'Compare the lectures\nin detail', 'the question is stored trimmed');
select is((select mentions from public.chat_messages),
  '[{"type":"folder","id":"e1000000-0000-0000-0000-000000000001","name":"Biology"},
    {"type":"recording","id":"e2000000-0000-0000-0000-000000000003","name":"Loose"}]'::jsonb,
  'mentions are stored once each, in order, with their names');
select throws_ok($$ select public.send_chat_message('   ') $$, '22023', null, 'a blank question is refused');
select throws_ok($$ select public.send_chat_message(repeat('x', 2001)) $$, '22023', null, 'a too long question is refused');
select throws_ok($$ select public.send_chat_message('q', null, '{}') $$, '22023', null, 'mentions must be an array');
select throws_ok($$ select public.send_chat_message('q', null, '[{"type":"chat","id":"e2000000-0000-0000-0000-000000000003"}]') $$,
                 '22023', null, 'an unknown mention type is refused');
select throws_ok($$ select public.send_chat_message('q', null, (select jsonb_agg(jsonb_build_object('type', 'recording', 'id', 'e2000000-0000-0000-0000-000000000003')) from generate_series(1, 21))) $$,
                 '22023', null, 'more than 20 mentions are refused');
select throws_ok($$ select public.send_chat_message('q', null, '[{"type":"folder","id":"e1000000-0000-0000-0000-000000000003"}]') $$,
                 'CH005', null, 'a folder in Trash cannot be mentioned');
select throws_ok($$ select public.send_chat_message('q', null, '[{"type":"recording","id":"e2000000-0000-0000-0000-000000000004"}]') $$,
                 'CH005', null, 'a recording in Trash cannot be mentioned');
select is((select count(*)::int from public.chats), 1, 'a refused question leaves no chat behind');

-- writes go through the functions only
select throws_ok($$ insert into public.chats (title) values ('x') $$, '42501', null, 'chats cannot be inserted directly');
select throws_ok($$ insert into public.chat_messages (chat_id, seq, role, content) select id, 9, 'assistant', 'x' from chat $$,
                 '42501', null, 'messages cannot be inserted directly');
select throws_ok($$ update public.chat_messages set content = 'x' $$, '42501', null, 'messages cannot be edited');
select throws_ok($$ delete from public.chat_messages $$, '42501', null, 'messages cannot be deleted on their own');
select throws_ok($$ update public.chats set answer_token = null $$, '42501', null, 'the claim cannot be written directly');
select lives_ok($$ update public.chats set title = 'Renamed' where id = (select id from chat) $$, 'the owner can rename a chat');
select throws_ok($$ update public.chats set title = '' $$, '23514', null, 'an empty title is rejected');

-- claiming and finishing
create temp table claim as select public.claim_chat_answer((select id from chat)) as token;
grant select on claim to authenticated;
select is((select count from public.usage where metric = 'chat_answers'), 1, 'a claim counts one answer');
select throws_ok($$ select public.claim_chat_answer((select id from chat)) $$, 'CH002', null, 'a second claim is refused');
select throws_ok($$ select public.send_chat_message('another', (select id from chat)) $$, 'CH002', null,
                 'no new question while an answer is being written');
select is(public.finish_chat_answer((select id from chat), gen_random_uuid(), 'forged'), false, 'a wrong token stores nothing');
select is(public.finish_chat_answer((select id from chat), (select token from claim), '  '), true, 'blank content releases the claim');
select is((select count(*)::int from public.chat_messages), 1, 'and stores no answer');
select is(public.finish_chat_answer((select id from chat), (select token from claim), 'late'), false, 'a released token is stale');

create temp table claim2 as select public.claim_chat_answer((select id from chat)) as token;
grant select on claim2 to authenticated, anon;
select throws_ok($$ select public.finish_chat_answer((select id from chat), (select token from claim2), 'a', 'streaming') $$,
                 '22023', null, 'an unknown status is refused');
select is(public.finish_chat_answer((select id from chat), (select token from claim2), 'Partial answer', 'stopped', '{"used":2}'),
          true, 'the claim holder stores the answer');
select is(public.finish_chat_answer((select id from chat), (select token from claim2), 'again'), false, 'a second save stores nothing');
select results_eq($$ select seq, role, content, status, context from public.chat_messages order by seq desc limit 1 $$,
                  $$ values (2, 'assistant'::text, 'Partial answer'::text, 'stopped'::text, '{"used":2}'::jsonb) $$,
                  'the answer is stored after the question');
select throws_ok($$ select public.claim_chat_answer((select id from chat)) $$, 'CH003', null, 'an answered chat has nothing to claim');

-- an expired claim
select public.send_chat_message('follow-up', (select id from chat));
create temp table claim3 as select public.claim_chat_answer((select id from chat)) as token;
grant select on claim3 to authenticated;
reset role;
update public.chats set answer_started_at = now() - interval '6 minutes' where id = (select id from chat);
set local role authenticated;
select lives_ok($$ select public.send_chat_message('asked again', (select id from chat)) $$, 'an expired claim does not block a question');
select is(public.finish_chat_answer((select id from chat), (select token from claim3), 'too late'), false,
          'and its answer can no longer be stored');
create temp table claim4 as select public.claim_chat_answer((select id from chat)) as token;
reset role;
update public.chats set answer_started_at = now() - interval '6 minutes' where id = (select id from chat);
set local role authenticated;
select lives_ok($$ select public.claim_chat_answer((select id from chat)) $$, 'an expired claim can be replaced');

-- the daily limit
reset role;
update public.chats set answer_token = null, answer_started_at = null where id = (select id from chat);
update public.usage set count = (select chat_answers_per_day - 1 from public.plans where id = 'free')
where user_id = 'eeeeeeee-0000-0000-0000-000000000005' and metric = 'chat_answers';
insert into public.usage (user_id, day, metric, count)
values ('eeeeeeee-0000-0000-0000-000000000005', (now() at time zone 'utc')::date - 1, 'chat_answers', 50);
set local role authenticated;
create temp table claim5 as select public.claim_chat_answer((select id from chat)) as token;
grant select on claim5 to authenticated;
select public.finish_chat_answer((select id from chat), (select token from claim5), '');
select throws_ok($$ select public.claim_chat_answer((select id from chat)) $$, 'QU001', null,
                 'the daily limit holds, counting today only');
select is((select count from public.usage where metric = 'chat_answers' and day = (now() at time zone 'utc')::date), 25,
          'a refused claim is not counted');
select is((select answer_token from public.chats where id = (select id from chat)), null, 'and leaves no claim');
select throws_ok($$ update public.usage set count = 0 $$, '42501', null, 'usage cannot be lowered');
select throws_ok($$ delete from public.usage $$, '42501', null, 'usage cannot be deleted');
select throws_ok($$ insert into public.usage values (auth.uid(), current_date + 1, 'chat_answers', 0) $$,
                 '42501', null, 'usage cannot be inserted');
select throws_ok($$ select private.consume_quota('chat_answers') $$, '42501', null, 'the counting helper is not callable');

-- a full chat
reset role;
insert into public.chat_messages (chat_id, seq, role, content)
select (select id from chat), g, 'user', 'x' from generate_series(100, 100 + 498 - (select count(*)::int from public.chat_messages)) g;
set local role authenticated;
select throws_ok($$ select public.send_chat_message('one more', (select id from chat)) $$, 'CH004', null, 'a full chat takes no more');

-- context: sizes
select is((public.get_chat_sources() ->> 'total')::int, 3, 'no mentions covers everything outside Trash');
select is(
  (select array_agg(x ->> 'title') from json_array_elements(public.get_chat_sources() -> 'recordings') x),
  array['Loose', 'Unsaved', 'Cells'], 'newest first');
select is(
  (select array_agg(x ->> 'title') from json_array_elements(public.get_chat_sources(array['e1000000-0000-0000-0000-000000000001']::uuid[]) -> 'recordings') x),
  array['Unsaved', 'Cells'], 'a folder covers its subfolders and nothing else');
select is((public.get_chat_sources(array['e1000000-0000-0000-0000-000000000002']::uuid[]) -> 'recordings' -> 0 -> 'path')::jsonb,
          '["Biology","Week 1"]'::jsonb, 'with the folder path from the top');
select is((public.get_chat_sources('{}', array['e2000000-0000-0000-0000-000000000001']::uuid[]) -> 'recordings' -> 0)::jsonb
            - 'created_at' - 'id',
          '{"title":"Cells","path":["Biology"],"duration":0,"language":"en","status":"ready","chars":10,"summary_chars":3}'::jsonb,
          'sizes come from the stored transcript and summary');
select is((public.get_chat_sources('{}', array['e2000000-0000-0000-0000-000000000002']::uuid[]) -> 'recordings' -> 0 ->> 'chars')::int,
          15, 'an unsaved recording is sized from its chunks');
select is(public.get_chat_sources(array['e1000000-0000-0000-0000-000000000003']::uuid[], array['e2000000-0000-0000-0000-000000000004']::uuid[])::jsonb,
          '{"total":0,"recordings":[]}'::jsonb, 'trashed mentions cover nothing, not everything');

-- context: text
select is(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000001","head":20}]')::jsonb,
          '[{"id":"e2000000-0000-0000-0000-000000000001","head":"abcdefghij","tail":"","cut":false}]'::jsonb,
          'a transcript that fits comes whole');
select is(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000001","head":3,"tail":2}]')::jsonb,
          '[{"id":"e2000000-0000-0000-0000-000000000001","head":"abc","tail":"ij","cut":true}]'::jsonb,
          'a longer one keeps the start and the end');
select is(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000001","summary":true}]') -> 0 ->> 'head', 'Sum',
          'a summary can be asked for');
select is(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000002","head":100}]') -> 0 ->> 'head', 'live words',
          'an unsaved recording comes back filtered');
select is(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000004","head":100},
                                  {"id":"e2000000-0000-0000-0000-000000000003","summary":true}]')::jsonb,
          '[]'::jsonb, 'trashed recordings and missing summaries are left out');
select throws_ok($$ select public.get_chat_texts('{}') $$, '22023', null, 'requests must be an array');
reset role;
insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time)
select 'e2000000-0000-0000-0000-000000000002', g,
       case g when 1 then 'darn ' || repeat('b', 199990) when 6 then repeat('c', 199990) || ' darn' else repeat('m', 200000) end, 5, 6
from generate_series(1, 6) g;
set local role authenticated;
select results_eq(
  $$ select x ->> 'head', x ->> 'tail', (x ->> 'cut')::boolean
     from json_array_elements(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000002","head":14,"tail":6}]')) x $$,
  $$ values ('live words bbb'::text, 'cccccc'::text, true) $$,
  'a transcript too long to filter at once has both ends filtered');

-- another user
select set_config('request.jwt.claims', '{"sub":"ffffffff-0000-0000-0000-000000000006","role":"authenticated"}', true);
select is_empty($$ select 1 from public.chats $$, 'F cannot read E chats');
select is_empty($$ select 1 from public.chat_messages $$, 'F cannot read E messages');
select is_empty($$ select 1 from public.usage where user_id = 'eeeeeeee-0000-0000-0000-000000000005' $$, 'F cannot read E usage');
update public.chats set title = 'pwned' where id = (select id from chat);
delete from public.chats where id = (select id from chat);
select throws_ok($$ select public.send_chat_message('hi', (select id from chat)) $$, 'P0002', null, 'F cannot send to E chat');
select throws_ok($$ select public.claim_chat_answer((select id from chat)) $$, 'P0002', null, 'F cannot claim in E chat');
select throws_ok($$ select public.finish_chat_answer((select id from chat), (select token from claim2), 'x') $$,
                 'P0002', null, 'F cannot finish in E chat');
select throws_ok($$ select public.send_chat_message('hi', null, '[{"type":"folder","id":"e1000000-0000-0000-0000-000000000001"}]') $$,
                 'CH005', null, 'F cannot mention E folder');
select throws_ok($$ select public.send_chat_message('hi', null, '[{"type":"recording","id":"e2000000-0000-0000-0000-000000000001"}]') $$,
                 'CH005', null, 'F cannot mention E recording');
select is(public.get_chat_sources(array['e1000000-0000-0000-0000-000000000001']::uuid[], array['e2000000-0000-0000-0000-000000000001']::uuid[])::jsonb,
          '{"total":0,"recordings":[]}'::jsonb, 'F gets no sources from E ids');
select is(public.get_chat_texts('[{"id":"e2000000-0000-0000-0000-000000000001","head":100}]')::jsonb, '[]'::jsonb,
          'F gets no text from E ids');

set local role anon;
select throws_ok($$ select public.send_chat_message('hi') $$, '42501', null, 'anon cannot send');
select throws_ok($$ select public.claim_chat_answer(gen_random_uuid()) $$, '42501', null, 'anon cannot claim');
select throws_ok($$ select public.finish_chat_answer(gen_random_uuid(), gen_random_uuid(), 'x') $$, '42501', null, 'anon cannot finish');
select throws_ok($$ select public.get_chat_sources() $$, '42501', null, 'anon cannot list sources');
select throws_ok($$ select public.get_chat_texts('[]') $$, '42501', null, 'anon cannot read texts');
select throws_ok($$ select 1 from public.chats $$, '42501', null, 'anon has no access to chats');

reset role;
select results_eq($$ select title from public.chats $$, $$ values ('Renamed'::text) $$, 'F neither renamed nor deleted E chat');

-- deleting
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}', true);
delete from public.chats where id = (select id from chat);
select is_empty($$ select 1 from public.chat_messages $$, 'deleting a chat removes its messages');
select is((select count(*)::int from public.usage where metric = 'chat_answers'), 2, 'but not the usage count');
reset role;
update public.usage set count = 0 where user_id = 'eeeeeeee-0000-0000-0000-000000000005';
set local role authenticated;
select public.send_chat_message('last one');
reset role;
delete from auth.users where id = 'eeeeeeee-0000-0000-0000-000000000005';
select is_empty($$ select 1 from public.chats union all select 1 from public.chat_messages
                   union all select 1 from public.usage where user_id = 'eeeeeeee-0000-0000-0000-000000000005' $$, 'deleting a user removes everything');

-- ---------------------------------------------------------------------------
-- Usage limits
-- Fixtures belong to two more users, G and H, and to a plan of the test's own
-- with small limits.
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values
  ('99999999-0000-0000-0000-000000000007', 'g@x.test'),
  ('88888888-0000-0000-0000-000000000008', 'h@x.test');
-- The DETAIL of a refusal, which is how the app knows when the limit resets.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  return 'allowed';
exception when sqlstate 'QU001' then
  get stacked diagnostics v_detail = pg_exception_detail;
  return v_detail;
end $$;
grant execute on function pg_temp.refusal(text) to authenticated;
create temp table today as select (now() at time zone 'utc')::date as day;
grant select on today to authenticated;

select results_eq(
  $$ select name, chat_answers_per_day, recording_answers_per_day, summaries_per_day,
            recordings_per_day, recordings_per_month, planner_scans_per_day
     from public.plans where id = 'free' $$,
  $$ values ('Free'::text, 25, 50, 15, 10, 150, 15) $$,
  'the free plan starts with the planned limits');
select is((select ai_requests_per_day from private.app_limits), 500, 'and the app with its own');
select throws_ok($$ update public.plans set summaries_per_day = -1 $$, '23514', null, 'a limit cannot be negative');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000007","role":"authenticated"}', true);

-- nothing about limits can be written through the API
select is((select count(*)::int from public.plans), 4, 'a user can read the plans');
select results_eq(
  $$ select id, name from public.plans where id in ('free', 'plus', 'pro') order by id $$,
  $$ values ('free', 'Free'), ('plus', 'Plus'), ('pro', 'Pro') $$,
  'the plans settings shows exist, under the names it matches them by');
select throws_ok($$ insert into public.plans (id, name) values ('mine', 'Mine') $$, '42501', null, 'a user cannot add a plan');
select throws_ok($$ update public.plans set summaries_per_day = null $$, '42501', null, 'a user cannot change a plan');
select throws_ok($$ delete from public.plans $$, '42501', null, 'a user cannot delete a plan');
select throws_ok($$ insert into public.subscriptions (user_id, plan_id) values (auth.uid(), 'free') $$,
                 '42501', null, 'a user cannot subscribe themselves');
select throws_ok($$ update public.subscriptions set plan_id = 'free' $$, '42501', null, 'a user cannot change a subscription');
select throws_ok($$ delete from public.subscriptions $$, '42501', null, 'a user cannot delete a subscription');
select throws_ok($$ select * from private.app_usage $$, '42501', null, 'a user cannot read the app''s usage');
select throws_ok($$ update private.app_usage set count = 0 $$, '42501', null, 'or lower it');
select throws_ok($$ update private.app_limits set ai_requests_per_day = null $$, '42501', null, 'or lift its limit');

select is(public.get_my_limits()::jsonb ->> 'plan', 'Free', 'without a subscription row the plan is Free');
select results_eq(
  $$ select x ->> 'metric', (x ->> 'day_limit')::int, (x ->> 'month_limit')::int, (x ->> 'day_used')::int, (x ->> 'month_used')::int
     from json_array_elements(public.get_my_limits() -> 'metrics') x $$,
  $$ values ('recordings'::text, 10, 150, 0, 0), ('chat_answers', 25, null::int, 0, 0), ('recording_answers', 50, null, 0, 0),
            ('summaries', 15, null, 0, 0), ('planner_scans', 15, null, 0, 0) $$,
  'with every limit and nothing used');

-- counting for the AI routes
select throws_ok($$ select public.consume_quota('chat_answers') $$, '22023', null, 'chat answers are only counted by claiming');
select throws_ok($$ select public.consume_quota('recordings') $$, '22023', null, 'recordings are only counted by creating one');
select throws_ok($$ select public.consume_quota(null) $$, '22023', null, 'a metric is required');
select lives_ok($$ select public.consume_quota('summaries') $$, 'a summary can be counted');
select is((select count from public.usage where metric = 'summaries'), 1, 'as one use');
reset role;
update public.usage set count = 14
where user_id = '99999999-0000-0000-0000-000000000007' and metric = 'summaries';
create temp table app_before as select count from private.app_usage where day = (select day from today);
set local role authenticated;
select lives_ok($$ select public.consume_quota('summaries') $$, 'the last use of the day is allowed');
select is(pg_temp.refusal($$ select public.consume_quota('summaries') $$), 'day', 'and the next one refused, until tomorrow');
select is((select count from public.usage where metric = 'summaries'), 15, 'a refused use is not counted');
reset role;
select is((select count from private.app_usage where day = (select day from today)),
          (select count + 1 from app_before), 'nor against the app');

-- a user's own subscription row changes their limits
insert into public.plans (id, name, chat_answers_per_day, recording_answers_per_day, summaries_per_day,
                          recordings_per_day, recordings_per_month, planner_scans_per_day)
values ('test', 'Test', 1, 1, 0, 2, 100, null);
insert into public.subscriptions (user_id, plan_id) values ('99999999-0000-0000-0000-000000000007', 'test');
set local role authenticated;
select is(public.get_my_limits() ->> 'plan', 'Test', 'a subscription row sets the plan');
select is((select count(*)::int from public.subscriptions), 1, 'which the user can read');
select lives_ok($$ select public.consume_quota('recording_answers') $$, 'a question in a recording within the plan');
select is(pg_temp.refusal($$ select public.consume_quota('recording_answers') $$), 'day', 'and one over it');

select is(pg_temp.refusal($$ select public.consume_quota('summaries') $$), 'day', 'a limit of 0 allows nothing');

create temp table chat_g as select public.send_chat_message('first') as id;
create temp table claim_g as select public.claim_chat_answer((select id from chat_g)) as token;
select public.finish_chat_answer((select id from chat_g), (select token from claim_g), 'answer');
delete from public.chats where id = (select id from chat_g);
create temp table chat_g2 as select public.send_chat_message('second') as id;
grant select on chat_g2 to authenticated, anon;
select is(pg_temp.refusal($$ select public.claim_chat_answer((select id from chat_g2)) $$), 'day',
          'the chat limit holds, and deleting a chat gives nothing back');

-- recordings, per day
select lives_ok($$ insert into public.recordings (id, user_id, title, status) values
  ('40000000-0000-0000-0000-000000000001', auth.uid(), 'G one', 'recording'),
  ('40000000-0000-0000-0000-000000000002', auth.uid(), 'G two', 'ready') $$, 'recordings within the day''s limit');
select is(pg_temp.refusal($$ insert into public.recordings (user_id, title) values (auth.uid(), 'G three') $$), 'day',
          'inserting directly cannot pass the limit');
select public.trash_recording('40000000-0000-0000-0000-000000000002');
select public.delete_forever('40000000-0000-0000-0000-000000000002');
select is(pg_temp.refusal($$ insert into public.recordings (user_id, title) values (auth.uid(), 'G three') $$), 'day',
          'deleting a recording gives nothing back');
select is((select count from public.usage where metric = 'recordings'), 2, 'only new recordings are counted');

-- an existing recording is never refused
reset role;
update public.plans set recordings_per_day = 0, recordings_per_month = 0 where id = 'test';
set local role authenticated;
select lives_ok($$ update public.recordings set status = 'recording' where id = '40000000-0000-0000-0000-000000000001' $$,
                'a recording in progress can still be kept alive or taken over');
select lives_ok($$ insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time)
                   values ('40000000-0000-0000-0000-000000000001', 0, 'words', 0, 5) $$, 'uploaded to');
select lives_ok($$ select public.finalize_recording('40000000-0000-0000-0000-000000000001', 5, '[]') $$, 'and saved');

-- recordings, per month: what was used earlier in it counts, last month's doesn't
reset role;
update public.plans set recordings_per_day = null, recordings_per_month = 6 where id = 'test';
delete from public.usage where user_id = '99999999-0000-0000-0000-000000000007' and metric = 'recordings';
insert into public.usage (user_id, day, metric, count)
select '99999999-0000-0000-0000-000000000007', d, 'recordings', n
from today, lateral (values (date_trunc('month', day)::date, 5), (date_trunc('month', day)::date - 1, 100)) v(d, n);
set local role authenticated;
select lives_ok($$ insert into public.recordings (user_id, title) values (auth.uid(), 'G sixth') $$,
                'the last recording of the month is allowed');
select is(pg_temp.refusal($$ insert into public.recordings (user_id, title) values (auth.uid(), 'G seventh') $$), 'month',
          'and the next one refused, until next month');
select results_eq(
  $$ select (x ->> 'month_used')::int, (x ->> 'month_limit')::int
     from json_array_elements(public.get_my_limits() -> 'metrics') x where x ->> 'metric' = 'recordings' $$,
  $$ values (6, 6) $$, 'the month''s use is reported');
reset role;
update public.plans set recordings_per_day = 0 where id = 'test';
set local role authenticated;
select is(pg_temp.refusal($$ insert into public.recordings (user_id, title) values (auth.uid(), 'G seventh') $$), 'month',
          'with both used up, the month is named, as it resets later');

-- empty means unlimited
reset role;
update public.plans set summaries_per_day = null where id = 'test';
set local role authenticated;
select lives_ok($$ select public.consume_quota('summaries') from generate_series(1, 25) $$, 'no limit means no limit');

-- the app's limit on AI requests, for everyone together
reset role;
update private.app_limits set ai_requests_per_day =
  (select count + 1 from private.app_usage where day = (select day from today));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000008","role":"authenticated"}', true);
select is_empty($$ select 1 from public.usage $$, 'H cannot read G usage');
select is_empty($$ select 1 from public.subscriptions $$, 'H cannot read G subscription');
select is(public.get_my_limits() ->> 'plan', 'Free', 'G''s plan is not H''s');
select lives_ok($$ select public.consume_quota('summaries') $$, 'the app''s last request of the day is allowed');
select throws_ok($$ select public.consume_quota('recording_answers') $$, 'QU002', null, 'then nobody gets another');
select is_empty($$ select 1 from public.usage where metric = 'recording_answers' $$, 'and the user is not charged for it');
create temp table chat_h as select public.send_chat_message('hello') as id;
grant select on chat_h to authenticated;
select throws_ok($$ select public.claim_chat_answer((select id from chat_h)) $$, 'QU002', null, 'chat answers included');
select is((select answer_token from public.chats where id = (select id from chat_h)), null, 'which leaves no claim');
select lives_ok($$ insert into public.recordings (user_id, title) values (auth.uid(), 'H lecture') $$,
                'recording is not an AI request, so it goes on');
reset role;
delete from private.app_usage;
update private.app_limits set ai_requests_per_day = 0;
set local role authenticated;
select throws_ok($$ select public.consume_quota('summaries') $$, 'QU002', null, 'an app limit of 0 allows nothing');

set local role anon;
select throws_ok($$ select public.get_my_limits() $$, '42501', null, 'anon cannot read limits');
select throws_ok($$ select public.consume_quota('summaries') $$, '42501', null, 'anon cannot count');
select throws_ok($$ select 1 from public.plans $$, '42501', null, 'anon cannot read plans');
select throws_ok($$ select 1 from public.usage $$, '42501', null, 'anon cannot read usage');

-- maintenance writes have no user to count against
reset role;
select set_config('request.jwt.claims', '', true);
select lives_ok($$ insert into public.recordings (user_id, title)
                   values ('99999999-0000-0000-0000-000000000007', 'restored by hand') $$,
                'a row written without a signed-in user is not limited');
delete from auth.users where id = '99999999-0000-0000-0000-000000000007';
select is_empty($$ select 1 from public.usage where user_id = '99999999-0000-0000-0000-000000000007'
                   union all select 1 from public.subscriptions where user_id = '99999999-0000-0000-0000-000000000007' $$,
                'deleting a user removes their subscription and counts');

-- ---------------------------------------------------------------------------
-- Planner
-- Fixtures belong to two more users, I and J.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
delete from private.app_usage;
update private.app_limits set ai_requests_per_day = null;
insert into auth.users (id, email) values
  ('77777777-0000-0000-0000-000000000009', 'i@x.test'),
  ('66666666-0000-0000-0000-000000000010', 'j@x.test');
insert into public.folders (id, user_id, name) values
  ('71000000-0000-0000-0000-000000000001', '77777777-0000-0000-0000-000000000009', 'Biology'),
  ('71000000-0000-0000-0000-000000000002', '77777777-0000-0000-0000-000000000009', 'History'),
  ('71000000-0000-0000-0000-000000000003', '66666666-0000-0000-0000-000000000010', 'J folder');
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('72000000-0000-0000-0000-000000000001', '77777777-0000-0000-0000-000000000009', 'Cells', '71000000-0000-0000-0000-000000000001', 'ready'),
  ('72000000-0000-0000-0000-000000000002', '77777777-0000-0000-0000-000000000009', 'Genes', '71000000-0000-0000-0000-000000000001', 'ready'),
  ('72000000-0000-0000-0000-000000000003', '77777777-0000-0000-0000-000000000009', 'Live', null, 'recording'),
  ('72000000-0000-0000-0000-000000000004', '77777777-0000-0000-0000-000000000009', 'Binned', null, 'ready'),
  ('72000000-0000-0000-0000-000000000005', '77777777-0000-0000-0000-000000000009', 'Rome', '71000000-0000-0000-0000-000000000002', 'ready'),
  ('72000000-0000-0000-0000-000000000006', '66666666-0000-0000-0000-000000000010', 'J lecture', null, 'ready');
update public.recordings set deleted_at = now(), deleted_with = id where id = '72000000-0000-0000-0000-000000000004';
insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time) values
  ('72000000-0000-0000-0000-000000000001', 0, 'the midterm is on friday', 0, 5),
  ('72000000-0000-0000-0000-000000000002', 0, 'the midterm moved', 0, 5);
insert into public.planner_items (id, user_id, type, title) values
  ('73000000-0000-0000-0000-00000000000f', '66666666-0000-0000-0000-000000000010', 'exam', 'J exam');

-- Items by title, which is how the tests name them.
create function pg_temp.item(p_title text) returns uuid language sql as
  $$ select id from public.planner_items where title = p_title $$;
grant execute on function pg_temp.item(text) to authenticated;

set local role anon;
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, '42501', null, 'anon cannot claim a scan');
select throws_ok($$ select public.finish_planner_scan('72000000-0000-0000-0000-000000000001', '[]') $$, '42501', null, 'anon cannot finish a scan');
select throws_ok($$ select public.resolve_planner_proposal(gen_random_uuid(), true) $$, '42501', null, 'anon cannot answer a proposal');
select throws_ok($$ select 1 from public.planner_items $$, '42501', null, 'anon cannot read planner items');
select throws_ok($$ select 1 from public.planner_hints $$, '42501', null, 'anon cannot read planner hints');
select throws_ok($$ select 1 from public.planner_scans $$, '42501', null, 'anon cannot read planner scans');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000009","role":"authenticated"}', true);

-- claiming
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000003') $$, 'PL001', null,
                 'a recording still being made cannot be scanned');
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000004') $$, 'P0002', null,
                 'nor one in Trash');
select is_empty($$ select 1 from public.planner_scans union all select 1 from public.usage where metric = 'planner_scans' $$,
                'a refused claim leaves nothing and costs nothing');
select lives_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, 'a saved recording can be claimed');
select is((select count from public.usage where metric = 'planner_scans'), 1, 'which counts one scan');
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, 'PL003', null,
                 'a second claim is refused');
select is((select count from public.usage where metric = 'planner_scans'), 1, 'and not counted');
select throws_ok($$ insert into public.planner_scans (recording_id, user_id, text_hash)
                    values ('72000000-0000-0000-0000-000000000002', auth.uid(), 'x') $$,
                 '42501', null, 'a scan cannot be marked by hand');
select throws_ok($$ update public.planner_scans set finished_at = now() $$, '42501', null, 'or finished by hand');
select throws_ok($$ delete from public.planner_scans $$, '42501', null, 'or removed to scan again');

-- finishing
select throws_ok($$ select public.finish_planner_scan('72000000-0000-0000-0000-000000000001', '{}') $$, '22023', null,
                 'items must be an array');
select throws_ok($$ select public.finish_planner_scan('72000000-0000-0000-0000-000000000001', '[]', '[]',
                      (select jsonb_agg('{}'::jsonb) from generate_series(1, 201))) $$, '22023', null,
                 'at most 200 of each are taken');
select throws_ok($$ select public.finish_planner_scan('72000000-0000-0000-0000-000000000001',
                      '[{"type":"exam","title":"ok","quote":"q"},{"type":"party","title":"x","quote":"q"}]') $$,
                 '23514', null, 'an unknown type is refused');
select is_empty($$ select 1 from public.planner_items $$, 'and nothing of that answer is kept');
select is(public.finish_planner_scan('72000000-0000-0000-0000-000000000001',
  '[{"type":"exam","title":"Midterm","quote":"the midterm is on friday","date_words":"on friday","due_date":"2027-03-05","due_time":"10:00"},
    {"type":"assignment","title":"Report","quote":"hand in the report","date_words":null,"due_date":"2027-03-08","due_time":null},
    {"type":"quiz","title":"Pop quiz","quote":"a quiz","date_words":"soon","due_date":null,"due_time":null},
    {"type":"prep","title":"Read ch 6","quote":"read chapter six"},
    {"type":"prep","title":"Untouched","quote":"bring goggles"}]',
  '[{"text":"Mitosis will be on it","quote":"this will be on the exam"}]'), true, 'the claimed scan is stored');
select results_eq(
  $$ select status, recording_id, folder_id, quote, date_words, due_date, due_time
     from public.planner_items where title = 'Midterm' $$,
  $$ values ('suggested'::text, '72000000-0000-0000-0000-000000000001'::uuid, null::uuid,
             'the midterm is on friday'::text, 'on friday'::text, date '2027-03-05', time '10:00') $$,
  'as a suggestion tied to its recording');
select is((select count(*)::int from public.planner_items), 5, 'with every item');
select is((select count(*)::int from public.planner_hints), 1, 'and the hint');
select ok((select finished_at is not null from public.planner_scans), 'the recording is marked as scanned');
select is(public.finish_planner_scan('72000000-0000-0000-0000-000000000001', '[]'), false, 'a scan cannot be finished twice');
select is(public.finish_planner_scan('72000000-0000-0000-0000-000000000002', '[]'), false, 'or without a claim');
select is((select count(*)::int from public.planner_items), 5, 'and neither changes anything');
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, 'PL002', null,
                 'an unchanged transcript is not scanned again');
select is((select count from public.usage where metric = 'planner_scans'), 1, 'or counted again');

-- what the user may write
select lives_ok($$ insert into public.planner_items (type, title, due_date, notes, folder_id)
                   values ('assignment', 'Essay', '2027-03-10', 'my notes', '71000000-0000-0000-0000-000000000002') $$,
                'the user can add an item to their own course');
select is((select status from public.planner_items where title = 'Essay'), 'confirmed', 'which needs no review');
select throws_ok($$ insert into public.planner_items (type, title, folder_id) values ('exam', 'x', '71000000-0000-0000-0000-000000000003') $$,
                 '42501', null, 'not to another user''s folder');
select throws_ok($$ update public.planner_items set folder_id = '71000000-0000-0000-0000-000000000003' where title = 'Essay' $$,
                 '42501', null, 'or move it there');
select throws_ok($$ insert into public.planner_items (user_id, type, title) values ('66666666-0000-0000-0000-000000000010', 'exam', 'x') $$,
                 '42501', null, 'or add an item for another user');
select throws_ok($$ insert into public.planner_items (type, title, recording_id) values ('exam', 'x', '72000000-0000-0000-0000-000000000001') $$,
                 '42501', null, 'recording_id is not the user''s to set');
select throws_ok($$ insert into public.planner_items (type, title, quote) values ('exam', 'x', 'q') $$, '42501', null, 'nor quote');
select throws_ok($$ insert into public.planner_items (type, title, date_words) values ('exam', 'x', 'q') $$, '42501', null, 'nor date_words');
select throws_ok($$ insert into public.planner_items (type, title, proposed) values ('exam', 'x', '{"due_date":null}') $$, '42501', null, 'nor proposed');
select throws_ok($$ insert into public.planner_items (type, title, status) values ('exam', 'x', 'suggested') $$,
                 '42501', null, 'and an added item cannot pose as a found one');
select throws_ok($$ update public.planner_items set recording_id = null $$, '42501', null, 'recording_id cannot be changed');
select throws_ok($$ update public.planner_items set quote = 'x' $$, '42501', null, 'quote cannot be changed');
select throws_ok($$ update public.planner_items set date_words = 'x' $$, '42501', null, 'date_words cannot be changed');
select throws_ok($$ update public.planner_items set proposed = null $$, '42501', null, 'proposed cannot be changed');
select throws_ok($$ update public.planner_items set user_id = '66666666-0000-0000-0000-000000000010' $$, '42501', null,
                 'an item cannot be given away');
select throws_ok($$ insert into public.planner_items (type, title) values ('exam', '') $$, '23514', null, 'a title is required');
select throws_ok($$ insert into public.planner_items (type, title) values ('exam', repeat('x', 201)) $$, '23514', null, 'of at most 200');
select throws_ok($$ insert into public.planner_items (type, title, notes) values ('exam', 'x', repeat('x', 2001)) $$,
                 '23514', null, 'notes are limited');
select throws_ok($$ insert into public.planner_items (type, title, due_time) values ('exam', 'x', '10:00') $$,
                 '23514', null, 'a time needs a date');
select throws_ok($$ insert into public.planner_hints (user_id, recording_id, text, quote)
                    values (auth.uid(), '72000000-0000-0000-0000-000000000001', 'x', 'x') $$,
                 '42501', null, 'hints cannot be added by hand');
select throws_ok($$ update public.planner_hints set text = 'x' $$, '42501', null, 'or edited');

-- editing a suggestion confirms it
update public.planner_items set title = 'Report' where title = 'Report';
select is((select status from public.planner_items where title = 'Report'), 'suggested', 'saving without a change keeps a suggestion');
update public.planner_items set done_at = now() where title = 'Report';
select is((select status from public.planner_items where title = 'Report'), 'confirmed', 'marking it done confirms it');
update public.planner_items set title = 'Midterm exam' where title = 'Midterm';
select is((select status from public.planner_items where title = 'Midterm exam'), 'confirmed', 'so does editing it');
update public.planner_items set status = 'dismissed' where title = 'Pop quiz';
select is((select status from public.planner_items where title = 'Pop quiz'), 'dismissed', 'and it can be dismissed');

-- a rescan, once the transcript changed
update public.chunks set transcript = 'the midterm is on friday and more' where recording_id = '72000000-0000-0000-0000-000000000001';
select lives_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, 'a changed transcript can be scanned');
select is(public.finish_planner_scan('72000000-0000-0000-0000-000000000001',
  '[{"type":"quiz","title":"New quiz","quote":"a new quiz"}]'), true, 'and stored');
select results_eq(
  $$ select title, status from public.planner_items order by title collate "C" $$,
  $$ values ('Essay'::text, 'confirmed'::text), ('Midterm exam', 'confirmed'), ('New quiz', 'suggested'),
            ('Pop quiz', 'dismissed'), ('Report', 'confirmed') $$,
  'a rescan keeps confirmed, edited and dismissed items, and replaces untouched suggestions');
select is_empty($$ select 1 from public.planner_hints $$, 'and the hints');

-- a failed or abandoned scan
select lives_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000005') $$, 'an empty recording can be claimed');
select is(public.finish_planner_scan('72000000-0000-0000-0000-000000000005'), true, 'a failed scan releases its claim');
select is_empty($$ select 1 from public.planner_scans where recording_id = '72000000-0000-0000-0000-000000000005' $$,
                'leaving the recording not checked');
select lives_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000005') $$, 'so it can be tried at once');
reset role;
update public.planner_scans set started_at = now() - interval '6 minutes' where recording_id = '72000000-0000-0000-0000-000000000005';
set local role authenticated;
select lives_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000005') $$, 'an expired claim can be replaced');

-- proposals from a later lecture
select public.claim_planner_scan('72000000-0000-0000-0000-000000000002');
select is(public.finish_planner_scan('72000000-0000-0000-0000-000000000002', '[]', '[]', jsonb_build_array(
  jsonb_build_object('item_id', pg_temp.item('Midterm exam'), 'due_date', '2027-03-12', 'date_words', 'next friday', 'quote', 'the midterm moved'),
  jsonb_build_object('item_id', pg_temp.item('Report'), 'due_date', '2027-03-08', 'quote', 'same day'),
  jsonb_build_object('item_id', pg_temp.item('Essay'), 'due_date', '2027-03-17', 'due_time', '12:00', 'quote', 'essay later'),
  jsonb_build_object('item_id', pg_temp.item('Pop quiz'), 'due_date', '2027-03-12', 'quote', 'quiz'),
  jsonb_build_object('item_id', pg_temp.item('New quiz'), 'due_date', null, 'quote', 'no date'),
  jsonb_build_object('item_id', '73000000-0000-0000-0000-00000000000f', 'due_date', '2027-01-01', 'quote', 'not mine'))),
  true, 'a scan can propose changes');
select set_eq(
  $$ select title from public.planner_items where proposed is not null $$,
  $$ values ('Midterm exam'::text), ('Essay') $$,
  'only for a different date, of an item that is not dismissed');
select results_eq(
  $$ select due_date, proposed from public.planner_items where title = 'Midterm exam' $$,
  $$ values (date '2027-03-05',
             '{"due_date":"2027-03-12","due_time":null,"date_words":"next friday","quote":"the midterm moved",
               "recording_id":"72000000-0000-0000-0000-000000000002"}'::jsonb) $$,
  'which leaves the item''s own date alone');
select lives_ok($$ select public.resolve_planner_proposal(pg_temp.item('Midterm exam'), true) $$, 'the user can accept a proposal');
select results_eq(
  $$ select due_date, due_time, date_words, quote, recording_id, status, proposed
     from public.planner_items where title = 'Midterm exam' $$,
  $$ values (date '2027-03-12', time '10:00', 'next friday'::text, 'the midterm is on friday'::text,
             '72000000-0000-0000-0000-000000000001'::uuid, 'confirmed'::text, null::jsonb) $$,
  'taking the new date, keeping a time that was not changed and the first lecture''s link');
select throws_ok($$ select public.resolve_planner_proposal(pg_temp.item('Midterm exam'), true) $$, 'P0002', null, 'once');
select throws_ok($$ select public.resolve_planner_proposal(pg_temp.item('Essay'), null) $$, '22023', null, 'with an answer');
select lives_ok($$ select public.resolve_planner_proposal(pg_temp.item('Essay'), false) $$, 'or keep their own');
select results_eq($$ select due_date, due_time, proposed from public.planner_items where title = 'Essay' $$,
                  $$ values (date '2027-03-10', null::time, null::jsonb) $$, 'which changes no date');

-- a suggestion another lecture wants to move
update public.chunks set transcript = 'the quiz and the essay moved' where recording_id = '72000000-0000-0000-0000-000000000002';
select public.claim_planner_scan('72000000-0000-0000-0000-000000000002');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000002', '[]', '[]', jsonb_build_array(
  jsonb_build_object('item_id', pg_temp.item('New quiz'), 'due_date', '2027-03-20', 'quote', 'quiz moved'),
  jsonb_build_object('item_id', pg_temp.item('Essay'), 'due_date', '2027-03-21', 'quote', 'essay moved')));
select is((select status from public.planner_items where title = 'New quiz'), 'suggested', 'a proposal does not confirm a suggestion');
update public.chunks set transcript = 'the first lecture again' where recording_id = '72000000-0000-0000-0000-000000000001';
select public.claim_planner_scan('72000000-0000-0000-0000-000000000001');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000001', '[]');
select ok((select proposed is not null from public.planner_items where title = 'New quiz'),
          'and it survives its own lecture''s rescan');
update public.chunks set transcript = 'nothing about the essay now' where recording_id = '72000000-0000-0000-0000-000000000002';
select public.claim_planner_scan('72000000-0000-0000-0000-000000000002');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000002', '[]');
select is_empty($$ select 1 from public.planner_items where proposed is not null $$,
                'a lecture''s rescan withdraws its earlier proposals');

-- the daily limit, and the app's
reset role;
update public.usage set count = (select planner_scans_per_day from public.plans where id = 'free')
where user_id = '77777777-0000-0000-0000-000000000009' and metric = 'planner_scans';
update public.chunks set transcript = 'changed once more' where recording_id = '72000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(pg_temp.refusal($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$), 'day',
          'the daily scan limit holds');
select ok((select finished_at is not null from public.planner_scans where recording_id = '72000000-0000-0000-0000-000000000001'),
          'and leaves no claim');
reset role;
update public.usage set count = 0 where user_id = '77777777-0000-0000-0000-000000000009';
update private.app_limits set ai_requests_per_day = 0;
set local role authenticated;
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, 'QU002', null,
                 'a scan counts against the app''s limit');
reset role;
update private.app_limits set ai_requests_per_day = null;

-- another user. I has a suggestion with a proposal and a hint to go after.
set local role authenticated;
select public.claim_planner_scan('72000000-0000-0000-0000-000000000001');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000001',
  '[{"type":"exam","title":"Final","quote":"the final","due_date":"2027-06-01"}]',
  '[{"text":"Chapters 1 to 5","quote":"one to five"}]');
update public.chunks set transcript = 'the final moved' where recording_id = '72000000-0000-0000-0000-000000000002';
select public.claim_planner_scan('72000000-0000-0000-0000-000000000002');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000002',
  '[{"type":"prep","title":"Genes prep","quote":"bring it"}]',
  '[{"text":"Genes too","quote":"genes"}]',
  jsonb_build_array(jsonb_build_object('item_id', pg_temp.item('Final'), 'due_date', '2027-06-02', 'quote', 'the final moved'),
                    jsonb_build_object('item_id', pg_temp.item('Essay'), 'due_date', '2027-03-30', 'quote', 'essay again')));
create temp table mine as select id from public.planner_items where title = 'Final';
grant select on mine to authenticated;

select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000010","role":"authenticated"}', true);
select is_empty($$ select 1 from public.planner_items where user_id <> auth.uid() $$, 'J cannot read I items');
select is_empty($$ select 1 from public.planner_hints $$, 'J cannot read I hints');
select is_empty($$ select 1 from public.planner_scans $$, 'J cannot read I scans');
update public.planner_items set title = 'pwned' where id = (select id from mine);
delete from public.planner_items where id = (select id from mine);
delete from public.planner_hints;
select throws_ok($$ select public.claim_planner_scan('72000000-0000-0000-0000-000000000001') $$, 'P0002', null, 'J cannot scan I recording');
select throws_ok($$ select public.finish_planner_scan('72000000-0000-0000-0000-000000000001', '[]') $$, 'P0002', null, 'or finish its scan');
select throws_ok($$ select public.resolve_planner_proposal((select id from mine), true) $$, 'P0002', null, 'or answer I proposal');
select public.claim_planner_scan('72000000-0000-0000-0000-000000000006');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000006', '[]', '[]',
  jsonb_build_array(jsonb_build_object('item_id', (select id from mine), 'due_date', '2027-12-01', 'quote', 'x')));
select throws_ok($$ insert into public.planner_items (type, title, folder_id) values ('exam', 'x', '71000000-0000-0000-0000-000000000001') $$,
                 '42501', null, 'J cannot attach an item to I folder');
reset role;
select results_eq($$ select title, due_date, proposed ->> 'due_date' from public.planner_items where id = (select id from mine) $$,
                  $$ values ('Final'::text, date '2027-06-01', '2027-06-02'::text) $$, 'I item is untouched');
select is((select count(*)::int from public.planner_hints), 2, 'and so are the hints');

-- deleting a recording for good
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000009","role":"authenticated"}', true);
select public.trash_recording('72000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.planner_items where recording_id = '72000000-0000-0000-0000-000000000002'), 1,
          'moving to Trash keeps the rows for a restore');
select public.delete_forever('72000000-0000-0000-0000-000000000002');
select is_empty($$ select 1 from public.planner_items where title = 'Genes prep' $$, 'its suggestions go with it');
select results_eq($$ select text from public.planner_hints $$, $$ values ('Chapters 1 to 5'::text) $$, 'and its hints');
select is_empty($$ select 1 from public.planner_scans where recording_id = '72000000-0000-0000-0000-000000000002' $$, 'and its scan');
select is_empty($$ select 1 from public.planner_items where proposed is not null $$, 'and what it proposed elsewhere');

update public.planner_items set status = 'confirmed' where title = 'Final';
select public.trash_recording('72000000-0000-0000-0000-000000000001');
select public.delete_forever('72000000-0000-0000-0000-000000000001');
select results_eq(
  $$ select title, status, folder_id, recording_id, quote from public.planner_items
     where title in ('Final', 'Midterm exam', 'Pop quiz', 'Report') order by title collate "C" $$,
  $$ values ('Final'::text, 'confirmed'::text, '71000000-0000-0000-0000-000000000001'::uuid, null::uuid, null::text),
            ('Midterm exam', 'confirmed', '71000000-0000-0000-0000-000000000001', null, null),
            ('Pop quiz', 'dismissed', '71000000-0000-0000-0000-000000000001', null, null),
            ('Report', 'confirmed', '71000000-0000-0000-0000-000000000001', null, null) $$,
  'confirmed and dismissed items stay in their course, without quote and link');

-- a recording deleted together with its folder, and one deleted directly
select public.finish_planner_scan('72000000-0000-0000-0000-000000000005'); -- releases the claim made above
select public.claim_planner_scan('72000000-0000-0000-0000-000000000005');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000005', '[{"type":"exam","title":"Rome exam","quote":"rome"}]');
update public.planner_items set status = 'confirmed' where title = 'Rome exam';
select public.trash_folder('71000000-0000-0000-0000-000000000002');
select lives_ok($$ select public.delete_forever('71000000-0000-0000-0000-000000000002') $$, 'a whole course can be deleted');
select results_eq($$ select folder_id, recording_id, quote from public.planner_items where title = 'Rome exam' $$,
                  $$ values (null::uuid, null::uuid, null::text) $$, 'and its confirmed item stays, now without a course');

reset role;
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('72000000-0000-0000-0000-000000000007', '77777777-0000-0000-0000-000000000009', 'Direct', '71000000-0000-0000-0000-000000000001', 'ready');
set local role authenticated;
select public.claim_planner_scan('72000000-0000-0000-0000-000000000007');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000007',
  '[{"type":"exam","title":"Kept","quote":"k"},{"type":"exam","title":"Dropped","quote":"d"}]',
  '[{"text":"h","quote":"h"}]');
update public.planner_items set status = 'confirmed' where title = 'Kept';
select lives_ok($$ delete from public.planner_hints where text = 'h' $$, 'the user can delete a hint');
select is_empty($$ select 1 from public.planner_hints where text = 'h' $$, 'which removes it');
delete from public.recordings where id = '72000000-0000-0000-0000-000000000007';
select results_eq($$ select title, folder_id from public.planner_items where title in ('Kept', 'Dropped') $$,
                  $$ values ('Kept'::text, '71000000-0000-0000-0000-000000000001'::uuid) $$,
                  'deleting a recording directly does the same');

-- the user's own deletes
select lives_ok($$ delete from public.planner_items where title = 'Kept' $$, 'the user can delete an item');
select is_empty($$ select 1 from public.planner_items where title = 'Kept' $$, 'for good');
-- deleting the user, with rows in every table
reset role;
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('72000000-0000-0000-0000-000000000008', '77777777-0000-0000-0000-000000000009', 'Last', '71000000-0000-0000-0000-000000000001', 'ready');
set local role authenticated;
select public.claim_planner_scan('72000000-0000-0000-0000-000000000008');
select public.finish_planner_scan('72000000-0000-0000-0000-000000000008',
  '[{"type":"exam","title":"Last kept","quote":"k"},{"type":"exam","title":"Last suggested","quote":"s"}]',
  '[{"text":"h","quote":"h"}]');
update public.planner_items set status = 'confirmed' where title = 'Last kept';
-- an item with both a course of its own and a recording, and a proposal
update public.planner_items set folder_id = '71000000-0000-0000-0000-000000000001' where title = 'Last kept';
reset role;
update public.planner_items
set proposed = '{"due_date":"2027-01-01","recording_id":"72000000-0000-0000-0000-000000000008"}'
where title = 'Last kept';
select set_config('request.jwt.claims', '', true);
delete from auth.users where id = '77777777-0000-0000-0000-000000000009';
select lives_ok($$ set constraints all immediate $$, 'deleting a user leaves no dangling reference');
select is_empty($$ select 1 from public.planner_items where user_id = '77777777-0000-0000-0000-000000000009'
                   union all select 1 from public.planner_hints where user_id = '77777777-0000-0000-0000-000000000009'
                   union all select 1 from public.planner_scans where user_id = '77777777-0000-0000-0000-000000000009' $$,
                'deleting a user removes everything in the Planner');

-- ---------------------------------------------------------------------------
-- settings: the default recording language
-- ---------------------------------------------------------------------------
select is((select default_language from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'en', 'a new profile starts on English');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ update public.profiles set default_language = 'ja' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                'the user can set their default language');
select is((select default_language from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'ja', 'and read it back');
select throws_ok($$ update public.profiles set default_language = 'it' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                 '23514', null, 'an unsupported language is refused');
select throws_ok($$ update public.profiles set default_language = null where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                 '23502', null, 'so is none at all');

select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is_empty($$ select default_language from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                'another user cannot read the setting');
-- RLS filters this to 0 rows; the effect is checked below.
update public.profiles set default_language = 'de' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
reset role;
select is((select default_language from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'ja', 'another user cannot change the setting');

set local role anon;
select set_config('request.jwt.claims', '', true);
select is_empty($$ select default_language from public.profiles $$, 'anon sees no settings');
update public.profiles set default_language = 'de';
reset role;
select is((select default_language from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'ja', 'anon cannot change a setting');


-- ---------------------------------------------------------------------------
-- settings: the display name
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ update public.profiles set full_name = repeat('é', 100) where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                'the user can set a name of 100 characters');
select throws_ok($$ update public.profiles set full_name = repeat('a', 101) where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                 '23514', null, 'a longer name is refused');
select lives_ok($$ update public.profiles set full_name = '' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                'and can clear it');
update public.profiles set full_name = 'Ada' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'Ada', 'and read it back');

select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is_empty($$ select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                'another user cannot read the name');
-- RLS filters this to 0 rows; the effect is checked below.
update public.profiles set full_name = 'Mallory' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
reset role;
select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'Ada', 'another user cannot change the name');

set local role anon;
select set_config('request.jwt.claims', '', true);
update public.profiles set full_name = 'Mallory';
reset role;
select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
          'Ada', 'anon cannot change a name');

select lives_ok($$ insert into auth.users (id, email, raw_user_meta_data)
                   values ('5e5e5e5e-0000-0000-0000-000000000100', 'long-name@x.test', jsonb_build_object('full_name', repeat('é', 150))) $$,
                'a long name from sign-in does not stop the sign-up');
select is((select full_name from public.profiles where id = '5e5e5e5e-0000-0000-0000-000000000100'),
          repeat('é', 100), 'it is cut to 100 characters');
select ok(not has_function_privilege('authenticated', 'public.handle_new_user_profile()', 'execute'),
          'the sign-up function still cannot be called');

-- ---------------------------------------------------------------------------
-- lecture routing: the index (passages) and the ranking
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);

-- A vector of 1024 numbers that is zero but for its first two, as text, as a
-- halfvec and as the JSON array a passage carries.
create function pg_temp.vec(a float8, b float8 default 0) returns extensions.halfvec language sql as $$
  select ('[' || a || ',' || b || repeat(',0', 1022) || ']')::extensions.halfvec
$$;
create function pg_temp.emb(a float8, b float8 default 0) returns jsonb language sql as $$
  select jsonb_build_array(a, b) || (select jsonb_agg(0) from generate_series(1, 1022))
$$;
create function pg_temp.passage(p_seq int, a float8, b float8 default 0) returns jsonb language sql as $$
  select jsonb_build_object('seq', p_seq, 'start', p_seq * 800, 'embedding', pg_temp.emb(a, b))
$$;

-- A's lectures: genetics, economics and a short one (indexed by the tests below),
-- one that is in Trash, one without a filtered transcript; B's has an index
-- already.
insert into public.recordings (id, user_id, title, status) values
  ('76000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Genetics', 'ready'),
  ('76000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Binned', 'ready'),
  ('76000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'No transcript', 'ready'),
  ('76000000-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000002', 'B economics', 'ready'),
  ('76000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000001', 'Economics', 'ready'),
  ('76000000-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000001', 'Short', 'ready');
insert into public.recording_ai (recording_id, timed_transcript) values
  ('76000000-0000-0000-0000-000000000001', 'genes'),
  ('76000000-0000-0000-0000-000000000002', 'binned'),
  ('76000000-0000-0000-0000-000000000003', null),
  ('76000000-0000-0000-0000-000000000004', 'b prices'),
  ('76000000-0000-0000-0000-000000000005', 'prices'),
  ('76000000-0000-0000-0000-000000000006', 'hi');
update public.recording_ai set indexed_at = now()
where recording_id in ('76000000-0000-0000-0000-000000000002', '76000000-0000-0000-0000-000000000004');
insert into public.recording_passages (recording_id, user_id, seq, start, embedding) values
  ('76000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 0, 0, pg_temp.vec(1)),
  ('76000000-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000002', 0, 0, pg_temp.vec(1));
update public.recordings set deleted_at = now(), deleted_with = id where id = '76000000-0000-0000-0000-000000000002';

select ok((select relrowsecurity from pg_class where oid = 'public.recording_passages'::regclass),
          'recording_passages has row level security');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
           where oid = 'public.save_recording_index(uuid, jsonb)'::regprocedure),
          'save_recording_index is SECURITY DEFINER with an empty search_path');
select ok((select not prosecdef and proconfig @> array['search_path=""'] from pg_proc
           where oid = 'public.rank_chat_sources(extensions.halfvec, uuid[])'::regprocedure),
          'rank_chat_sources is SECURITY INVOKER with an empty search_path');

set local role anon;
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001', '[]') $$,
                 '42501', null, 'anon cannot save an index');
select throws_ok($$ select * from public.rank_chat_sources(pg_temp.vec(1), '{}') $$,
                 '42501', null, 'anon cannot rank');
reset role;

-- A saves, replaces and clears an index.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select indexed_at from public.recording_ai where recording_id = '76000000-0000-0000-0000-000000000001'),
          null, 'a recording is not indexed before it is saved');
select lives_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(pg_temp.passage(0, 1), pg_temp.passage(1, 0.6, 0.8))) $$,
                'the owner saves an index');
select ok((select indexed_at is not null from public.recording_ai where recording_id = '76000000-0000-0000-0000-000000000001'),
          'which marks the recording indexed');
select is((select count(*)::int from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001'),
          2, 'and stores its passages');
select is((select user_id from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001' and seq = 1),
          'aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'a passage belongs to the recording''s owner');
select is((select start from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001' and seq = 1),
          800, 'and keeps where it begins');
select lives_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(pg_temp.passage(0, 1))) $$,
                'saving again replaces the index');
select is((select count(*)::int from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001'),
          1, 'the old passages are gone');
select lives_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000006', '[]') $$,
                'a recording with nothing to find can be indexed');
select ok((select indexed_at is not null from public.recording_ai where recording_id = '76000000-0000-0000-0000-000000000006')
          and not exists (select 1 from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000006'),
          'it is marked indexed and has no passages');
select lives_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001', '[]') $$,
                'saving no passages replaces the old ones');
select ok((select indexed_at is not null from public.recording_ai where recording_id = '76000000-0000-0000-0000-000000000001')
          and not exists (select 1 from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001'),
          'the recording stays indexed and its passages are gone');
select lives_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(pg_temp.passage(0, 1), pg_temp.passage(1, 0.6, 0.8))) $$,
                'the index is saved again for the next tests');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001', '{}') $$,
                 '22023', null, 'passages that are not an array are refused');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001', null) $$,
                 '22023', null, 'null passages are refused');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   (select jsonb_agg(pg_temp.passage(g, 1)) from generate_series(0, 3000) g)) $$,
                 '22023', null, 'more than 3000 passages are refused');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(jsonb_build_object('seq', 0, 'start', 0))) $$,
                 '22023', null, 'a passage without a vector is refused');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(jsonb_build_object('seq', 0, 'start', 0, 'embedding', jsonb_build_array(1, 0)))) $$,
                 '22023', null, 'a passage vector of the wrong size is refused');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(jsonb_set(pg_temp.passage(0, 1), '{seq}', '-1'))) $$,
                 '22023', null, 'a negative position is refused');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001',
                   jsonb_build_array(pg_temp.passage(0, 1), pg_temp.passage(0, 0, 1))) $$,
                 '23505', null, 'two passages with the same seq are refused');
select is((select count(*)::int from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001'),
          2, 'a refused save leaves the stored index as it was');
select ok((select indexed_at is not null from public.recording_ai where recording_id = '76000000-0000-0000-0000-000000000001'),
          'and the recording marked indexed');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000002', '[]') $$,
                 'P0002', null, 'a recording in Trash can''t be indexed');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000003', '[]') $$,
                 'P0002', null, 'nor one without a filtered transcript');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000004', '[]') $$,
                 'P0002', null, 'nor another user''s recording');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-00000000000f', '[]') $$,
                 'P0002', null, 'nor one that doesn''t exist');
select is(to_regprocedure('public.save_recording_index(uuid, text, extensions.halfvec, jsonb)'), null,
          'the save function that took a card is gone');
select is(pg_get_function_result('public.rank_chat_sources(extensions.halfvec, uuid[])'::regprocedure),
          'TABLE(id uuid, passage double precision)', 'and the ranking no longer returns a card distance');
select throws_ok($$ insert into public.recording_passages (recording_id, user_id, seq, start, embedding)
                   values ('76000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 9, 0, pg_temp.vec(1)) $$,
                 '42501', null, 'users cannot write passages directly');
select throws_ok($$ delete from public.recording_passages $$,
                 '42501', null, 'nor delete them');
select throws_ok($$ update public.recording_ai set indexed_at = null $$,
                 '42501', null, 'nor change when a recording was indexed');

-- Ranking. Genetics: passages (1,0) and (0.6,0.8). Economics: one passage (0,1).
-- Short: indexed, no passages. Genetics, economics and short are A's; the Trash
-- one and B's must not appear.
select lives_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000005',
                   jsonb_build_array(pg_temp.passage(0, 0, 1))) $$,
                'a second lecture is indexed');
create temporary table ranked on commit drop as
  select * from public.rank_chat_sources(pg_temp.vec(0.6, 0.8), array[
    '76000000-0000-0000-0000-000000000001', '76000000-0000-0000-0000-000000000002', '76000000-0000-0000-0000-000000000003',
    '76000000-0000-0000-0000-000000000004', '76000000-0000-0000-0000-000000000005', '76000000-0000-0000-0000-000000000006']::uuid[]);
select set_eq($$ select id from ranked $$,
              $$ values ('76000000-0000-0000-0000-000000000001'::uuid), ('76000000-0000-0000-0000-000000000005'::uuid) $$,
              'ranking returns the caller''s recordings with passages, not those in Trash, another user''s, without passages or without an index');
select is((select round(passage::numeric, 2) from ranked where id = '76000000-0000-0000-0000-000000000001'),
          0.00, 'a recording''s distance is that of its nearest passage');
select is((select round(passage::numeric, 2) from ranked where id = '76000000-0000-0000-0000-000000000005'),
          0.20, 'and each has its own');
select is((select count(*)::int from public.rank_chat_sources(pg_temp.vec(1), array['76000000-0000-0000-0000-000000000001']::uuid[])),
          1, 'ranking only the ids given');
select is((select count(*)::int from public.rank_chat_sources(pg_temp.vec(1), array['76000000-0000-0000-0000-000000000001', '76000000-0000-0000-0000-000000000001']::uuid[])),
          1, 'a recording is returned once, however often it is named');
select is_empty($$ select * from public.rank_chat_sources(pg_temp.vec(1), '{}') $$,
                'ranking no ids returns nothing');
select throws_ok($$ select * from public.rank_chat_sources('[1,2]'::extensions.halfvec, '{}') $$,
                 '22023', null, 'a question vector of the wrong size is refused');
select throws_ok($$ select * from public.rank_chat_sources(null, '{}') $$,
                 '22023', null, 'so is none');
select throws_ok($$ select * from public.rank_chat_sources(pg_temp.vec(1), array_fill('76000000-0000-0000-0000-000000000001'::uuid, array[5001])) $$,
                 '22023', null, 'more than 5000 ids are refused');
select throws_ok($$ select * from public.rank_chat_sources(pg_temp.vec(1), null) $$,
                 '22023', null, 'so are no ids at all');

-- B sees none of A's index.
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is_empty($$ select 1 from public.recording_passages where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                'B cannot read A''s passages');
select is_empty($$ select * from public.rank_chat_sources(pg_temp.vec(1), array['76000000-0000-0000-0000-000000000001']::uuid[]) $$,
                'B cannot rank A''s recordings');
select throws_ok($$ select public.save_recording_index('76000000-0000-0000-0000-000000000001', '[]') $$,
                 'P0002', null, 'B cannot replace A''s index');
select is((select count(*)::int from public.recording_passages), 1, 'B reads only their own passages');

-- Saving the recording again clears its index; others keep theirs.
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.finalize_recording('76000000-0000-0000-0000-000000000001', 5,
                   '[{"chunk_index":0,"transcript":"new words","start_time":0,"end_time":5}]') $$,
                'the owner saves the recording again');
select ok((select indexed_at is null from public.recording_ai
           where recording_id = '76000000-0000-0000-0000-000000000001')
          and not exists (select 1 from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000001'),
          'which clears its index');
select is((select count(*)::int from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000005'),
          1, 'and no other recording''s');
select ok((select indexed_at is not null from public.recording_ai where recording_id = '76000000-0000-0000-0000-000000000005'),
          'nor when it was indexed');

-- Deleting the recording removes the index.
reset role;
delete from public.recordings where id = '76000000-0000-0000-0000-000000000005';
select is_empty($$ select 1 from public.recording_passages where recording_id = '76000000-0000-0000-0000-000000000005' $$,
                'deleting a recording deletes its passages');
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- settings: deleting the account
-- K has a row in every table that belongs to a user, some in Trash; L has some
-- too and must keep them.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
-- As in a real request: an earlier Planner test left every check immediate.
set constraints all deferred;
insert into auth.users (id, email) values
  ('4b4b4b4b-0000-0000-0000-000000000101', 'k@x.test'),
  ('4c4c4c4c-0000-0000-0000-000000000102', 'l@x.test');
insert into public.folders (id, user_id, parent_id, name) values
  ('4b100000-0000-0000-0000-000000000001', '4b4b4b4b-0000-0000-0000-000000000101', null, 'Course'),
  ('4b100000-0000-0000-0000-000000000002', '4b4b4b4b-0000-0000-0000-000000000101', '4b100000-0000-0000-0000-000000000001', 'Week'),
  ('4b100000-0000-0000-0000-000000000003', '4b4b4b4b-0000-0000-0000-000000000101', null, 'Binned'),
  ('4c100000-0000-0000-0000-000000000001', '4c4c4c4c-0000-0000-0000-000000000102', null, 'L folder');
insert into public.recordings (id, user_id, title, folder_id, status) values
  ('4b200000-0000-0000-0000-000000000001', '4b4b4b4b-0000-0000-0000-000000000101', 'Filed', '4b100000-0000-0000-0000-000000000002', 'ready'),
  ('4b200000-0000-0000-0000-000000000002', '4b4b4b4b-0000-0000-0000-000000000101', 'In Trash', '4b100000-0000-0000-0000-000000000003', 'ready'),
  ('4b200000-0000-0000-0000-000000000003', '4b4b4b4b-0000-0000-0000-000000000101', 'Live', null, 'recording'),
  ('4c200000-0000-0000-0000-000000000001', '4c4c4c4c-0000-0000-0000-000000000102', 'L lecture', '4c100000-0000-0000-0000-000000000001', 'ready');
update public.folders set deleted_at = now(), deleted_with = id where id = '4b100000-0000-0000-0000-000000000003';
update public.recordings set deleted_at = now(), deleted_with = '4b100000-0000-0000-0000-000000000003'
where id = '4b200000-0000-0000-0000-000000000002';
insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time) values
  ('4b200000-0000-0000-0000-000000000001', 0, 'k filed', 0, 5),
  ('4b200000-0000-0000-0000-000000000002', 0, 'k binned', 0, 5),
  ('4c200000-0000-0000-0000-000000000001', 0, 'l words', 0, 5);
insert into public.recording_ai (recording_id, timed_transcript) values
  ('4b200000-0000-0000-0000-000000000001', 'k filed'),
  ('4c200000-0000-0000-0000-000000000001', 'l words');
insert into public.recording_passages (recording_id, user_id, seq, start, embedding) values
  ('4b200000-0000-0000-0000-000000000001', '4b4b4b4b-0000-0000-0000-000000000101', 0, 0, pg_temp.vec(1)),
  ('4c200000-0000-0000-0000-000000000001', '4c4c4c4c-0000-0000-0000-000000000102', 0, 0, pg_temp.vec(1));
insert into public.recording_marks (recording_id, at_seconds) values
  ('4b200000-0000-0000-0000-000000000001', 1),
  ('4b200000-0000-0000-0000-000000000002', 2),
  ('4c200000-0000-0000-0000-000000000001', 3);
insert into public.ai_conversations (recording_id, user_id, messages) values
  ('4b200000-0000-0000-0000-000000000001', '4b4b4b4b-0000-0000-0000-000000000101', '[]'),
  ('4c200000-0000-0000-0000-000000000001', '4c4c4c4c-0000-0000-0000-000000000102', '[]');
insert into public.chats (id, user_id, title) values
  ('4b300000-0000-0000-0000-000000000001', '4b4b4b4b-0000-0000-0000-000000000101', 'K chat'),
  ('4c300000-0000-0000-0000-000000000001', '4c4c4c4c-0000-0000-0000-000000000102', 'L chat');
insert into public.chat_messages (chat_id, seq, role, content) values
  ('4b300000-0000-0000-0000-000000000001', 1, 'user', 'k asks'),
  ('4c300000-0000-0000-0000-000000000001', 1, 'user', 'l asks');
insert into public.subscriptions (user_id, plan_id)
select u, p.id
from unnest(array['4b4b4b4b-0000-0000-0000-000000000101', '4c4c4c4c-0000-0000-0000-000000000102']::uuid[]) u,
     (select id from public.plans order by id limit 1) p;
insert into public.usage (user_id, day, metric, count) values
  ('4b4b4b4b-0000-0000-0000-000000000101', current_date, 'summaries', 1),
  ('4c4c4c4c-0000-0000-0000-000000000102', current_date, 'summaries', 1);
insert into public.planner_items (user_id, type, title, folder_id, recording_id, status) values
  ('4b4b4b4b-0000-0000-0000-000000000101', 'exam', 'K confirmed', '4b100000-0000-0000-0000-000000000001', '4b200000-0000-0000-0000-000000000001', 'confirmed'),
  ('4b4b4b4b-0000-0000-0000-000000000101', 'quiz', 'K suggested', null, '4b200000-0000-0000-0000-000000000001', 'suggested'),
  ('4c4c4c4c-0000-0000-0000-000000000102', 'exam', 'L exam', '4c100000-0000-0000-0000-000000000001', '4c200000-0000-0000-0000-000000000001', 'confirmed');
insert into public.planner_hints (user_id, recording_id, text, quote) values
  ('4b4b4b4b-0000-0000-0000-000000000101', '4b200000-0000-0000-0000-000000000001', 'k hint', 'q'),
  ('4c4c4c4c-0000-0000-0000-000000000102', '4c200000-0000-0000-0000-000000000001', 'l hint', 'q');
insert into public.planner_scans (user_id, recording_id, text_hash) values
  ('4b4b4b4b-0000-0000-0000-000000000101', '4b200000-0000-0000-0000-000000000001', 'k'),
  ('4c4c4c4c-0000-0000-0000-000000000102', '4c200000-0000-0000-0000-000000000001', 'l');

-- Rows per table that belong to a user, directly or through a recording or chat.
-- The ids of K's rows start with 4b and L's with 4c.
create function pg_temp.owned(p_user uuid, p_prefix text) returns jsonb language sql as $$
  select jsonb_build_object(
    'users', (select count(*) from auth.users where id = p_user),
    'profiles', (select count(*) from public.profiles where id = p_user),
    'folders', (select count(*) from public.folders where user_id = p_user),
    'recordings', (select count(*) from public.recordings where user_id = p_user),
    'chunks', (select count(*) from public.chunks where recording_id::text like p_prefix || '%'),
    'recording_marks', (select count(*) from public.recording_marks where recording_id::text like p_prefix || '%'),
    'recording_ai', (select count(*) from public.recording_ai where recording_id::text like p_prefix || '%'),
    'recording_passages', (select count(*) from public.recording_passages where user_id = p_user),
    'ai_conversations', (select count(*) from public.ai_conversations where user_id = p_user),
    'chats', (select count(*) from public.chats where user_id = p_user),
    'chat_messages', (select count(*) from public.chat_messages where chat_id::text like p_prefix || '%'),
    'subscriptions', (select count(*) from public.subscriptions where user_id = p_user),
    'usage', (select count(*) from public.usage where user_id = p_user),
    'planner_items', (select count(*) from public.planner_items where user_id = p_user),
    'planner_hints', (select count(*) from public.planner_hints where user_id = p_user),
    'planner_scans', (select count(*) from public.planner_scans where user_id = p_user))
$$;
create temporary table kept as
  select pg_temp.owned('4c4c4c4c-0000-0000-0000-000000000102', '4c') as rows;
select ok((select bool_and(value::int > 0) from jsonb_each_text(pg_temp.owned('4b4b4b4b-0000-0000-0000-000000000101', '4b'))),
          'the account to delete has a row in every table');

select ok((select prosecdef and proconfig @> array['search_path=""'] and pronargs = 0
           from pg_proc where oid = 'public.delete_my_account()'::regprocedure),
          'delete_my_account takes no argument, is SECURITY DEFINER and has an empty search_path');
set local role anon;
select throws_ok($$ select public.delete_my_account() $$, '42501', null, 'anon cannot delete an account');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.delete_my_account() $$, '42501', null, 'nor can a caller without a user');
select throws_ok($$ delete from auth.users where id = '4c4c4c4c-0000-0000-0000-000000000102' $$,
                 '42501', null, 'users cannot delete from auth.users themselves');

select set_config('request.jwt.claims', '{"sub":"4b4b4b4b-0000-0000-0000-000000000101","role":"authenticated"}', true);
create temporary table gone as select public.delete_my_account() as ids;
reset role;
select set_eq($$ select unnest(ids) from gone $$,
              $$ values ('4b200000-0000-0000-0000-000000000001'::uuid), ('4b200000-0000-0000-0000-000000000002'::uuid),
                        ('4b200000-0000-0000-0000-000000000003'::uuid) $$,
              'it returns the recordings that went, also those in Trash');
select lives_ok($$ set constraints all immediate $$, 'it leaves no dangling reference');
select ok((select bool_and(value::int = 0) from jsonb_each_text(pg_temp.owned('4b4b4b4b-0000-0000-0000-000000000101', '4b'))),
          'nothing of the account is left');
select is(pg_temp.owned('4c4c4c4c-0000-0000-0000-000000000102', '4c'), (select rows from kept),
          'another user keeps everything');

set local role authenticated;
select is(public.delete_my_account(), '{}'::uuid[], 'a token that outlived the account finds nothing to delete');
select throws_ok($$ insert into public.recordings (user_id, title) values ('4b4b4b4b-0000-0000-0000-000000000101', 'late') $$, '23503', null,
                 'and can write nothing');
reset role;

-- ---------------------------------------------------------------------------
-- marked moments
-- M and N are two more users. M has a saved recording and one in Trash.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, email) values
  ('4d4d4d4d-0000-0000-0000-000000000103', 'm@x.test'),
  ('4e4e4e4e-0000-0000-0000-000000000104', 'n@x.test');
insert into public.recordings (id, user_id, title, status) values
  ('4d200000-0000-0000-0000-000000000001', '4d4d4d4d-0000-0000-0000-000000000103', 'M lecture', 'ready'),
  ('4d200000-0000-0000-0000-000000000002', '4d4d4d4d-0000-0000-0000-000000000103', 'M binned', 'ready');
update public.recordings set deleted_at = now(), deleted_with = id where id = '4d200000-0000-0000-0000-000000000002';

select ok((select relrowsecurity from pg_class where oid = 'public.recording_marks'::regclass),
          'recording_marks has row level security');
select col_is_pk('public', 'recording_marks', array['recording_id', 'at_seconds'], 'a recording has one mark per second');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"4d4d4d4d-0000-0000-0000-000000000103","role":"authenticated"}', true);
select lives_ok($$ insert into public.recording_marks (recording_id, at_seconds) values
                   ('4d200000-0000-0000-0000-000000000001', 0), ('4d200000-0000-0000-0000-000000000001', 86400) $$,
                'the owner can mark a recording, from its start to 24 hours');
select lives_ok($$ insert into public.recording_marks (recording_id, at_seconds) values
                   ('4d200000-0000-0000-0000-000000000001', 0), ('4d200000-0000-0000-0000-000000000001', 0)
                   on conflict (recording_id, at_seconds) do nothing $$,
                'sending a mark again changes nothing');
select is((select count(*)::int from public.recording_marks), 2, 'and adds none');
select throws_ok($$ insert into public.recording_marks (recording_id, at_seconds) values ('4d200000-0000-0000-0000-000000000001', -1) $$,
                 '23514', null, 'a time before the start is rejected');
select throws_ok($$ insert into public.recording_marks (recording_id, at_seconds) values ('4d200000-0000-0000-0000-000000000001', 86401) $$,
                 '23514', null, 'so is one past 24 hours');
select lives_ok($$ insert into public.recording_marks (recording_id, at_seconds) values ('4d200000-0000-0000-0000-000000000002', 5) $$,
                'a recording in Trash takes late marks');
select throws_ok($$ update public.recording_marks set at_seconds = 1 $$, '42501', null, 'marks cannot be changed');
select throws_ok($$ insert into public.recording_marks (recording_id, at_seconds, created_at)
                    values ('4d200000-0000-0000-0000-000000000001', 9, '2000-01-01') $$,
                 '42501', null, 'nor given a creation time');

-- another user
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000104","role":"authenticated"}', true);
select is_empty($$ select 1 from public.recording_marks $$, 'N sees none of M''s marks');
select throws_ok($$ insert into public.recording_marks (recording_id, at_seconds) values ('4d200000-0000-0000-0000-000000000001', 7) $$,
                 '42501', null, 'N cannot mark M''s recording');
select lives_ok($$ delete from public.recording_marks $$, 'N''s delete of marks is filtered');

set local role anon;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select 1 from public.recording_marks $$, '42501', null, 'anon cannot read marks');
select throws_ok($$ insert into public.recording_marks (recording_id, at_seconds) values ('4d200000-0000-0000-0000-000000000001', 7) $$,
                 '42501', null, 'anon cannot add them');
select throws_ok($$ delete from public.recording_marks $$, '42501', null, 'anon cannot remove them');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"4d4d4d4d-0000-0000-0000-000000000103","role":"authenticated"}', true);
select is((select count(*)::int from public.recording_marks), 3, 'N''s delete removed nothing');
select lives_ok($$ delete from public.recording_marks where recording_id = '4d200000-0000-0000-0000-000000000001' and at_seconds = 0 $$,
                'the owner can remove a mark');
select is((select count(*)::int from public.recording_marks where recording_id = '4d200000-0000-0000-0000-000000000001'), 1,
          'only that one goes');
select public.delete_forever('4d200000-0000-0000-0000-000000000002');
reset role;
select is_empty($$ select 1 from public.recording_marks where recording_id = '4d200000-0000-0000-0000-000000000002' $$,
                'deleting a recording for good removes its marks');

-- ---------------------------------------------------------------------------
-- The timed transcript
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('5a5a5a5a-0000-0000-0000-000000000105', 'p@x.test'),
  ('5b5b5b5b-0000-0000-0000-000000000106', 'q@x.test');
insert into public.recordings (id, user_id, title, status)
select ('5a200000-0000-0000-0000-00000000000' || n)::uuid, '5a5a5a5a-0000-0000-0000-000000000105', 'P lecture ' || n, 'recording'
from generate_series(1, 6) n;

select ok(not has_function_privilege('authenticated', 'private.timed_transcript(uuid)', 'execute')
          and not has_function_privilege('anon', 'private.timed_transcript(uuid)', 'execute'),
          'no API role can call timed_transcript, which checks no ownership');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000105","role":"authenticated"}', true);

-- The cases of transcriptParagraphs() in tests/unit/recording.test.ts.
select public.finalize_recording('5a200000-0000-0000-0000-000000000001', 3730,
  '[{"chunk_index":0,"transcript":" a ","start_time":2,"end_time":9},
    {"chunk_index":1,"transcript":"b","start_time":10,"end_time":31},
    {"chunk_index":2,"transcript":"c","start_time":32,"end_time":40},
    {"chunk_index":3,"transcript":"d","start_time":3725,"end_time":3730}]');
select is((select timed_transcript from public.recording_ai where recording_id = '5a200000-0000-0000-0000-000000000001'),
          '[0:02] a b [0:32] c [62:05] d', 'each paragraph starts with its time, in minutes past the hour too');
-- The cases of withoutTimes() in the same file.
select results_eq(
  $$ select private.without_times(x) from unnest(array[
       '[0:02] a b [0:32] c [62:05] d', '[0:00] well it [0:31] [1:01] end [1:31]', '[:00] a [69:] b',
       '[0:00] see [1] at 12:30 [sic]', '[0:00]', null]) with ordinality as t(x, n) order by n $$,
  $$ values ('a b c d'::text), ('well it end'), ('a b'), ('see [1] at 12:30 [sic]'), (''), (null) $$,
  'without_times gives the plain text');
select public.finalize_recording('5a200000-0000-0000-0000-000000000002', 20,
  '[{"chunk_index":0,"transcript":null,"start_time":0,"end_time":5},
    {"chunk_index":1,"transcript":" ","start_time":5,"end_time":8},
    {"chunk_index":2,"transcript":"\u3000\n","start_time":8,"end_time":12},
    {"chunk_index":3,"transcript":"\u00a0a","start_time":12,"end_time":20}]');
select is((select timed_transcript from public.recording_ai where recording_id = '5a200000-0000-0000-0000-000000000002'),
          '[0:12] a', 'a blank chunk doesn''t time a paragraph');
select public.finalize_recording('5a200000-0000-0000-0000-000000000003', 5,
  '[{"chunk_index":0,"transcript":"","start_time":0,"end_time":5}]');
select is((select timed_transcript from public.recording_ai where recording_id = '5a200000-0000-0000-0000-000000000003'), null,
          'a recording without speech has no timed transcript');

select public.finalize_recording('5a200000-0000-0000-0000-000000000004', 70,
  '[{"chunk_index":1,"transcript":"DARN","start_time":31,"end_time":60},
    {"chunk_index":2,"transcript":"end","start_time":61,"end_time":70},
    {"chunk_index":0,"transcript":"well darn it","start_time":0,"end_time":30}]');
select is((select timed_transcript from public.recording_ai where recording_id = '5a200000-0000-0000-0000-000000000004'),
          '[0:00] well it [0:31] [1:01] end', 'words are filtered, chunks are in order and the times stay');

-- Saving again
select public.save_recording_summary('5a200000-0000-0000-0000-000000000004', 'Sum');
select public.finalize_recording('5a200000-0000-0000-0000-000000000004', 70,
  '[{"chunk_index":1,"transcript":"changed","start_time":31,"end_time":60}]');
select is((select timed_transcript from public.recording_ai where recording_id = '5a200000-0000-0000-0000-000000000004'),
          '[0:00] well it [0:31] changed [1:01] end', 'saving again rebuilds it');
select throws_ok($$ update public.recording_ai set timed_transcript = 'unfiltered' $$,
                 '42501', null, 'users cannot write it');

-- The length limit: 5 chunks of 199,998 with the 4 spaces between them are 999,994
-- characters, which 5 times take past 1,000,000.
select public.finalize_recording('5a200000-0000-0000-0000-000000000005', 300,
  (select jsonb_agg(jsonb_build_object('chunk_index', n, 'transcript', repeat('x', 199998), 'start_time', n * 30, 'end_time', n * 30 + 30))
   from generate_series(0, 4) n));
select results_eq(
  $$ select timed_transcript from public.recording_ai where recording_id = '5a200000-0000-0000-0000-000000000005' $$,
  $$ values (null::text) $$,
  'a transcript that is too long to filter with its times is not stored');

-- Sizes
select is((public.get_chat_sources('{}', array['5a200000-0000-0000-0000-000000000001']::uuid[]) -> 'recordings' -> 0)::jsonb
            - array['id', 'title', 'path', 'created_at', 'duration', 'language', 'status', 'summary_chars'],
          '{"chars":29}'::jsonb, 'the size counts the times');
select is((public.get_chat_sources('{}', array['5a200000-0000-0000-0000-000000000005']::uuid[]) -> 'recordings' -> 0 ->> 'chars')::int,
          999990, 'without a stored transcript, it is that of the chunks');

-- Text
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000001","head":100,"timed":true}]')::jsonb,
          '[{"id":"5a200000-0000-0000-0000-000000000001","head":"[0:02] a b [0:32] c [62:05] d","tail":"","cut":false}]'::jsonb,
          'times come when asked for');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000001","head":10,"tail":9,"timed":true}]')::jsonb,
          '[{"id":"5a200000-0000-0000-0000-000000000001","head":"[0:02] a b","tail":"[62:05] d","cut":true}]'::jsonb,
          'and are cut as the plain text is');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000001","head":100}]') -> 0 ->> 'head', 'a b c d',
          'a request that doesn''t ask gets none');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000001","head":100,"timed":false}]') -> 0 ->> 'head', 'a b c d',
          'nor does one that refuses them');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000005","head":3,"tail":2,"timed":true}]') -> 0 ->> 'head', 'xxx',
          'a recording too long to have times gives plain text');
select lives_ok($$ insert into public.chunks (recording_id, chunk_index, transcript, start_time, end_time)
                   values ('5a200000-0000-0000-0000-000000000006', 0, 'live darn words', 0, 5) $$, 'a recording is still running');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000006","head":100,"timed":true}]') -> 0 ->> 'head', 'live words',
          'so does an unsaved one, filtered');
select public.save_recording_summary('5a200000-0000-0000-0000-000000000001', 'Sum');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000001","summary":true,"timed":true}]') -> 0 ->> 'head', 'Sum',
          'a summary has no times');

-- another user
select set_config('request.jwt.claims', '{"sub":"5b5b5b5b-0000-0000-0000-000000000106","role":"authenticated"}', true);
select is_empty($$ select timed_transcript from public.recording_ai $$, 'Q cannot read P''s timed transcripts');
select is(public.get_chat_texts('[{"id":"5a200000-0000-0000-0000-000000000001","head":100,"timed":true}]')::jsonb, '[]'::jsonb,
          'nor ask for their text');
select throws_ok($$ select public.finalize_recording('5a200000-0000-0000-0000-000000000001', 1, '[]') $$, 'P0002', null,
                 'nor have them rebuilt');
reset role;

select * from finish();
rollback;
