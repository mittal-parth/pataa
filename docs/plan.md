# Pataa build plan

Vocabulary is defined in [GLOSSARY.md](../GLOSSARY.md). Key decisions are in [docs/adr](./adr).

## What we are building

An Owner records a walk from a findable Start, such as a society gate, to their door. They use a mobile web app (a PWA) that captures frames, GPS, compass heading and spoken narration. A vision model turns the walk into draft Waypoints, which the Owner edits on a map. When a Driver is lost, the Owner taps "Guide a driver". A Sarvam voice agent calls the Driver, works out where they are from what they describe and the places they name, and guides them Waypoint by Waypoint.

## Decisions at a glance

| Area | Decision |
|---|---|
| App | Next.js 16 App Router, TypeScript, Tailwind v4, shadcn, pnpm, light and dark themes, mobile first, installable PWA with no offline mode |
| Hosting | Vercel from day one. Sarvam's hooks and tools call the Vercel URL. Use a cloudflared tunnel only when debugging locally |
| Auth | Supabase. Google in production; email and password in dev only (`BINDU_DEV_EMAIL` / `BINDU_DEV_PASS`) |
| Data | One hosted Supabase project: Postgres with PostGIS, Storage for frames and narration audio, migrations in the repo. No raw video is stored |
| Maps | MapLibre with OpenStreetMap through mapcn; a satellite layer for narrow lanes. No Google Maps |
| Capture | In-app recording. Still frames are taken from the live camera about every 2 s or 5 m, each with GPS and heading. An audio track holds the narration |
| Drafting models | Token Factory (OpenAI-compatible, through the AI SDK). Vision: `glm5.3-flash`. Speech to text: Sarvam Saaras. Fallback: Claude. Each task has one model setting |
| Voice agent | One shared Sarvam agent ([ADR 0001](./adr/0001-one-shared-sarvam-agent.md)). Its config lives in `agent/` and is pushed through the Sarvam MCP server. The app pins one committed version |
| Calls | Outbound only, using the Vobiz number. Test from the Sarvam dashboard's test call, which doesn't spend Vobiz credit |
| Locating | The Driver describes what they see ([ADR 0002](./adr/0002-locate-drivers-by-conversation.md)). `locate_driver` uses GLM-5.3 Flash ([ADR 0003](./adr/0003-use-flash-for-live-locating.md)) over the Route's Waypoints, with OSM Nominatim available for named places. No Driver GPS, location link, or off-Route routing |
| Failure | The agent gives the Driver up to five attempts to confirm their current location, then closes politely if it remains unclear |
| Editing | Allowed at any time, with no versioning. A call reads whatever is saved when it asks |
| Languages | Every language Sarvam supports, detected automatically. Each Place has an opening language (default Hindi) |
| Privacy | Only the Owner can start calls. The agent shares directions and delivery notes, never the Owner's name or number |
| Call records | A thin Guidance call row, linked to Sarvam by interaction ID, plus our own log of every tool call. Transcripts are not copied |

## Shape of the work

```
Phase 0 (serial)        Contract: types, store interface, schema, skeleton, sample data
                               │
           ┌───────────────────┴───────────────────┐
Stream 1: agent pipeline                 Stream 2: dashboard
(no UI, sample data, evals)               (UI on sample data)
           └───────────────────┬───────────────────┘
Phase 2                 Put together: Supabase store, end-to-end on a phone, demo
```

The two streams share only the Phase 0 contract. Neither imports code from the other.

## Phase 0: contract (one agent, serial)

1. **Skeleton**: Next.js 16, shadcn init, theme toggle, Vitest, Playwright (phone viewport), Vercel project, `.env.example`.
2. **Types** (`lib/types.ts`): every shape below. All types live in this one file (see AGENTS.md).
3. **Store interface** (`lib/store/`): one `Store` interface with a fixture implementation that reads `fixtures/`. The Supabase implementation comes in Phase 2.
4. **Schema** (`supabase/migrations/`): tables matching the types, PostGIS turned on, row-level security that limits rows to their owner, and storage buckets `frames` and `narration`.
5. **Sample data** (`fixtures/walk-01/`, built by `scripts/build-fixture.ts`):
   - A real Bengaluru society. The path and nearby shops, banks and ATMs come from OSM.
   - Outdoor frames are Mapillary photos along the path, each with its coordinates and compass heading.
   - Indoor steps (lobby, lift, floor button) are text-only Waypoints.
   - A Hinglish narration script, turned into audio with Sarvam Bulbul.
   - `route.json`, holding a finished Route that the dashboard can render straight away.
   - `capture.json`, holding the raw frames and narration that drafting takes as input.
   - `evals/locate-cases.json`: about 40 sentences a Driver might say, in Hindi, Hinglish, English and Kannada, each with the Waypoint we expect to match. Written by an LLM, checked by a person.
