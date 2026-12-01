# Pataa data flow debrief

## Answers to rehearse first

**What happens when the Owner records a walk?** The browser samples camera stills, records one narration track, and attaches elapsed time, GPS, and compass heading to frames when available. Pataa saves the media in private Supabase Storage and registers each object and its metadata in Postgres. On Stop, Sarvam transcribes the narration and describes the selected photos. Pataa matches complete outdoor directions to photos by time, adds text-only indoor steps, and saves a Draft Route for the Owner to review.

**What happens when the Owner calls a Driver?** Pataa records a Guidance call and queues its ID. The Lightsail worker claims it and dials via LiveKit SIP and Vobiz. After pickup, the worker opens a Sarvam voice session and relays audio both ways. During the conversation, Sarvam makes authenticated HTTP requests to Pataa. Pataa loads the saved Route, matches the Driver’s clue to a Waypoint, and returns one saved instruction at a time.

**Why keep GPS if the Driver just talks?** Saved coordinates put Waypoints on the Owner’s map and give Pataa geographic context for outdoor landmark searches. The backend can also calculate straight-line distance and approximate turns. The current voice connector exposes the saved instruction and the next position. The Driver supplies a verbal clue, so indoors a floor number, sign, or visual detail can identify a Waypoint even when coordinates are absent.

**What if the Driver says “I can see the blue gate across the road”?** The gate is a clue, and “across the road” matters. The locating prompt asks the model to distinguish seeing a landmark from standing at it. With a plausible match, the agent asks for confirmation before giving a direction. With insufficient evidence, it asks for a different clue.

**What reaches the voice agent?** The start hook loads the Place name, opening language, delivery notes, Route labels, and Waypoint count. For locating, Pataa sends the clue and saved Waypoint evidence to a separate Sarvam model request. The voice agent gets the match and confidence through its tool connector, then requests the saved instruction through another tool. The original photos and narration stay on the Capture side of the workflow.

## 1. Walk recording, upload, and Route review

The starting point is a signed-in Owner with a saved Place. The sequence ends when the reviewed Route is Ready for a Guidance call.

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner
    participant B as Phone browser
    participant D as Phone sensors
    participant P as Next.js on Vercel
    participant A as Supabase Auth
    participant DB as Supabase Postgres
    participant S as Private Supabase Storage
    participant ST as Sarvam Saaras
    participant BS as Sarvam batch file storage
    participant M as Sarvam Token Factory

    O->>B: Open Place and tap Start recording
    B->>D: Request camera and microphone
    D-->>B: Camera preview and microphone stream
    B->>P: POST /api/dashboard/capture with placeId and session cookie
    P->>A: Verify Owner session claims
    P->>DB: Verify Place ownership using the Owner session
    P->>DB: store_begin_capture reserves a hidden Route and creates an uploading Capture
    P-->>B: 201 with captureId
    B->>D: Start audio recording and listen for available GPS and compass

    loop Sample stills and upload while walking
        D-->>B: Camera frame and latest available sensor readings
        B->>B: Create JPEG with elapsed milliseconds and optional GPS and heading
        B->>P: PUT /api/dashboard/capture/{id}?file={slot}
        P->>DB: Verify access and check Capture state and existing slot
        alt New valid slot
            P->>S: Upload JPEG to private frames bucket
            S-->>P: Successful object write
            P->>DB: store_record_capture_media registers key and frame metadata
        else Slot already registered
            P->>P: Keep the accepted object for that slot
        end
        P-->>B: 204 and update upload progress
    end

    O->>B: Tap Stop recording
    B->>B: Try final still, stop sensors, and wait for frame queue and audio
    B->>P: PUT /api/dashboard/capture/{id}?file=narration
    P->>DB: Verify access and uploading state
    P->>S: Store audio in the private narration bucket
    P->>DB: Register narration object key
    P-->>B: 204
    B->>P: PATCH /api/dashboard/capture/{id}
    P->>DB: Load Capture and verify frames and narration exist

    alt Automatic drafting succeeds
        P->>S: Download narration object
        S-->>P: Audio bytes and media type
        alt Short recording
            P->>ST: POST audio to synchronous speech-to-text
            ST-->>P: Words with timestamps
        else Longer recording
            P->>ST: Create batch job and request signed upload link
            ST-->>P: Job ID and signed upload link
            P->>BS: PUT narration to signed link
            P->>ST: Start job, poll status, and request signed result link
            ST-->>P: Signed transcript download link
            P->>BS: GET transcript JSON from signed link
            BS-->>P: Words with timestamps on original timeline
        end
        P->>M: Send timed words and last usable GPS timestamp
        M-->>P: Complete outdoor cues, indoor boundary, and indoor steps
        P->>P: Join each outdoor cue to the eligible frame nearest its spoken anchor
        loop Selected frames in small batches
            P->>S: Download stills from private frames bucket
            S-->>P: Image bytes
            P->>M: Describe indexed photos with GLM-5.3 Flash
            M-->>P: Landmark label and visual description per photo
        end
        P->>P: Assemble ordered outdoor and text-only indoor Waypoints
    else Drafting fails or yields no Waypoints
        P->>P: Build a manual draft from captured photos
    end

    P->>DB: store_finish_capture checks inputs and publishes draft and Waypoints atomically
    P-->>B: Route editor path
    B->>P: Open Route editor
    P->>DB: Read Place and saved Route with Waypoints
    P-->>B: Render labels, instructions, and map pins for available coordinates
    B->>P: GET capture media for visible Waypoint photos
    P->>DB: Verify Owner access and resolve photo key
    P->>S: Download requested image
    S-->>P: JPEG bytes
    P-->>B: Return private JPEG
    O->>B: Review, edit, and select Ready
    B->>P: Save Route server action with ordered Waypoints
    P->>DB: Validate readiness and atomically save Route and Waypoint edits
    P-->>B: Route saved
