-- Who may read a chat attachment: the two people in a DM, members of a group,
-- and admins (for moderation). Needed before the bucket is made private; the
-- app now asks for short-lived signed URLs, which go through this check.

create or replace function private.can_read_chat_file(object_name text)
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
begin
  if caller is null then
    return false;
  end if;

  if public.is_admin(caller) then
    return true;
  end if;

  if folder ~* ('^group_' || uuid_re || '$') then
    return public.is_group_member(substr(folder, 7)::uuid, caller);
  end if;

  if folder ~* ('^' || uuid_re || '_' || uuid_re || '$') then
    return caller in (split_part(folder, '_', 1)::uuid, split_part(folder, '_', 2)::uuid);
  end if;

  return false;
end;
$$;

revoke all on function private.can_read_chat_file(text) from public, anon;
grant execute on function private.can_read_chat_file(text) to authenticated;

drop policy if exists "chat-files read own conversations" on storage.objects;
create policy "chat-files read own conversations" on storage.objects
for select to authenticated
using (bucket_id = 'chat-files' and private.can_read_chat_file(name));
