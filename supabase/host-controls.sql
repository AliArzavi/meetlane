-- Host controls: "ask to join" admission for calls.
-- Apply after schema.sql and privileged-room-operations.sql. Additive only:
-- existing rooms keep require_approval = false until their host turns it on.

alter table public.rooms add column if not exists require_approval boolean not null default false;

create table if not exists public.join_requests (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 32),
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists join_requests_user_id_idx on public.join_requests(user_id);
alter table public.join_requests enable row level security;

create or replace function private.is_room_owner(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.rooms where id = p_room_id and owner_id = auth.uid());
$$;

-- Requesters see their own request; hosts see requests for their rooms.
drop policy if exists join_requests_read on public.join_requests;
create policy join_requests_read on public.join_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_room_owner(room_id)));

-- Asking to join. Hosts, rooms without approval, and anyone admitted in the
-- last 12 hours go straight in; everyone else waits as 'pending'.
create or replace function private.request_to_join(p_room_id uuid, p_display_name text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_room public.rooms;
  v_request public.join_requests;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 32 then raise exception 'Invalid name'; end if;
  select * into v_room from public.rooms where id = p_room_id;
  if not found then raise exception 'Room not found'; end if;
  if not exists(select 1 from public.room_members where room_id = p_room_id and user_id = v_user_id) then
    raise exception 'Join the room before asking to enter the call';
  end if;
  if v_room.owner_id = v_user_id or not v_room.require_approval then return 'approved'; end if;

  select * into v_request from public.join_requests where room_id = p_room_id and user_id = v_user_id;
  if found and v_request.status = 'approved' and v_request.updated_at > now() - interval '12 hours' then
    return 'approved';
  end if;

  insert into public.join_requests(room_id, user_id, display_name, status, created_at, updated_at)
  values (p_room_id, v_user_id, btrim(p_display_name), 'pending', now(), now())
  on conflict (room_id, user_id) do update
    set display_name = excluded.display_name, status = 'pending', created_at = now(), updated_at = now();
  return 'pending';
end;
$$;

create or replace function private.respond_to_join(p_room_id uuid, p_user_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_room_owner(p_room_id) then raise exception 'Only the host can do this'; end if;
  insert into public.join_requests(room_id, user_id, display_name, status)
  values (p_room_id, p_user_id, 'Guest', case when p_approve then 'approved' else 'denied' end)
  on conflict (room_id, user_id) do update
    set status = case when p_approve then 'approved' else 'denied' end, updated_at = now();
end;
$$;

create or replace function private.set_room_approval(p_room_id uuid, p_require boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_room_owner(p_room_id) then raise exception 'Only the host can do this'; end if;
  update public.rooms set require_approval = coalesce(p_require, false) where id = p_room_id;
end;
$$;

create or replace function public.request_to_join(p_room_id uuid, p_display_name text)
returns text language sql security invoker set search_path = ''
as $$ select private.request_to_join(p_room_id, p_display_name); $$;

create or replace function public.respond_to_join(p_room_id uuid, p_user_id uuid, p_approve boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.respond_to_join(p_room_id, p_user_id, p_approve); $$;

create or replace function public.set_room_approval(p_room_id uuid, p_require boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.set_room_approval(p_room_id, p_require); $$;

revoke all on function private.is_room_owner(uuid) from public, anon;
revoke all on function private.request_to_join(uuid, text) from public, anon;
revoke all on function private.respond_to_join(uuid, uuid, boolean) from public, anon;
revoke all on function private.set_room_approval(uuid, boolean) from public, anon;
revoke all on function public.request_to_join(uuid, text) from public, anon;
revoke all on function public.respond_to_join(uuid, uuid, boolean) from public, anon;
revoke all on function public.set_room_approval(uuid, boolean) from public, anon;
grant execute on function private.is_room_owner(uuid) to authenticated;
grant execute on function private.request_to_join(uuid, text) to authenticated;
grant execute on function private.respond_to_join(uuid, uuid, boolean) to authenticated;
grant execute on function private.set_room_approval(uuid, boolean) to authenticated;
grant execute on function public.request_to_join(uuid, text) to authenticated;
grant execute on function public.respond_to_join(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_room_approval(uuid, boolean) to authenticated;

revoke all on public.join_requests from anon, authenticated;
grant select on public.join_requests to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.join_requests;
exception when duplicate_object then null; end $$;
