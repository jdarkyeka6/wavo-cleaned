-- DISPOSABLE TEST DATABASE ONLY: synthetic tables and roles, no production data.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;

create table public.profiles (
  id uuid primary key, created_at timestamptz not null, last_active timestamptz,
  is_admin boolean not null default false, is_internal boolean not null default false,
  is_fictional_character boolean not null default false
);
create table public.activity_log (user_id uuid, day date, primary key(user_id, day));
create table public.messages (sender_id uuid, receiver_id uuid, created_at timestamptz, deleted_at timestamptz);
create table public.group_messages (sender_id text, user_id text, created_at timestamptz, deleted_at timestamptz);

insert into public.profiles(id, created_at, last_active, is_admin, is_internal, is_fictional_character) values
 ('00000000-0000-0000-0000-000000000001',now()-interval '20 days',null,false,false,false),
 ('00000000-0000-0000-0000-000000000002',now()-interval '1 day',now(),false,false,false),
 ('00000000-0000-0000-0000-000000000003',now(),null,false,false,false),
 ('00000000-0000-0000-0000-000000000004',now()-interval '50 days',now()-interval '8 days',false,false,false),
 ('00000000-0000-0000-0000-000000000005',now()-interval '27 days',null,false,false,false),
 ('00000000-0000-0000-0000-000000000006',now(),now(),true,true,false),
 ('00000000-0000-0000-0000-000000000007',now(),now(),false,false,true);

insert into public.activity_log values
 ('00000000-0000-0000-0000-000000000001',(now() at time zone 'Australia/Perth')::date),
 ('00000000-0000-0000-0000-000000000006',(now() at time zone 'Australia/Perth')::date);
insert into public.messages values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',now(),null),
 ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005',now()-interval '1 day',null),
 ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001',now(),null);
insert into public.group_messages values
 (null,'00000000-0000-0000-0000-000000000003',now(),null),
 ('00000000-0000-0000-0000-000000000004',null,now(),now());
