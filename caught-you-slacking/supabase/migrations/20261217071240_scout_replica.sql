-- A non-exposed helper can read the two Auth tables without granting clients
-- access to either one. Revoked sessions lose sync access before JWT expiry.
create schema if not exists scout_private;
revoke all on schema scout_private from public, anon, authenticated;
grant usage on schema scout_private to authenticated;

create function scout_private.verified_owner() returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id
  from auth.users u join auth.sessions s on s.user_id = u.id
  where u.id = auth.uid() and u.email_confirmed_at is not null
    and u.is_anonymous is false and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and s.id = nullif(auth.jwt()->>'session_id', '')::uuid
    and (s.not_after is null or s.not_after > now())
$$;
revoke all on function scout_private.verified_owner() from public, anon, authenticated;
grant execute on function scout_private.verified_owner() to authenticated;

-- Each key keeps its latest state. Deletion retains a null payload so that
-- clients offline for an arbitrary interval also receive the deletion.
create table public.scout_records (
  owner uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('projects','tasks','focus_sessions','breadcrumbs','daily_plan_items')),
  id text not null check (
    case when kind='daily_plan_items' then id ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         else id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' end
  ),
  mutation text not null check (mutation ~ '^[0-9a-f]{32}$'),
  payload jsonb check (payload is null or (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 32768)),
  revision bigint not null,
  primary key (owner,kind,id),
  unique (owner,revision)
);
alter table public.scout_records enable row level security;
revoke all on public.scout_records from public, anon, authenticated;
grant select, insert(owner,kind,id,mutation,payload), update(mutation,payload) on public.scout_records to authenticated;

create policy "Read verified account records" on public.scout_records
  for select to authenticated using (owner = (select scout_private.verified_owner()));
create policy "Create verified account records" on public.scout_records
  for insert to authenticated with check (owner = (select scout_private.verified_owner()));
create policy "Change verified account records" on public.scout_records
  for update to authenticated using (owner = (select scout_private.verified_owner()))
  with check (owner = (select scout_private.verified_owner()));

-- Serialize revisions per account until commit. A simple timestamp or a bare
-- sequence can otherwise let a reader skip a delayed transaction forever.
create function scout_private.next_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.owner is distinct from auth.uid() then
    raise exception 'invalid owner' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.owner::text, 0));
  select coalesce(max(r.revision), 0) + 1 into new.revision
  from public.scout_records r where r.owner = new.owner;
  return new;
end;
$$;
revoke all on function scout_private.next_revision() from public, anon, authenticated;
create trigger scout_revision before insert or update on public.scout_records
  for each row execute function scout_private.next_revision();