6. **Agent endpoint stubs**: the routes below, returning sample data, so both streams can call them on day one.

### Core types (sketch)

```ts
type LatLng = { lat: number; lng: number; accuracyM?: number };

type Place = {
  id: string; ownerId: string; name: string; pin: LatLng;
  openingLanguage: SarvamLanguage; deliveryNotes: string;
};

type Route = {
  id: string; placeId: string; name: string;
  status: "draft" | "ready"; waypoints: Waypoint[];
};

type Waypoint = {
  id: string; routeId: string; position: number;   // 0 = Start
  label: string;                                    // "Blue building with SBI ATM"
  instruction: string;                              // "Turn right here"
  visualDescription: string;                        // AI-written from the photo: colours, sign text
  photoPath?: string; coords?: LatLng; headingDeg?: number;
  indoor: boolean; source: "capture" | "manual";
};

type Capture = {
  id: string; routeId: string;
  status: "uploading" | "drafting" | "drafted" | "failed";
  frames: { path: string; tMs: number; coords?: LatLng; headingDeg?: number }[];
  narrationPath?: string;
  transcript?: { tMs: number; text: string }[];
};

type GuidanceCall = {
  id: string; placeId: string; routeId: string;
  mode: "phone" | "dashboard_test"; driverPhone?: string;
  status: "created" | "dialing" | "in_progress" | "completed" | "failed";
  sarvamInteractionId?: string; durationS?: number; createdAt: string;
};

type ToolCallLog = {
  id: string; callId: string; tool: "start" | "locate_driver" | "get_directions";
  input: unknown; output: unknown; latencyMs: number; createdAt: string;
};
```

### Agent endpoints (Sarvam → Pataa)

Every request carries the shared bearer secret (`SARVAM_TOOL_SECRET`) and a `call_id`. A request is rejected unless the call exists and was created within the last 60 minutes. Every request is written to `ToolCallLog`.

| Endpoint | Used as | Request | Response |
|---|---|---|---|
| `POST /api/agent/start` | on-start hook | `{ call_id }` | `{ place_name, opening_language, delivery_notes, route_summary, waypoint_count }` |
| `POST /api/agent/locate` | `locate_driver` tool | `{ call_id, description?, transcript? }` | `{ position, label, confidence: "high" \| "medium" \| "low", reason, next_instruction }` |
| `POST /api/agent/directions` | `get_directions` tool | `{ call_id, from_position?, location_state?, direction_position?, progress_confirmed? }` | `{ steps: [{ position, label, instruction, distance_m?, turn? }], spoken, next_position, direction_position, location_state }` |
| `POST /api/webhooks/sarvam` | call-completion webhook | Sarvam payload | Updates the matching `GuidanceCall` |

The directions response contains the current Waypoint only. After the Driver confirms completion, the directions tool advances from the saved position.

`description` vs `transcript`: which one `locate` actually receives depends on the result of spike 1.1.

## Stream 1: agent pipeline

Has no UI. Uses only the fixture store. Every step is unit tested, and the evals are the bar for "done".

1. **Sarvam spike**: create the agent through MCP (prompt, `call_id` variable, on-start hook, `locate_driver` and `get_directions` tools pointing at the Vercel stubs). Run dashboard test calls. Record in `agent/FINDINGS.md`:
   - whether the LLM fills tool arguments, or we need the transcript fallback;
   - the on-start response format;
   - how well it handles Hinglish;
   - how it deals with silence while a tool runs.

   Produces `agent/config.json` and `agent/prompt.md`.
