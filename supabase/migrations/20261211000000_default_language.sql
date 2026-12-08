-- The language preselected for a new recording, kept in the account so that it
-- is the same on every device. The codes are those of recordings.language.
--
-- No new policy: users can already read and update their own profile row.

alter table public.profiles
  add column default_language text not null default 'en'
  constraint profiles_default_language_check check (default_language in ('en', 'es', 'fr', 'de', 'ja'));

-- Users can't insert their own row, so a setting of an account without one could
-- never be saved. Same values as handle_new_user_profile() writes at sign-up.
insert into public.profiles (id, full_name, avatar_url)
select u.id,
       coalesce(u.raw_user_meta_data ->> 'full_name', ''),
       coalesce(u.raw_user_meta_data ->> 'avatar_url', '')
from auth.users u
on conflict (id) do nothing;
