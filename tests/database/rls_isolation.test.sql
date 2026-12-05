-- Cross-user isolation and Step 1 hardening tests.
-- Run with: supabase test db   (needs `supabase start`, which needs Docker)
--
-- Mirrors the plain-SQL suite that was run against the migrations during
-- Step 1. Each test runs inside a transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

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
select throws_ok($$ select public.get_dashboard_data('aaaaaaaa-0000-0000-0000-000000000001') $$, '42501', null, 'anon cannot call get_dashboard_data(uuid)');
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

select ok(public.get_dashboard_data('aaaaaaaa-0000-0000-0000-000000000001')::text not like '%A secret lecture%',
          'C1: passing another user''s id does not leak their recordings');
select ok(public.get_dashboard_data('aaaaaaaa-0000-0000-0000-000000000001')::text not like '%A folder%',
          'C1: passing another user''s id does not leak their folders');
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
select is(public.get_dashboard_data()::jsonb, public.get_dashboard_data(null)::jsonb,
          'legacy and new get_dashboard_data return the same data');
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

-- ---------------------------------------------------------------------------
-- recording_ai: filtered transcript + cached summary
-- ---------------------------------------------------------------------------
select is((select clean_transcript from public.recording_ai where recording_id = '10000000-0000-0000-0000-00000000000a'),
          'A private transcript more',
          'finalize stores the filtered transcript (chunks joined, whitespace collapsed)');
select throws_ok($$ insert into public.recording_ai (recording_id, clean_transcript)
                    values ('10000000-0000-0000-0000-00000000000a', 'unfiltered') $$,
                 '42501', null, 'users cannot write recording_ai directly (no filter bypass)');
select throws_ok($$ update public.recording_ai set clean_transcript = 'unfiltered' $$,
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

select * from finish();
rollback;
