create or replace function public.respond_space_invitation(p_id uuid,p_accept boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_inv public.space_invitations%rowtype;
begin
 select * into v_inv from public.space_invitations where id = p_id and recipient_id = auth.uid();
 if not found then raise exception 'Invitation no longer available'; end if;
 if p_accept then
   begin
     insert into public.group_members(group_id,user_id,role) values(v_inv.group_id,auth.uid(),'member');
   exception when unique_violation then
     if not exists(select 1 from public.group_members where group_id=v_inv.group_id and user_id=auth.uid()) then raise; end if;
   end;
 end if;
 delete from public.space_invitations where id = p_id and recipient_id = auth.uid();
end $$;