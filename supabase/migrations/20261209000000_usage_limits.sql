-- =============================================================================
-- Usage limits (see docs/plans/usage-limits-and-planner-implementation.md,
-- Phase 1)
-- =============================================================================
-- Each user is on a plan, and the database counts what they use of it. A user
-- without a subscription row is on "free". Counts are of uses, not of rows, so
-- deleting something gives nothing back.
--
-- Users read the plans, their own subscription and their own counts, and write
-- none of them. To move someone to another plan, or to change a limit, edit the
-- row.
--
-- public.ai_usage is replaced by public.usage: its counts are copied and it is
-- dropped, so back up the data first. Until the app that goes with this is
-- deployed, the deployed one reports a reached limit as a general failure. Runs
-- in a single transaction.
--
-- Errors the app maps to messages:
--   QU001  the user's limit is used up; DETAIL says which one: "day" or "month"
--   QU002  the whole app's AI requests for today are used up
--   22023  an unknown metric
-- CH001, the former daily limit of claim_chat_answer, is no longer raised.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- One column per limit; empty means unlimited.
create table public.plans (
  id text primary key,
  name text not null,
  chat_answers_per_day integer,
  recording_answers_per_day integer,
  summaries_per_day integer,
  recordings_per_day integer,
  recordings_per_month integer,
  planner_scans_per_day integer,
  constraint plans_limits check (
    least(chat_answers_per_day, recording_answers_per_day, summaries_per_day,
          recordings_per_day, recordings_per_month, planner_scans_per_day) >= 0
  )
);

insert into public.plans (id, name, chat_answers_per_day, recording_answers_per_day, summaries_per_day,
                          recordings_per_day, recordings_per_month, planner_scans_per_day)
values ('free', 'Free', 50, 50, 20, 10, 150, 30);

-- Not a column of profiles, which users can update.
create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  updated_at timestamptz not null default now()
);

create trigger update_subscriptions_updated_at
before update on public.subscriptions
for each row execute function public.update_updated_at_column();

create table public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, -- UTC
  metric text not null,
  count integer not null,
  primary key (user_id, day, metric),
  constraint usage_metric check (
    metric in ('chat_answers', 'recording_answers', 'summaries', 'recordings', 'planner_scans')
  ),
  constraint usage_count check (count >= 0)
);

-- The model's free allocation is shared, so there is also one limit on the AI
-- requests of all users together. It holds one row.
create table private.app_limits (
  id boolean primary key default true,
  ai_requests_per_day integer, -- empty means unlimited
  constraint app_limits_single_row check (id),
  constraint app_limits_requests check (ai_requests_per_day >= 0)
);

insert into private.app_limits (ai_requests_per_day) values (500);

create table private.app_usage (
  day date primary key, -- UTC
  count integer not null,
  constraint app_usage_count check (count >= 0)
);


-- ---------------------------------------------------------------------------
-- 2. Access
--    Supabase grants everything on new tables to the API roles, so start from
--    nothing.
-- ---------------------------------------------------------------------------
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage enable row level security;
alter table private.app_limits enable row level security;
alter table private.app_usage enable row level security;

revoke all on public.plans, public.subscriptions, public.usage from public, anon, authenticated;
revoke all on private.app_limits, private.app_usage from public, anon, authenticated;

grant select on public.plans, public.subscriptions, public.usage to authenticated;

create policy "Signed-in users can view the plans"
on public.plans for select to authenticated
using (true);

create policy "Users can view their own subscription"
on public.subscriptions for select to authenticated
using (user_id = (select auth.uid()));

create policy "Users can view their own usage"
on public.usage for select to authenticated
using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------
-- 3. Counting
-- ---------------------------------------------------------------------------

