-- Run in an isolated PostgreSQL database with psql -v ON_ERROR_STOP=1 -f replica.sql.
-- Stand-ins for Supabase Auth keep this test fully offline and rollback-only.
begin;
create role authenticated;
create role anon;
create schema auth;
create table auth.users (id uuid primary key, email_confirmed_at timestamptz, is_anonymous boolean, deleted_at timestamptz, banned_until timestamptz);
create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',current_setting('test.sid'))$$;
grant usage on schema auth to authenticated;
\ir ../migrations/20261217071240_scout_replica.sql

insert into auth.users values ('00000000-0000-4000-b000-000000000001',now(),false,null,null),
                              ('00000000-0000-4000-b000-000000000002',now(),false,null,null),
                              ('00000000-0000-4000-b000-000000000003',null,false,null,null);
insert into auth.sessions select id,id,null from auth.users;
set local role authenticated;
set local test.uid='00000000-0000-4000-b000-000000000001';
set local test.sid='00000000-0000-4000-b000-000000000001';
insert into public.scout_records (owner, kind, id, mutation, payload)
values (auth.uid(),'projects',auth.uid()::text,repeat('a',32),'{"name":"A"}') returning revision;
update public.scout_records set payload=null, mutation=repeat('b',32) where revision=1 returning revision;
do $$
begin
  if not exists (select from public.scout_records where revision=2 and payload is null) then
    raise exception 'expected second revision tombstone';
  end if;
  update public.scout_records set payload='{}' where revision=1;
  if found then raise exception 'stale update'; end if;
  begin
    delete from public.scout_records;
    raise exception 'hard delete allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.scout_records set owner='00000000-0000-4000-b000-000000000002';
    raise exception 'transfer allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
set local test.uid='00000000-0000-4000-b000-000000000002';
set local test.sid='00000000-0000-4000-b000-000000000002';
do $$
begin
  if exists(select from public.scout_records) then raise exception 'cross-account read'; end if;
  update public.scout_records set payload='{}';
  if found then raise exception 'cross-account write'; end if;
  begin
    insert into public.scout_records (owner,kind,id,mutation)
    values ('00000000-0000-4000-b000-000000000001','tasks',auth.uid()::text,repeat('c',32));
    raise exception 'forged ownership';
  exception when insufficient_privilege then null;
  end;
end $$;
set local test.uid='00000000-0000-4000-b000-000000000003';
set local test.sid='00000000-0000-4000-b000-000000000003';
do $$
begin
  begin
    insert into public.scout_records (owner,kind,id,mutation)
    values (auth.uid(),'tasks',auth.uid()::text,repeat('c',32));
    raise exception 'unverified session';
  exception when insufficient_privilege then null;
  end;
end $$;
set local test.uid='00000000-0000-4000-b000-000000000001';
do $$
begin
  if exists(select from public.scout_records) then raise exception 'wrong session'; end if;
end $$;
set local role anon;
do $$
begin
  begin
    perform 1 from public.scout_records;
    raise exception 'anonymous access';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