```

### What gets stored and why?

- **Supabase Storage** holds the original JPEGs and narration. The browser limits a walk to four minutes or 120 frames and queues one upload per still.
- **Postgres Capture** holds the status, Route ID, narration key, and frame entries with object keys, `tMs`, and optional GPS and heading. The finish flow uses the timed transcript during drafting and saves the resulting Waypoint text. The schema can store a transcript, and the current finish flow leaves that field unset.
- **Postgres Route and Waypoints** hold the reusable instructions. An outdoor Waypoint can have a label, visual description, instruction, photo key, coordinates, and heading. A generated indoor Waypoint can be text-only. Photos without a nearby direction can have blank instructions. Every Waypoint needs a label and instruction for the Route to be saved as Ready.
- **Timestamp alignment.** Frame time and transcript word time are both offsets from recording start. If the Owner says “blue gate” at 7.2 seconds, eligible photos at 6 and 8 seconds make the 8-second photo the closer match. The whole written instruction follows the anchor word. A separate vision request supplies the photo label and visual description.
- **Retries and privacy.** Each media slot registers one accepted object. Finish checks that the uploaded metadata still matches before publishing. A repeated finish on a drafted Capture returns the editor path. Cancelling an unfinished Capture releases its objects for cleanup. Dashboard access uses the Owner’s session and Supabase row-level security. Pataa sends the narration and selected images to Sarvam from the server.
- **Longer recordings.** Saaras synchronous speech-to-text accepts up to 30 seconds. Pataa selects batch when the last frame timestamp reaches 28 seconds and can switch to batch if the synchronous API rejects the clip for length. The batch result keeps timestamps on the same audio timeline.

Sources. [Browser Capture](../components/dashboard/capture-walk.tsx) · [Start API](../app/api/dashboard/capture/route.ts) · [Capture API](../app/api/dashboard/capture/%5BcaptureId%5D/route.ts) · [Private media helpers](../lib/capture-upload.ts) · [Database transactions](../supabase/migrations/20261130000000_phase_two_store.sql) · [Drafting](../lib/agent/draft.ts) · [Transcription](../lib/agent/transcription.ts) · [Save Route](../app/%28dashboard%29/actions.ts) · [Saaras API limits](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/which-api-to-use)

## 2. Outbound Guidance call, tool requests, and completion

This is the hosted **By phone** path using the AWS transport. The Sarvam voice runtime, dialogue agent, and HTTP connector are shown separately to make the audio and tool paths visible.

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner dashboard
    participant P as Pataa API on Vercel
    participant DB as Supabase Postgres
    participant Q as Amazon SQS
    participant W as Lightsail Python worker
    participant L as LiveKit room and SIP
    participant V as Vobiz and phone network
    actor D as Driver phone
    participant R as Sarvam voice runtime
    participant A as Sarvam dialogue agent
    participant C as Sarvam HTTP connector
    participant M as Sarvam Token Factory
    participant N as Nominatim

    O->>P: Guide a driver by phone with routeId and Driver number
    P->>DB: Check Place ownership and that the Route is Ready and nonempty
    P->>DB: Save Guidance call as created, then dialing
    P->>Q: Send message containing only callId
    P-->>O: Call requested
    W->>Q: Long-poll for job
    Q-->>W: callId and receive count
    W->>P: POST /api/agent/livekit with callId and bridge bearer credential
    P->>DB: Load call, Place and Route, then claim dialing to in_progress
    P-->>W: Driver number, opening language and dial deadline
    Note over P,W: Stale or duplicate jobs can return 204 without dialing

    W->>L: Join per-call room and publish return audio track
    W->>L: Create SIP participant using outbound trunk and Driver number
    L->>V: Place outbound SIP call
    V->>D: Ring handset
    alt Driver answers
        D-->>V: Pickup
        V-->>L: Carrier answer
        L-->>W: SIP participant answered and phone audio track subscribed
        W->>R: Start published voice version with call_id and opening language
        R->>C: Run pataa_start automatically
        C->>P: POST /api/agent/start with call_id and tool bearer credential
        P->>DB: Read Guidance call, then linked Place and Route with Waypoints
        P->>DB: Write tool call log
        P-->>C: Place, language, notes, Route summary and Waypoint count
        C-->>A: Save startup data into session variables

        A->>R: Greet, verify this is the Driver, and ask for a visible clue
        R-->>W: Synthesized audio
        W-->>L: Publish audio to room
        L-->>V: Return audio over SIP
        V-->>D: Play reply

        loop Until a Waypoint is confirmed or locating ends
            D->>V: Speak landmark or sign clue
            V->>L: Driver audio over SIP
            L->>W: Phone audio track
            W->>R: Stream PCM through the Sarvam voice SDK
            R->>A: Transcribed Driver speech
            A->>C: locate_driver with latest description
            C->>P: POST /api/agent/locate with call_id, clue and location_state
            P->>DB: Reload linked call, Place and Route from Postgres
            P->>M: Send clue and saved Waypoint evidence to GLM-5.3 Flash
            opt Named place lookup requested and configured
                M-->>P: Request the backend lookup_landmark tool
                P->>N: Search the name within bounds around outdoor Waypoints
                N-->>P: Candidate landmark coordinates
                P->>M: Return candidates and their distances to Waypoints
            end
            M-->>P: Proposed position, confidence and reason
            P->>DB: Write tool call log
            P-->>C: Position, label, confidence, location_state and reset direction cursor
            C-->>A: Show match and save returned session state
            alt Medium confidence
                A->>R: Ask if the Driver is at the named Waypoint
                R-->>D: Play question via worker, LiveKit and Vobiz
                D->>R: Answer via Vobiz, LiveKit and worker
                R->>A: If yes, use the proposed position for directions
            else Low confidence with attempts left
                A->>R: Ask for a different visible detail
                R-->>D: Play question via worker, LiveKit and Vobiz
            end
        end

        alt Waypoint confirmed
            loop One instruction at a time until handoff, relocation, or stop
                A->>C: get_directions with initial position or progress confirmation
                C->>P: POST /api/agent/directions with call_id and saved session state
                P->>DB: Reload linked call, Place and Route with Waypoints
                P->>P: Select first instruction, repeat current, or advance by one
                P->>DB: Write tool call log
                P-->>C: Current instruction, next position and updated direction cursor
                C-->>A: Expose instruction and save cursor and location state
                A->>R: Say instruction in Driver language and wait
                R-->>W: Synthesized audio
                W-->>L: Publish audio
                L-->>V: Return audio over SIP
                V-->>D: Play instruction
                D->>R: Reply audio via Vobiz, LiveKit and worker
                R->>A: Transcribe reply for progress or relocation decision
                Note over A,C: An unexpected current landmark returns to locating before directions resume
            end
        else Attempts exhausted
            A->>A: Prepare a short closing message
        end

        opt Agent ends the call after handoff, stop, or failed locating
            A->>R: Invoke Sarvam built-in end_interaction
            R-->>W: Interaction-end event and any closing audio
        end
        W->>L: Disconnect and clean up room
    else Busy, no answer, or dial failure
        L-->>W: Return carrier or bridge outcome
        W->>L: Clean up room
    end

    W->>P: PATCH /api/agent/livekit with outcome, interaction ID and duration
    P->>DB: Transition in_progress to completed or failed
    P-->>W: 204 acknowledges result
    W->>Q: Delete acknowledged job
    O->>P: Refresh Place Call history
    P->>DB: Read Guidance calls for this Place under Owner session
    P-->>O: Show saved status and Sarvam interaction link when available
```

