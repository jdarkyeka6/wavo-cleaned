-- Storage upload rules for profile pictures and chat attachments.
--
-- avatars:    any signed-in user could upload to any path and overwrite any
--             other user's picture. Files are named "<user id>.<ext>", so
--             only allow a user to create or replace their own.
-- chat-files: any signed-in user could upload any file type into any
--             conversation folder. Only members of the conversation may now
--             upload, and only types that browsers won't render as pages.

create schema if not exists private;

create or replace function private.can_upload_chat_file(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  folder text := split_part(object_name, '/', 1);
  uuid_re constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  a uuid;
  b uuid;
begin
  if caller is null then
    return false;
  end if;

  -- Group chat: "group_<group id>/..."
  if folder ~* ('^group_' || uuid_re || '$') then
    return public.is_group_member(substr(folder, 7)::uuid, caller);
  end if;

  -- Direct message: "<user id>_<user id>/..." (ids sorted, as the app builds it)
  if folder ~* ('^' || uuid_re || '_' || uuid_re || '$') then
    a := split_part(folder, '_', 1)::uuid;
    b := split_part(folder, '_', 2)::uuid;
    if caller not in (a, b) then
      return false;
    end if;
    if a = b then
      return true; -- notes to self
    end if;
    return public.are_friends(a, b) and not public.blocked_between(a, b);
  end if;

  return false;
end;
$$;

revoke all on function private.can_upload_chat_file(text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.can_upload_chat_file(text) to authenticated;

-- Profile pictures: own file only.
drop policy if exists "avatars auth write" on storage.objects;
drop policy if exists "avatars auth update" on storage.objects;
drop policy if exists "avatars upload own" on storage.objects;
drop policy if exists "avatars replace own" on storage.objects;

create policy "avatars upload own" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'avatars'
  and split_part(name, '.', 1) = (select auth.uid())::text
  and position('/' in name) = 0
);

create policy "avatars replace own" on storage.objects
for update to authenticated
using (bucket_id = 'avatars' and owner_id = (select auth.uid())::text)
with check (
  bucket_id = 'avatars'
  and split_part(name, '.', 1) = (select auth.uid())::text
  and position('/' in name) = 0
);

-- Chat attachments: conversation members only.
drop policy if exists "chat-files write" on storage.objects;
drop policy if exists "chat-files upload to own conversations" on storage.objects;

create policy "chat-files upload to own conversations" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'chat-files'
  and private.can_upload_chat_file(name)
);

-- 50 MB per file (Supabase free-plan maximum) and only types that browsers
-- show safely or download. Anything else can still be sent as a plain
-- download (application/octet-stream).
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif', 'image/avif',
      'audio/*', 'video/*',
      'application/pdf', 'text/plain', 'text/csv', 'text/markdown', 'application/json', 'application/rtf',
      'application/zip', 'application/x-zip-compressed', 'application/octet-stream',
      'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ]
where id = 'chat-files';