-- Adds one use for the caller, or raises and adds nothing. Each count is checked
-- and raised in one statement, which locks its row until the transaction ends, so
-- parallel requests can't pass a limit together.
create or replace function private.consume_quota(p_metric text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day date := (now() at time zone 'utc')::date;
  v_plan public.plans;
  v_day_limit integer;
  v_month_limit integer;
  v_app_limit integer;
  v_added boolean;
  v_month_count bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select p.* into strict v_plan
  from public.plans p
  where p.id = coalesce((select s.plan_id from public.subscriptions s where s.user_id = v_uid), 'free');

  case p_metric
    when 'chat_answers' then v_day_limit := v_plan.chat_answers_per_day;
    when 'recording_answers' then v_day_limit := v_plan.recording_answers_per_day;
    when 'summaries' then v_day_limit := v_plan.summaries_per_day;
    when 'planner_scans' then v_day_limit := v_plan.planner_scans_per_day;
    when 'recordings' then
      v_day_limit := v_plan.recordings_per_day;
      v_month_limit := v_plan.recordings_per_month;
    else
      raise exception 'unknown metric' using errcode = '22023';
  end case;

  insert into public.usage as u (user_id, day, metric, count)
  select v_uid, v_day, p_metric, 1
  where v_day_limit is null or v_day_limit > 0
  on conflict (user_id, day, metric) do update set count = u.count + 1
  where v_day_limit is null or u.count < v_day_limit;
  v_added := found;

  -- Checked first: with both used up, the month's is the one that resets later.
  -- Read after the row above is locked, so it sees the requests that went before.
  if v_month_limit is not null then
    select coalesce(sum(u.count), 0) into v_month_count
    from public.usage u
    where u.user_id = v_uid and u.metric = p_metric
      and u.day between date_trunc('month', v_day)::date and v_day;
    if v_month_count + (case when v_added then 0 else 1 end) > v_month_limit then
      raise exception 'monthly limit reached' using errcode = 'QU001', detail = 'month';
    end if;
  end if;

  if not v_added then
    raise exception 'daily limit reached' using errcode = 'QU001', detail = 'day';
  end if;

  -- Everything but starting a recording is a request to the model.
  if p_metric <> 'recordings' then
    select l.ai_requests_per_day into v_app_limit from private.app_limits l;
    insert into private.app_usage as a (day, count)
    select v_day, 1
    where v_app_limit is null or v_app_limit > 0
    on conflict (day) do update set count = a.count + 1
    where v_app_limit is null or a.count < v_app_limit;
    if not found then
      raise exception 'the app has reached its daily limit' using errcode = 'QU002';
    end if;
  end if;
end $$;

revoke execute on function private.consume_quota(text) from public, anon, authenticated;

-- For the app's AI routes, which count before they call the model. The other
-- metrics are counted where their rows are written. A user who calls this
-- directly only uses up their own quota.
create or replace function public.consume_quota(p_metric text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_metric is null or p_metric not in ('recording_answers', 'summaries') then
    raise exception 'unknown metric' using errcode = '22023';
  end if;
  perform private.consume_quota(p_metric);
end $$;

revoke execute on function public.consume_quota(text) from public, anon;
grant execute on function public.consume_quota(text) to authenticated;

-- A trigger, because users can insert recordings without the app. Only starting
-- one is counted: saving, uploading and recovering update the row. Rows written
-- without a signed-in user (maintenance) have nobody to count against.
create or replace function private.count_new_recording()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    perform private.consume_quota('recordings');
  end if;
  return new;
end $$;

revoke execute on function private.count_new_recording() from public, anon, authenticated;

create trigger count_new_recording
before insert on public.recordings
for each row execute function private.count_new_recording();

-- The caller's plan with its limits (null = unlimited) and what is used today
-- and this month (UTC):
--   { "plan": "Free",
--     "metrics": [{ metric, day_limit, month_limit, day_used, month_used }] }
create or replace function public.get_my_limits()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day date := (now() at time zone 'utc')::date;
  v_result json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select json_build_object(
    'plan', p.name,
    'metrics', (
      select json_agg(json_build_object(
          'metric', m.metric,
          'day_limit', m.day_limit,
          'month_limit', m.month_limit,
          'day_used', (select coalesce(sum(u.count), 0) from public.usage u
                       where u.user_id = v_uid and u.metric = m.metric and u.day = v_day),
          'month_used', (select coalesce(sum(u.count), 0) from public.usage u
                         where u.user_id = v_uid and u.metric = m.metric
                           and u.day between date_trunc('month', v_day)::date and v_day)
        ) order by m.position)
      from (values
        (1, 'recordings', p.recordings_per_day, p.recordings_per_month),
        (2, 'chat_answers', p.chat_answers_per_day, null),
        (3, 'recording_answers', p.recording_answers_per_day, null),
        (4, 'summaries', p.summaries_per_day, null),
        (5, 'planner_scans', p.planner_scans_per_day, null)
      ) as m(position, metric, day_limit, month_limit)
    )
  ) into v_result
  from public.plans p
  where p.id = coalesce((select s.plan_id from public.subscriptions s where s.user_id = v_uid), 'free');

  return v_result;
end $$;

revoke execute on function public.get_my_limits() from public, anon;
grant execute on function public.get_my_limits() to authenticated;


-- ---------------------------------------------------------------------------
-- 4. Chat answers move to the new counts
-- ---------------------------------------------------------------------------

-- As before, except that the limit is the plan's.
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

  perform private.consume_quota('chat_answers');

  update public.chats c
  set answer_token = v_token, answer_started_at = now()
  where c.id = p_chat_id;

  return v_token;
end $$;

-- No answer may be counted between the copy and the drop. One block, because
-- `supabase db push` opens no transaction block, which a lock needs.
do $$
begin
  lock table public.ai_usage in exclusive mode;

  insert into public.usage (user_id, day, metric, count)
  select a.user_id, a.day, 'chat_answers', a.answers
  from public.ai_usage a;

  drop table public.ai_usage;
end $$;

drop function private.chat_daily_limit();