### Details that come up in a debrief

- **Queue and database.** SQS carries only the Pataa call ID. Supabase holds the Driver’s number, Place ID, Route ID, status, and timestamps. The worker fetches the data it needs to dial from the authenticated bridge endpoint. Claiming changes status to `in_progress` before the carrier answers. The dial deadline is two minutes after call creation.
- **Audio and tool calls.** The worker relays Driver audio Vobiz → LiveKit → Python → Sarvam. Replies reverse that path. Sarvam handles voice transcription, dialogue, and synthesis. The HTTP connector sends tool requests directly to Pataa over HTTPS. The worker handles audio and reports the outcome.
- **Call history.** The dashboard fetches current call rows from Pataa when history is open or the app returns to the foreground. While the open panel is visible, it polls every five seconds after each response.
- **Two identifiers.** Pataa creates the call ID before dialing and passes it as a Sarvam session variable. It scopes all Route lookups. Sarvam issues its own interaction ID when the voice session connects. Pataa stores that ID with the outcome for Call history.
- **Handoff and call status.** The prompt asks the Driver to confirm the handoff before hanging up. The worker reports a technical outcome. A call can show `completed` when reply audio played and the Driver hung up, even if the Driver never confirmed delivery.
- **Other call modes.** In **In browser**, Pataa creates a Guidance call and obtains a signed Sarvam session URL. The browser streams audio directly to Sarvam and reports its result to the dashboard browser-call API. It uses the same guidance tools. The alternate direct Sarvam outbound transport reports completion through the Sarvam webhook.

