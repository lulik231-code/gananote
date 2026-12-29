-- Hardening: these policies were open to every role ("public", which includes visitors who are not signed in).
-- They already return nothing to visitors because they check auth.uid(), but access is now limited to signed-in users.
-- Profiles are created by the on_auth_user_created trigger (security definer), so signup does not depend on these policies.
-- To undo: run each statement again with "to public".

alter policy "Admins can view all children" on public.children to authenticated;
alter policy "Users can manage own children" on public.children to authenticated;

alter policy "Admins can view all observations" on public.observations to authenticated;
alter policy "Users can manage own observations" on public.observations to authenticated;

alter policy "Admins can update all profiles" on public.profiles to authenticated;
alter policy "Admins can view all profiles" on public.profiles to authenticated;
alter policy "Users can insert own profile" on public.profiles to authenticated;
alter policy "Users can update own profile" on public.profiles to authenticated;
alter policy "Users can view own profile" on public.profiles to authenticated;

alter policy "Admins can view all school years" on public.school_years to authenticated;
alter policy "Users can manage own school years" on public.school_years to authenticated;

alter policy "Admins can manage roles" on public.user_roles to authenticated;
alter policy "Admins can view all roles" on public.user_roles to authenticated;
alter policy "Users can view own roles" on public.user_roles to authenticated;
