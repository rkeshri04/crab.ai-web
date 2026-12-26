-- The paid plans, and Free's new daily limits. A user is moved to a paid plan by
-- writing their subscriptions row.
update public.plans
set chat_answers_per_day = 25, summaries_per_day = 15, planner_scans_per_day = 15
where id = 'free';

-- "do nothing" keeps the limits of a row that was already added by hand.
insert into public.plans (id, name, chat_answers_per_day, recording_answers_per_day, summaries_per_day,
                          recordings_per_day, recordings_per_month, planner_scans_per_day)
values
  ('plus', 'Plus', 100, 100, 30, 25, 400, 50),
  ('pro', 'Pro', 200, 200, 70, 50, 1000, 100)
on conflict (id) do nothing;