Sources. [Dashboard call action](../app/%28dashboard%29/actions.ts) · [SQS dispatch](../lib/agent/outbound.ts) · [AWS worker](../agent/livekit/hosted.py) · [LiveKit audio bridge](../agent/livekit/worker.py) · [Claim and completion API](../app/api/agent/livekit/route.ts) · [Call history API](../app/api/dashboard/places/%5BplaceId%5D/calls/route.ts) · [Browser call API](../app/api/dashboard/browser-call/route.ts)

## 3. Sarvam voice-agent tools

Three configured HTTP connectors call Pataa. The voice agent also invokes Sarvam’s built-in tool to close a session.

### `pataa_start` · Load call context

- Runs automatically on voice session start using `POST /api/agent/start` with the injected `call_id`.
- Pataa finds the Guidance call in Supabase, then loads the linked Place and Route with its Waypoints.
- Sarvam saves `place_name`, `opening_language`, `delivery_notes`, `route_summary`, and `waypoint_count` to session variables. The summary is a list of Waypoint labels in Route order. The agent requests actual directions separately.

### `locate_driver` · Match a verbal clue to a Waypoint

- Runs after the Driver gives a substantive location clue. During guidance, a report that the Driver is already at an unexpected landmark takes priority over the pending step. The agent re-locates them and resumes from the confirmed Waypoint. If they only say they can see the landmark, the agent asks where they are standing.
- Sarvam sends `POST /api/agent/locate` with `call_id`, the dialogue model’s Driver `description`, and the current `location_state`.
- Pataa reloads the saved Route. The GLM-5.3 Flash request uses Waypoint order, labels, visual descriptions, instructions, indoor flags, and optional coordinates. With outdoor coordinates and Nominatim configured, the **locating model** can invoke Pataa’s internal `lookup_landmark` tool for a named place. The voice agent has its own set of tools.
- The response exposes position, label, confidence, and a location state. High confidence confirms the location. Medium confidence prompts a confirmation question. Low confidence prompts a new clue until attempts run out. Sarvam saves `location_state` and resets the direction cursor to `start`. The prompt and state flow allow up to five attempts.

