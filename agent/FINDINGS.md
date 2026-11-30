# Stream 1 Sarvam spike

The Pataa Delivery Guidance draft is version 1. Its prompt and connector settings are in [prompt.md](prompt.md) and [config.json](config.json). Tool callbacks use `https://pataa-two.vercel.app`.

## Observed on 29 November 2026

- The deployed on-start endpoint accepted the bearer credential in a direct request and returned the Diamond District Place, Hindi opening language, delivery notes, Route summary and seven Waypoints.
- Sarvam text test `20261129/d290c9d5-23:16:56-aw1c2286` sent `locate_driver` a model-generated `description` from a typed Hinglish message. The model retained the Gate 2 and security cues in a mix of Hindi and English. The API reached Vercel and returned HTTP 401 because the credential was unattached. The same test generated a short spoken acknowledgment in the trace before calling the tool. Playback and silence timing require a voice call.
- Sarvam accepted the on-start connector with mappings from top-level JSON fields to matching agent variables. A lifecycle connector does not accept a response template. The typed test left the mapped values blank. Successful mapping during a voice call is still unverified.
- In Arc, the saved bearer credential was attached to all three tools. A browser voice call connected, displayed the Hindi greeting, and ended without a Driver reply. Spoken Hinglish recognition and audio while a tool runs are still unverified.
- A dashboard chat in Arc sent a typed Hinglish Gate 2 report. The agent supplied `description`, and the authenticated tool returned the deployed stub's low-confidence West driveway result. The agent nevertheless inferred Gate 2 and offered a lobby instruction. After strengthening the prompt, the same typed test asked for another clue and withheld directions. On the second low-confidence response, it asked for a third clue instead of ending the session. The branch now returns explicit location states and refuses another lookup after the second miss. A regression test covers the state transition. The Sarvam preview retest must verify that the agent carries that state between calls and invokes its hang-up tool.
- The dashboard's direct directions test sent `3` in a format the deployed stub rejected with HTTP 400. The local handler accepts numeric strings alongside integer JSON values, with a regression test.

## Preview retest

- The branch preview matched Diamond District Gate 2 at position 3 with high confidence and returned directions beginning at that Waypoint.
- The Sarvam dashboard Chat test in Arc (interaction `20261130/d290c9d5-00:03:52-aw176f58`) reached the protected preview. The first off-Route lookup saved `location_state: retry`. The second lookup saved `location_state: end_call`, and Sarvam invoked End Conversation with a Hindi apology.
- The Arc voice test (interaction `20261130/d290c9d5-00:09:39-aw1aaf4b`) loaded the Place and Route on start. Sarvam recognized the spoken Gate 2 report, located position 3 with high confidence, returned directions, and ended the call after the Driver thanked it. The agent read several steps together. Tool wait audio was not measured separately.
- The temporary Vercel bypass used by the Sarvam draft and the separate bypass created automatically by the Vercel CLI smoke test were both revoked. The draft callbacks were restored to their original URLs and bearer authentication.

## Location and drafting

Run `pnpm eval:locate` with the Sarvam Model API credential. The initial GLM-5.3 benchmark matched **38 of 40 (95%)** against the 85% requirement. English and Kannada scored 10/10 each. Hindi and Hinglish scored 9/10 each. Both misses reached the 9.5 s timeout. Lookup p50 was 3.12 s and p95 was 9.20 s, including provider failures. [ADR 0003](../docs/adr/0003-use-flash-for-live-locating.md) records the later comparison, the switch to Flash, and the tool sequence.

The locating eval uses the fixture's mapped OpenStreetMap landmarks. Set `NOMINATIM_BASE_URL` for live queries through a Nominatim service configured for this application.

The drafting unit test reads the sample Capture with mocked Sarvam responses. The real-media `pnpm eval:draft` requires approval to send the four sample Mapillary frames and synthetic fixture narration to Sarvam. The sample audio fits the synchronous speech endpoint. Longer narration needs Sarvam's batch path before using this pipeline for unrestricted captures.

## Fast guidance checks

- Run `pnpm test:agent` for local callback tests, including one instruction per response, repeat, blocked advancement, and the five-attempt location limit. It needs no credentials.
- Run `pnpm eval:guidance` to exercise the agent prompt with typed Driver replies, a fixed fixture match and Pataa directions running in the same process. It uses the existing Sarvam Model API key. There is no deployment or browser setup.
- Use a real Sarvam voice call when changing speech recognition, audio timing or live callback wiring.

## Completing the voice spike

The three Sarvam tools use the workspace bearer credential named `SARVAM_TOOL_SECRET`. For another preview run, configure protected callback access and use **Test Agent → Voice** with a fresh call ID created by the development dashboard for the sample Route. Confirm the start-hook variables, speak a Hinglish landmark, confirm the next instruction and listen for the acknowledgment and any silence while locating. Commit the agent only after these checks.

The phone function is tested with a mocked Vobiz submission and call-completion callback. A real phone call requires a committed version, a Vobiz connection and sender number, plus the outbound settings in [.env.example](../.env.example). The instant outbound callback is scoped to the call ID using a token derived from `SARVAM_WEBHOOK_SECRET`. Authenticated agent callbacks and the outbound adapter use the Supabase store for durable call state and logs. The dashboard phone action still saves a test record without dialing.
