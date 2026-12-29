-- NOT READY TO APPLY. Kept out of supabase/migrations on purpose.
--
-- Closes the remaining private profile columns: account flags (admin, banned,
-- employee, internal, bot, support), plan end date and source, and settings.
--
-- BEFORE APPLYING, all of these must be true:
--   1. The website with src/lib/profileReads.js is live.
--   2. An App Store version containing it is out, and people have updated.
--      Older apps select every column, and that request will be REFUSED:
--      they would not load at all.
--   3. 20261229080000_hide_activity_and_location_setting.sql is applied.
-- To undo: grant select on public.profiles to authenticated;
begin;
set local lock_timeout = '5s';

-- These rules read is_admin as the signed-in user, who will lose that column.
alter policy "Admins can view admin actions" on public.admin_actions
  using (public.is_admin((select auth.uid())));
alter policy "Admins can create admin actions" on public.admin_actions
  with check (actor_id = (select auth.uid()) and public.is_admin((select auth.uid())));
alter policy "Admins can view signup intelligence" on public.signup_intelligence
  using (public.is_admin((select auth.uid())));

revoke select on public.profiles from public, anon, authenticated;
grant select (
  id, username, avatar_url, status, status_expires_at, bio, created_at,
  equipped_theme, equipped_badge, equipped_name_style, is_premium, tier,
  show_online, last_active,
  -- Read by the rules for sending friend requests and messages.
  allow_friend_requests, allow_messages_from
) on public.profiles to authenticated;

commit;
