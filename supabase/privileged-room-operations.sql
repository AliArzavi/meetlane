-- Supplemental upgrade for projects already using schema.sql.
-- Preserve the public RPC contract while keeping privileged code nonexposed.
-- Apply as one migration after the private schema/helpers have been created.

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

