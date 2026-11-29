-- Persists the shared Place, Route, Capture and Guidance call contract.
create extension if not exists postgis with schema extensions;

create table public.places (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  name text not null,
  pin extensions.geography(point, 4326) not null,
  pin_accuracy_m double precision check (pin_accuracy_m >= 0),
  opening_language text not null default 'hi-IN' check (opening_language in (
    'as-IN', 'bn-IN', 'en-IN', 'gu-IN', 'hi-IN', 'kn-IN',
    'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'
  )),
  delivery_notes text not null default ''
);
create index places_owner_idx on public.places (owner_id);

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places on delete cascade,
  name text not null,
  status text not null default 'draft' check (status in ('draft', 'ready')),
  unique (place_id, id)
);

create table public.waypoints (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.routes on delete cascade,
  position integer not null check (position >= 0),
  label text not null,
  instruction text not null,
  visual_description text not null default '',
  photo_path text,
  coords extensions.geography(point, 4326),
  coords_accuracy_m double precision check (
    coords_accuracy_m is null or (coords_accuracy_m >= 0 and coords is not null)
  ),
  heading_deg double precision check (heading_deg >= 0 and heading_deg < 360),
  indoor boolean not null,
  source text not null check (source in ('capture', 'manual')),
  unique (route_id, position) deferrable initially immediate
);

create table public.captures (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.routes on delete cascade,
  status text not null default 'uploading' check (status in ('uploading', 'drafting', 'drafted', 'failed')),
  frames jsonb not null default '[]' check (jsonb_typeof(frames) = 'array'),
  narration_path text,
  transcript jsonb check (jsonb_typeof(transcript) = 'array')
);
create index captures_route_idx on public.captures (route_id);

create table public.guidance_calls (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null,
  route_id uuid not null,
  mode text not null check (mode in ('phone', 'dashboard_test')),
  driver_phone text,
  status text not null default 'created' check (status in ('created', 'dialing', 'in_progress', 'completed', 'failed')),
  sarvam_interaction_id text unique,
  duration_s double precision check (duration_s >= 0),
  created_at timestamptz not null default now(),
  foreign key (place_id, route_id) references public.routes (place_id, id) on delete cascade
);
create index guidance_calls_place_route_idx on public.guidance_calls (place_id, route_id);

create table public.tool_call_logs (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.guidance_calls on delete cascade,
  tool text not null check (tool in ('start', 'locate_driver', 'get_directions')),
  input jsonb not null,
  output jsonb not null,
  latency_ms integer not null check (latency_ms >= 0),
  created_at timestamptz not null default now()
);
create index tool_call_logs_call_idx on public.tool_call_logs (call_id);

alter table public.places enable row level security;
alter table public.routes enable row level security;
alter table public.waypoints enable row level security;
alter table public.captures enable row level security;
alter table public.guidance_calls enable row level security;
alter table public.tool_call_logs enable row level security;

-- Parent queries use their own RLS policies to resolve ownership.
create policy "Owners manage their places" on public.places for all to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owners manage their routes" on public.routes for all to authenticated
  using (exists (select 1 from public.places where id = routes.place_id));
create policy "Owners manage their waypoints" on public.waypoints for all to authenticated
  using (exists (select 1 from public.routes where id = waypoints.route_id));
create policy "Owners manage their captures" on public.captures for all to authenticated
  using (exists (select 1 from public.routes where id = captures.route_id));
create policy "Owners manage their guidance calls" on public.guidance_calls for all to authenticated
  using (exists (select 1 from public.places where id = guidance_calls.place_id));
create policy "Owners read their tool logs" on public.tool_call_logs for select to authenticated
  using (exists (select 1 from public.guidance_calls where id = tool_call_logs.call_id));

grant select, insert, update, delete on
  public.places, public.routes, public.waypoints, public.captures, public.guidance_calls
  to authenticated;
grant select on public.tool_call_logs to authenticated;
grant all on
  public.places, public.routes, public.waypoints, public.captures, public.guidance_calls, public.tool_call_logs
  to service_role;

-- Media stays private and each key begins with the Owner's UUID.
insert into storage.buckets (id, name, public)
values ('frames', 'frames', false), ('narration', 'narration', false);

create policy "Owners manage their capture media" on storage.objects for all to authenticated
  using (
    bucket_id in ('frames', 'narration')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
