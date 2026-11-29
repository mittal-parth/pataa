-- Expose domain-shaped reads without bypassing the existing owner policies.
alter table public.routes add column capture_pending boolean not null default false;

create view public.store_places with (security_invoker = true) as
select id, owner_id, name, opening_language, delivery_notes,
  jsonb_strip_nulls(jsonb_build_object(
    'lat', extensions.st_y(pin::extensions.geometry),
    'lng', extensions.st_x(pin::extensions.geometry),
    'accuracyM', pin_accuracy_m
  )) as pin
from public.places;

create view public.store_routes with (security_invoker = true) as
select r.id, r.place_id, r.name, r.status,
  coalesce(w.waypoints, '[]'::jsonb) as waypoints
from public.routes r
left join lateral (
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id', w.id, 'routeId', w.route_id, 'position', w.position, 'label', w.label,
    'instruction', w.instruction, 'visualDescription', w.visual_description,
    'photoPath', w.photo_path, 'headingDeg', w.heading_deg, 'indoor', w.indoor, 'source', w.source,
    'coords', case when w.coords is not null then jsonb_build_object(
      'lat', extensions.st_y(w.coords::extensions.geometry),
      'lng', extensions.st_x(w.coords::extensions.geometry), 'accuracyM', w.coords_accuracy_m
    ) end
  )) order by w.position) as waypoints
  from public.waypoints w where w.route_id = r.id
) w on true
where not r.capture_pending;

revoke all on public.store_places, public.store_routes from public, anon, authenticated, service_role;
grant select on public.store_places, public.store_routes to authenticated, service_role;

-- Replace the complete ordered waypoint list in the same transaction as the Route.
create function public.store_save_route(p_id uuid, p_place_id uuid, p_name text, p_status text, p_waypoints jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.routes as r (id, place_id, name, status)
    values (p_id, p_place_id, p_name, p_status)
    on conflict (id) do update set name = excluded.name, status = excluded.status
    where r.place_id = excluded.place_id;
  if not found then
    raise exception 'Route belongs to another Place';
  end if;

  delete from public.waypoints where route_id = p_id;
  insert into public.waypoints (
    id, route_id, position, label, instruction, visual_description, photo_path,
    coords, coords_accuracy_m, heading_deg, indoor, source
  )
  select id, p_id, position, label, instruction, "visualDescription", "photoPath",
    case when coords is not null then extensions.st_setsrid(
      extensions.st_makepoint((coords->>'lng')::double precision, (coords->>'lat')::double precision), 4326
    )::extensions.geography end,
    (coords->>'accuracyM')::double precision, "headingDeg", indoor, source
  from jsonb_to_recordset(p_waypoints) as w(
    id uuid, position integer, label text, instruction text, "visualDescription" text, "photoPath" text,
    coords jsonb, "headingDeg" double precision, indoor boolean, source text
  );
end;
$$;

-- Reserve the parent Route without showing it in the dashboard until drafting finishes.
create function public.store_begin_capture(p_capture_id uuid, p_route_id uuid, p_place_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.routes (id, place_id, name, capture_pending)
    values (p_route_id, p_place_id, 'Recorded walk', true);
  insert into public.captures (id, route_id) values (p_capture_id, p_route_id);
end;
$$;

-- Register an immutable object once per file slot, including on retried uploads.
create function public.store_record_capture_media(p_id uuid, p_slot text, p_path text, p_frame jsonb)
returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  current_capture public.captures;
  owner_id uuid;
begin
  select * into current_capture from public.captures where id = p_id for update;
  if not found or current_capture.status <> 'uploading' then return 'closed'; end if;

  select p.owner_id into owner_id from public.places p
    join public.routes r on r.place_id = p.id where r.id = current_capture.route_id;
  if p_path is null
    or split_part(p_path, '/', 1) <> (case when p_slot = 'narration' then 'narration' else 'frames' end)
    or split_part(p_path, '/', 2) <> owner_id::text
    or split_part(p_path, '/', 3) <> p_id::text
    or split_part(p_path, '/', 4) <> p_slot
    or split_part(p_path, '/', 5) !~ '^[0-9a-f-]{36}\.[a-z]+$'
    or split_part(p_path, '/', 6) <> ''
  then raise exception 'Invalid capture object path'; end if;

  if p_slot = 'narration' then
    if current_capture.narration_path is not null then return 'exists'; end if;
    update public.captures set narration_path = p_path where id = p_id;
  else
    if p_slot !~ '^(0|[1-9][0-9]{0,2})$' or p_slot::integer >= 120
      or jsonb_typeof(p_frame) is distinct from 'object'
    then raise exception 'Invalid capture frame'; end if;
    if exists (
      select 1 from jsonb_array_elements(current_capture.frames) f
      where split_part(f->>'path', '/', 4) = p_slot
    ) then return 'exists'; end if;
    update public.captures set frames = frames || jsonb_build_array(p_frame || jsonb_build_object('path', p_path))
      where id = p_id;
  end if;
  return 'saved';
end;
$$;

-- Publish a draft only if its input still matches the uploaded Capture.
create function public.store_finish_capture(p_id uuid, p_frames jsonb, p_narration_path text, p_waypoints jsonb)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  current_capture public.captures;
  pending_route public.routes;
begin
  select * into current_capture from public.captures where id = p_id for update;
  if not found then return false; end if;
  if current_capture.status = 'drafted' then return true; end if;
  if current_capture.status <> 'uploading'
    or jsonb_array_length(current_capture.frames) = 0
    or current_capture.narration_path is null
    or current_capture.frames is distinct from p_frames
    or current_capture.narration_path is distinct from p_narration_path
  then return false; end if;

  select * into pending_route from public.routes where id = current_capture.route_id and capture_pending for update;
  if not found then return false; end if;
  perform public.store_save_route(pending_route.id, pending_route.place_id, pending_route.name, 'draft', p_waypoints);
  update public.routes set capture_pending = false where id = pending_route.id;
  update public.captures set status = 'drafted' where id = p_id;
  return true;
end;
$$;

-- Return only the objects from a successfully cancelled upload for Storage cleanup.
create function public.store_cancel_capture(p_id uuid)
returns text[]
language plpgsql security invoker set search_path = ''
as $$
declare
  current_capture public.captures;
begin
  select * into current_capture from public.captures where id = p_id for update;
  if not found or current_capture.status <> 'uploading' then return null; end if;

  delete from public.routes where id = current_capture.route_id and capture_pending;
  if not found then return null; end if;
  return array(
    select f->>'path' from jsonb_array_elements(current_capture.frames) f
    union all select current_capture.narration_path where current_capture.narration_path is not null
  );
end;
$$;

revoke all on function public.store_save_route(uuid, uuid, text, text, jsonb),
  public.store_begin_capture(uuid, uuid, uuid), public.store_record_capture_media(uuid, text, text, jsonb),
  public.store_finish_capture(uuid, jsonb, text, jsonb), public.store_cancel_capture(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.store_save_route(uuid, uuid, text, text, jsonb),
  public.store_begin_capture(uuid, uuid, uuid), public.store_record_capture_media(uuid, text, text, jsonb),
  public.store_finish_capture(uuid, jsonb, text, jsonb), public.store_cancel_capture(uuid)
  to authenticated, service_role;
