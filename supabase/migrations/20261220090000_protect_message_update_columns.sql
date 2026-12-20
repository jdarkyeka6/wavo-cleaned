-- Direct messages: limit which columns a browser client may change.
--
-- The UPDATE policies "edit own messages" (sender) and "update read state"
-- (sender or receiver) restrict rows, not columns. Without this guard a
-- sender could re-point receiver_id at a stranger (bypassing the friend,
-- block and allow_messages_from checks in the INSERT policy), and a receiver
-- could rewrite content or sender_id to forge messages.
--
-- What the app legitimately changes (src/uxData.js, src/premiumProData.js):
--   sender:   content, edited_at, deleted_at, effect
--   receiver: is_read, read_at
-- Every other column is immutable for non-admin clients. Server roles and
-- admins are unaffected.

create or replace function public.wavo_guard_message_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  caller uuid := (select auth.uid());
  allowed text[] := '{}';
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if caller is not null and coalesce(public.is_admin(caller), false) then
    return new;
  end if;

  if caller is not null and caller = old.sender_id then
    allowed := allowed || array['content', 'edited_at', 'deleted_at', 'effect'];
  end if;

  if caller is not null and caller = old.receiver_id then
    allowed := allowed || array['is_read', 'read_at'];
  end if;

  if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'This message field cannot be changed'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.wavo_guard_message_update() from public, anon, authenticated;

drop trigger if exists wavo_guard_message_update on public.messages;
create trigger wavo_guard_message_update
before update on public.messages
for each row execute function public.wavo_guard_message_update();
