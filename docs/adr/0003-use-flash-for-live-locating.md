# Use Flash for live Locating

During a Guidance call, Pataa has to map the Driver’s description to a saved Waypoint quickly and ask for confirmation when the evidence is ambiguous. We use `glm5.3-flash` on Sarvam Token Factory for that decision because it reduced lookup latency and kept both ambiguous clues in our eval from becoming high-confidence matches. Sarvam owns the dialogue and speech, and Pataa’s `getDirections()` returns one saved instruction at a time.

This builds on [ADR 0001](0001-one-shared-sarvam-agent.md) and [ADR 0002](0002-locate-drivers-by-conversation.md). The model choice lives in [`lib/agent/models.ts`](../../lib/agent/models.ts). The existing confirmation rules, five-attempt limit, and 9.5-second model timeout stay in place.

## Evidence from 30 November 2026

We compared 53 text clues on the Diamond District sample Route. The set included the 40 [original cases](../../evals/locate-cases.json), three Tamil and three Telugu Waypoint cases, five off-Route cases, and two ambiguous gate clues. Latency includes the hosted lookup request and any model timeout. It excludes the database, dialogue model, and speech pipeline. We disabled network landmark search for the run.

| Token Factory model | Correct Waypoint matches | p50 / p95 | Decision notes |
| --- | ---: | ---: | --- |
| GLM-5.3 | 41/46 | 3.25 s / 9.50 s | Six timeouts across all cases |
| GLM-5.3 Flash | 45/46 | 0.98 s / 2.80 s | No timeouts, both ambiguous clues stayed below high confidence |
| Gemma 4 | 46/46 | 0.43 s / 0.67 s | One vague black-gate clue produced a high-confidence match |
| Sarvam Prism | 38/46 top choices, 32/46 accepted | 0.12 s / 0.21 s | No wrong match passed the filter in this sample |

All three chat models rejected the five off-Route clues. The Gemma mistake matters because a high-confidence response skips the landmark confirmation question. Prism scored each saved Waypoint plus an `unknown` option using the [Decisions API](https://docs.sarvam.ai/api/token-factory/decisions-api). We accepted a Waypoint when its probability reached 0.90 and led the runner-up by at least 0.20. The results support testing Prism as a first pass with Flash for the remaining cases. This benchmark covers a single Route.

After making Flash the default, the regular `pnpm eval:locate` suite passed all 40 original cases at 1.05 s p50 and 2.20 s p95.

## Gate 2 sequence

```mermaid
sequenceDiagram
    actor D as Driver
    participant V as Sarvam voice runtime
    participant A as Sarvam dialogue agent
    participant C as Sarvam HTTP connector
    participant P as Pataa API
    participant S as Supabase
    participant M as Token Factory

    Note over A,P: pataa_start has loaded the Route summary for the call_id
    D->>V: I am at Gate 2
    V->>A: Speech-to-text transcript
    A->>C: locate_driver(description)
    C->>P: POST /api/agent/locate (call_id, description, location_state)
    P->>P: handleAgentTool("locate_driver") authenticates and calls getCallContext()
    P->>S: getCall(call_id), getPlace(placeId), getRoute(routeId)
    S-->>P: Place and saved Route
    P->>P: locateDriver(route, description)
    P->>M: generateText() using glm5.3-flash with clue and Waypoints
    M-->>P: Position, confidence, reason
    P-->>C: Position 3 and location state, for this example
    C-->>A: Return the result and save location_state and direction_position
    opt Medium-confidence match
        A->>V: Ask whether the Driver is at the Gate 2 landmark
        V->>D: Speak the confirmation question
        D->>V: Yes, I am at the gate
        V->>A: Speech-to-text confirmation
    end
    alt High confidence or Driver confirms the landmark
        A->>C: get_directions(from_position = 3, progress_confirmed = false)
        C->>P: POST /api/agent/directions with call_id and saved state
        P->>P: handleAgentTool("get_directions") authenticates and calls getCallContext()
        P->>S: Reload the saved Route for this call
        S-->>P: Route and Waypoints
        P->>P: getDirections(route.waypoints, 3)
        P-->>C: Saved security instruction, next_position = 4
        C-->>A: Return current instruction and save direction_position = "3"
        A->>V: Ask the Driver to check in with security and confirm completion
        V->>D: Text-to-speech audio
    else Location remains unconfirmed
        A->>V: Ask for a clearer clue, or close when attempts run out
        V->>D: Text-to-speech audio
    end
```
