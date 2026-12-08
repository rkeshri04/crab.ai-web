-- =============================================================================
-- Delete account (see docs/plans/settings-implementation.md, Phase 5)
-- =============================================================================
-- Users can't delete from auth.users, and the app holds no service_role key, so
-- this function does it for them. It takes no argument: the only account it can
-- delete is the caller's. Every table cascades from auth.users, and Trash goes
-- with it.
--
-- Returns the ids of the recordings that went, so the browser can drop its local
-- copies of them. Called again with a token that outlived the account, it finds
-- nothing and returns none, so a retry after a lost reply succeeds.
-- =============================================================================
create function public.delete_my_account()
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

  select coalesce(array_agg(r.id), '{}') into v_recordings
  from public.recordings r
  where r.user_id = v_uid;

  delete from auth.users u where u.id = v_uid;
  return v_recordings;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
