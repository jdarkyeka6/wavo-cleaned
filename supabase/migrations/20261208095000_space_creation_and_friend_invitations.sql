-- Allow a group creator to bootstrap their own owner membership.
create policy "creator can bootstrap own membership" on public.group_members
for insert to authenticated with check (
  user_id = auth.uid() and role = 'owner' and public.is_group_creator(group_id, auth.uid())
  and not public.is_banned(auth.uid())
);

create table public.space_invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  space_name text not null check (char_length(space_name) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (group_id, recipient_id),
  check (inviter_id <> recipient_id)
);
alter table public.space_invitations enable row level security;
revoke all on public.space_invitations from public, anon, authenticated;
grant select, insert, delete on public.space_invitations to authenticated;
create index space_invitations_recipient_idx on public.space_invitations(recipient_id);
create policy "participants see invitations" on public.space_invitations for select to authenticated
using (inviter_id = auth.uid() or (recipient_id = auth.uid() and not public.blocked_between(inviter_id, recipient_id)));
create policy "owners invite accepted friends" on public.space_invitations for insert to authenticated
with check (
 inviter_id = auth.uid() and public.is_group_creator(group_id, auth.uid())
 and not public.is_banned(auth.uid()) and not public.blocked_between(inviter_id, recipient_id)
 and not public.is_banned(recipient_id)
 and exists (select 1 from public.friend_requests f where f.status = 'accepted'
 and ((f.sender_id = inviter_id and f.receiver_id = recipient_id) or (f.receiver_id = inviter_id and f.sender_id = recipient_id)))
 and exists (select 1 from public.groups g where g.id = group_id and g.name = space_name)
);
create policy "participants remove invitations" on public.space_invitations for delete to authenticated
using (recipient_id = auth.uid() or inviter_id = auth.uid());
create policy "recipient joins invited space" on public.group_members for insert to authenticated
with check (
 user_id = auth.uid() and role = 'member' and not public.is_banned(auth.uid())
 and exists (select 1 from public.space_invitations i where i.group_id = group_members.group_id
 and i.recipient_id = auth.uid() and not public.blocked_between(i.inviter_id, i.recipient_id)
 and not public.is_banned(i.inviter_id)
 and public.is_group_creator(i.group_id, i.inviter_id)
 and exists (select 1 from public.friend_requests f where f.status = 'accepted'
 and ((f.sender_id = i.inviter_id and f.receiver_id = i.recipient_id) or (f.receiver_id = i.inviter_id and f.sender_id = i.recipient_id))))
);

create function public.create_space_with_invites(p_name text, p_description text, p_emoji text, p_invitees uuid[] default '{}')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_name text := btrim(p_name);
begin
 if v_uid is null or public.is_banned(v_uid) then raise exception 'Not permitted' using errcode = '42501'; end if;
 if v_name is null or char_length(v_name) not between 1 and 100 then raise exception 'Enter a Space name between 1 and 100 characters'; end if;
 if coalesce(cardinality(p_invitees),0) > 100 then raise exception 'Choose at most 100 friends'; end if;
 insert into public.groups(name,description,emoji,created_by)
 values(v_name,nullif(btrim(p_description),''),coalesce(nullif(p_emoji,''),'🌊'),v_uid::text) returning id into v_id;
 insert into public.group_members(group_id,user_id,role) values(v_id,v_uid,'owner');
 insert into public.space_invitations(group_id,inviter_id,recipient_id,space_name)
 select v_id,v_uid,u,v_name from (select distinct unnest(coalesce(p_invitees,'{}'::uuid[])) as u) x where u <> v_uid;
 return v_id;
end $$;
revoke all on function public.create_space_with_invites(text,text,text,uuid[]) from public, anon;
grant execute on function public.create_space_with_invites(text,text,text,uuid[]) to authenticated;

create function public.respond_space_invitation(p_id uuid,p_accept boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_inv public.space_invitations%rowtype;
begin
 select * into v_inv from public.space_invitations where id = p_id and recipient_id = auth.uid();
 if not found then raise exception 'Invitation no longer available'; end if;
 if p_accept then
   insert into public.group_members(group_id,user_id,role) values(v_inv.group_id,auth.uid(),'member')
   on conflict (group_id,user_id) do nothing;
 end if;
 delete from public.space_invitations where id = p_id and recipient_id = auth.uid();
end $$;
revoke all on function public.respond_space_invitation(uuid,boolean) from public, anon;
grant execute on function public.respond_space_invitation(uuid,boolean) to authenticated;