2. **Locating** (`lib/agent/`): `locate` matches the Driver's words to the saved Waypoints, with optional named-place lookup. `directions` uses Waypoint order and coordinates. Includes the `start` summary.
3. **Evals** (`evals/`): accuracy for each language (85% overall required), plus p50 and p95 latency. [ADR 0003](./adr/0003-use-flash-for-live-locating.md) records the model comparison and why we chose Flash.
4. **Drafting** (`lib/agent/`): Capture → draft Waypoints. Frames are labelled with `glm5.3-flash`, narration is transcribed with Saaras, and spoken lines are attached to the nearest frame by time. Indoor Waypoints come from narration given after GPS stops being useful. Tested against `fixtures/walk-01/capture.json`.
5. **Real endpoints**: swap the stubs for the real logic, and add the webhook and outbound-call function (`placeCall(callId, driverPhone)`). Full dashboard test calls must pass on the sample Route.

## Stream 2: dashboard

Uses the fixture store only, and calls the agent endpoints and `placeCall` only through the contract. Build these flows with the existing app shell and components. Visual design will be handled in a separate session.

1. **Shell and auth**: sign-in page (Google button; email form in dev only), app shell with the account menu, PWA manifest and icons.
2. **Places**: list, create, the Place page (name, pin, opening language, delivery notes).
3. **Route editor**: a MapLibre map with numbered, draggable Waypoint pins and a line along the Route. Waypoint cards show the photo, an editable label and instruction, reordering, deletion, and adding a text-only step. Draft/Ready toggle.
4. **Capture screen**: camera view, live GPS accuracy indicator, record and stop, background upload with progress, then a "drafting…" state that hands off to the editor.
5. **Calls**: a "Guide a driver" sheet (phone number entry), a dev-only "Test call" button that shows a `call_id` to paste into the Sarvam dashboard, and call history with a link to the Sarvam log.

Steps 2–5 can run in parallel once step 1 is done.

## Phase 2: putting it together

1. Write the Supabase `Store` and switch both streams to it.
2. Connect Capture to drafting to the editor, and the editor to calls.
3. Walk one real Route on a phone, end to end. Add it to the evals as `walk-02`.
4. Tune the prompt against the evals and test calls, then rehearse the demo.

### Supabase store rollout and Stream 1 handoff

- Apply the migrations in `supabase/migrations/` in order before deploying this dashboard. On a project that already has the Phase 0 schema, apply only the new Phase 2 migration. The process-local fixture changes do not migrate; “Open sample place” creates a durable sample for the signed-in Owner.
- The dashboard uses the signed-in Owner's Supabase session. Authenticated agent endpoints use the server-only `getAgentStore()` and require `SUPABASE_SECRET_KEY` in addition to the existing agent credentials. Keep `FixtureStore` for test and eval injection, not runtime request handlers.
- The Stream 1 tool, completion, and outbound adapters use `getAgentStore()`. The dashboard still uses the placeholder phone and Capture operations. To wire in real Capture drafting, use `downloadCaptureMedia` to read the private bucket-qualified keys in `Capture.frames` and `Capture.narrationPath`. Publish the resulting waypoints with `finishCapture`, which checks that the upload has not changed and exposes the route and completed capture together.
- Verify against a migrated, disposable local Supabase stack: set the Supabase variables from `.env.example` and run `PATAA_TEST_SUPABASE=1 pnpm test`. To verify the browser flow, set the development sign-in variables for a fresh test Owner and run `PATAA_TEST_HOSTED_AUTH=1 pnpm test:e2e`.

## Environment variables

Present now: `SARVAM_API_KEY`, `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID`, `SARVAM_APP_ID`, `SARVAM_MODEL_API_KEY`.

Still needed:
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (Phase 0)
- `BINDU_DEV_EMAIL` and `BINDU_DEV_PASS` (Stream 2, step 1)
- `MAPILLARY_ACCESS_TOKEN` (Phase 0, sample data)
- `SARVAM_TOOL_SECRET` (Stream 1, step 1)
- `SARVAM_APP_VERSION` and the Vobiz `SARVAM_CONNECTION_ID` / `SARVAM_AGENT_PHONE` (Stream 1, step 5)
- `ANTHROPIC_API_KEY` (only if Claude becomes the fallback)

## Open risks

- Whether HTTP tools can receive arguments filled in by the LLM, or only the transcript. Spike 1.1 settles it.
- Latency while a reasoning model locates the Driver mid-call. The evals measure it, and a filler line covers the silence.
- Token Factory request size is capped at 10 MiB, so frames have to be downscaled or the drafting work batched.
- Mapillary coverage at the chosen location. Pick a society where Mapillary has photos.
