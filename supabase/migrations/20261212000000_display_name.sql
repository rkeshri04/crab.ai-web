-- profiles.full_name becomes the name the app shows, and users can set it, so it
-- gets the same kind of limit as other names.

-- Names from sign-in can be longer than that. Cut them first, or the check fails.
update public.profiles
set full_name = left(full_name, 100)
where char_length(full_name) > 100;

alter table public.profiles
  add constraint profiles_full_name_check check (char_length(full_name) <= 100);

-- Cuts the name from sign-in too, so that a long one can't make a sign-up fail.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 100),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do update
  set full_name  = excluded.full_name,
      avatar_url = excluded.avatar_url;
  return new;
end;
$$;
revoke execute on function public.handle_new_user_profile() from public, anon, authenticated;