### `get_directions` · Return or advance one saved instruction

- Runs once the Waypoint is confirmed, and again when the agent requests a repeat or advance.
- Sarvam sends `POST /api/agent/directions` with `call_id`, `location_state`, `direction_position`, and the model-supplied `progress_confirmed`. The first call also sends `from_position` and sets `progress_confirmed` to false. Later calls carry the saved direction cursor.
- Pataa reloads the Route and selects a step in TypeScript. It can return the current instruction again while progress is unconfirmed. Explicit confirmation lets it advance by one position. The backend can calculate distance and approximate turns for outdoor pairs, and the connector exposes `spoken` and `next_position`.
- Sarvam saves the returned cursor and location state, says the instruction in the Driver’s language, and waits. “I’ll do it” means wait. “I’ve passed security” can confirm progress. A null next position signals the final instruction and the agent waits for handoff confirmation.

### `end_interaction` · Close the voice session

- The dialogue agent uses Sarvam’s built-in hang-up tool after handoff, when the Driver asks to stop, or when guidance cannot continue.
- It closes the interaction within Sarvam. For the AWS phone path, the worker receives the interaction-end event, cleans up the LiveKit room, and reports the result through the bridge API.

### What happens on every Pataa tool request?

1. **Sarvam builds the HTTP request.** The startup hook runs automatically. For locate and directions, the dialogue model chooses the tool and fills conversational inputs. The connector injects existing session variables and posts JSON with a shared bearer credential to the configured Pataa URL.
2. **Pataa scopes the lookup.** Its common handler validates the bearer and the UUID before using the privileged server store. It requires a known call less than one hour old with a linked Place and nonempty Route. The data path is `call_id → guidance_calls → place_id and route_id → Place and ordered Waypoints`.
3. **Pataa computes and logs.** Start summarizes saved data. Locating asks the separate model to interpret the clue. Directions selects a saved step in code. For handled requests with a valid call context, Pataa writes the tool name, input, output and latency to `tool_call_logs`.
4. **Sarvam applies the response.** The connector renders selected fields for the dialogue agent and maps other fields into session variables. The saved variables travel on the next request. The Route itself is read again from Supabase for each tool request.

Sources. [Connector configuration](../agent/config.json) · [Dialogue prompt](../agent/prompt.md) · [Common tool handler](../lib/agent/http.ts) · [Supabase queries](../lib/store/supabase.ts) · [Store credentials](../lib/store/server.ts) · [Locating and nested lookup](../lib/agent/locate.ts) · [Directions logic](../lib/agent/directions.ts)
