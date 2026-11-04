-- Run once in a new Supabase project's SQL editor.
-- Then enable Authentication > Providers > Anonymous Sign-Ins.
-- Guest accounts use the authenticated role; no table access is granted to anon.

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  description text not null default '' check (char_length(description) <= 160),
  category text not null default 'voice' check (category in ('voice', 'focus', 'hangout')),
  is_public boolean not null default false,
  owner_id uuid references auth.users(id) on delete set null,
  invite_code uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create index if not exists rooms_owner_id_idx on public.rooms(owner_id);

create table if not exists public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('member', 'owner')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists room_members_user_id_idx on public.room_members(user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author text not null check (char_length(btrim(author)) between 1 and 32),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists messages_room_created_at_idx on public.messages(room_id, created_at desc);
create index if not exists messages_user_id_idx on public.messages(user_id);

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.messages enable row level security;

-- Definer helpers prevent recursive membership/room policies. The caller's uid
-- is always read from its verified JWT, never accepted as a function argument.
-- Keep these internal helpers outside the schemas exposed by the Data API.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_room_member(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.room_members m
    where m.room_id = p_room_id and m.user_id = auth.uid()
  );
$$;

create or replace function private.is_public_room(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.rooms r where r.id = p_room_id and r.is_public
  );
$$;

revoke all on function private.is_room_member(uuid) from public, anon;
revoke all on function private.is_public_room(uuid) from public, anon;
grant execute on function private.is_room_member(uuid) to authenticated;
grant execute on function private.is_public_room(uuid) to authenticated;

drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to authenticated
using (is_public or private.is_room_member(id));

drop policy if exists members_read on public.room_members;
create policy members_read on public.room_members for select to authenticated
using (user_id = (select auth.uid()) or private.is_room_member(room_id));

drop policy if exists members_join_public on public.room_members;
create policy members_join_public on public.room_members for insert to authenticated
with check (user_id = (select auth.uid()) and role = 'member' and private.is_public_room(room_id));

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated
using (private.is_room_member(room_id));

drop policy if exists messages_send on public.messages;
create policy messages_send on public.messages for insert to authenticated
with check (user_id = (select auth.uid()) and private.is_room_member(room_id));

-- Inserting a room and its owner membership must be atomic. Clients cannot
-- directly insert rooms, choose a different owner, or grant themselves roles.
create or replace function private.create_room(
  p_name text,
  p_description text,
  p_category text,
  p_is_private boolean default true
)
returns setof public.rooms
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_room public.rooms;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 40
     or p_description is null or char_length(p_description) > 160
     or p_category is null or p_category not in ('voice', 'focus', 'hangout')
     or p_is_private is null then
    raise exception 'Invalid room details';
  end if;

  insert into public.rooms(name, description, category, is_public, owner_id)
  values (btrim(p_name), btrim(p_description), p_category, not p_is_private, v_user_id)
  returning * into v_room;

  insert into public.room_members(room_id, user_id, role)
  values (v_room.id, v_user_id, 'owner');

  return next v_room;
end;
$$;

-- An unguessable invitation is the capability needed to become a private-room
-- member. Possessing a room UUID alone never permits private-room access.
create or replace function private.accept_room_invite(p_code uuid)
returns setof public.rooms
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_room public.rooms;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select * into v_room from public.rooms where invite_code = p_code;
  if not found then raise exception 'Invalid invitation'; end if;

  insert into public.room_members(room_id, user_id, role)
  values (v_room.id, v_user_id, 'member') on conflict do nothing;

  return next v_room;
end;
$$;

-- The Data API exposes only invoker wrappers. Privileged writes stay inside
-- nonexposed, authenticated-only implementations with their own uid checks.
create or replace function public.create_room(
  p_name text,
  p_description text,
  p_category text,
  p_is_private boolean default true
)
returns setof public.rooms
language sql security invoker set search_path = ''
as $$
  select * from private.create_room(p_name, p_description, p_category, p_is_private);
$$;

create or replace function public.accept_room_invite(p_code uuid)
returns setof public.rooms
language sql security invoker set search_path = ''
as $$
  select * from private.accept_room_invite(p_code);
$$;

revoke all on function private.create_room(text, text, text, boolean) from public, anon;
revoke all on function private.accept_room_invite(uuid) from public, anon;
revoke all on function public.create_room(text, text, text, boolean) from public, anon;
revoke all on function public.accept_room_invite(uuid) from public, anon;
grant execute on function private.create_room(text, text, text, boolean) to authenticated;
grant execute on function private.accept_room_invite(uuid) to authenticated;
grant execute on function public.create_room(text, text, text, boolean) to authenticated;
grant execute on function public.accept_room_invite(uuid) to authenticated;

revoke all on public.rooms, public.room_members, public.messages from anon, authenticated;
grant select on public.rooms to authenticated;
grant select on public.room_members to authenticated;
grant insert (room_id, user_id, role) on public.room_members to authenticated;
grant select on public.messages to authenticated;
grant insert (room_id, user_id, author, body) on public.messages to authenticated;

-- Messages are durable database records. Realtime transports only new inserts;
-- reconnecting clients reload the last 100 records from the database.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
