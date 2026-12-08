-- Drops two functions nothing calls any more.
--
-- get_dashboard_data(uuid) was kept for the old Vite app. It ignored its
-- argument, but its first version trusted it and leaked other users' data.
-- The app calls get_dashboard_data() without one.
--
-- delete_folder(uuid) deleted a folder for good. Trash replaced it.

drop function public.get_dashboard_data(uuid);
drop function public.delete_folder(uuid);
