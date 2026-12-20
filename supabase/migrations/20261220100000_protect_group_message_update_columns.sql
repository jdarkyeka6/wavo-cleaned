-- Space/group messages: limit which columns a browser client may change.
--
-- The UPDATE policy "edit own group messages" only checks that the caller is
-- the sender, not which columns change. Without this guard a sender could
-- move a message into another group (bypassing the membership checks on
-- INSERT) or rewrite its timestamps and metadata.
--
-- What the app legitimately changes (src/uxData.js, src/premiumProData.js):
--   sender: content, edited_at, deleted_at, effect
-- Every other column is immutable for non-admin clients. Server roles and
-- admins are unaffected.

create or replace function public.wavo_guard_group_message_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  caller uuid := (select auth.uid());
  allowed constant text[] := array['content', 'edited_at', 'deleted_at', 'effect'];
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if caller is not null and coalesce(public.is_admin(caller), false) then
    return new;
  end if;

  if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'This message field cannot be changed'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.wavo_guard_group_message_update() from public, anon, authenticated;

drop trigger if exists wavo_guard_group_message_update on public.group_messages;
create trigger wavo_guard_group_message_update
before update on public.group_messages
for each row execute function public.wavo_guard_group_message_update();
