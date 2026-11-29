# Stream 1 Sarvam spike

The Pataa Delivery Guidance draft is version 1. Its prompt and connector settings are in [prompt.md](prompt.md) and [config.json](config.json). Tool callbacks use `https://pataa-two.vercel.app`.

## Observed on 29 November 2026

- The deployed on-start endpoint accepted the bearer credential in a direct request and returned the Diamond District Place, Hindi opening language, delivery notes, Route summary and seven Waypoints.
- Sarvam text test `20261129/d290c9d5-23:16:56-aw1c2286` sent `locate_driver` a model-generated `description` from a typed Hinglish message. The model retained the Gate 2 and security cues in a mix of Hindi and English. The API reached Vercel and returned HTTP 401 because the credential was unattached. The same test generated a short spoken acknowledgment in the trace before calling the tool. Playback and silence timing require a voice call.
- Sarvam accepted the on-start connector with mappings from top-level JSON fields to matching agent variables. A lifecycle connector does not accept a response template. The typed test left the mapped values blank. Successful mapping during a voice call is still unverified.
- In Arc, the saved bearer credential was attached to all three tools. A browser voice call connected, displayed the Hindi greeting, and ended without a Driver reply. Spoken Hinglish recognition and audio while a tool runs are still unverified.
- A dashboard chat in Arc sent a typed Hinglish Gate 2 report. The agent supplied `description`, and the authenticated tool returned the deployed stub's low-confidence West driveway result. The agent nevertheless inferred Gate 2 and offered a lobby instruction. After strengthening the prompt, the same typed test asked for another clue and withheld directions. On the second low-confidence response, it asked for a third clue instead of ending the session. The branch now returns explicit location states and refuses another lookup after the second miss. A regression test covers the state transition. The Sarvam preview retest must verify that the agent carries that state between calls and invokes its hang-up tool.
- The dashboard's direct directions test sent `3` in a format the deployed stub rejected with HTTP 400. The local handler accepts numeric strings alongside integer JSON values, with a regression test.

## Location and drafting

Run `pnpm eval:locate` with the Sarvam Model API credential. GLM-5.3 matched **38 of 40 (95%)** against the 85% requirement. English and Kannada scored 10/10 each. Hindi and Hinglish scored 9/10 each. Both misses were requests that reached the 9.5 s timeout. End-to-end p50 was 3.12 s and p95 was 9.20 s, including provider failures. Claude was not needed for the accuracy threshold.

The locating eval uses the fixture's mapped OpenStreetMap landmarks. Set `NOMINATIM_BASE_URL` for live queries through a Nominatim service configured for this application.

The drafting unit test reads the sample Capture with mocked Sarvam responses. The real-media `pnpm eval:draft` requires approval to send the four sample Mapillary frames and synthetic fixture narration to Sarvam. The sample audio fits the synchronous speech endpoint. Longer narration needs Sarvam's batch path before using this pipeline for unrestricted captures.

## Completing the voice spike

The three Sarvam tools use the workspace bearer credential named `SARVAM_TOOL_SECRET`. After deploying the pipeline with `SARVAM_MODEL_API_KEY`, use **Test Agent → Voice** with the sample call ID in [config.json](config.json). Confirm the start-hook variables, speak a Hinglish landmark, confirm the next instruction and listen for the acknowledgment and any silence while locating. Commit the agent only after these checks.

The phone function is tested with a mocked Vobiz submission and call-completion callback. A real phone call requires a committed version, a Vobiz connection and sender number, plus the outbound settings in [.env.example](../.env.example). The instant outbound callback is scoped to the call ID using a token derived from `SARVAM_WEBHOOK_SECRET`. The fixture store is process-local, so durable outbound call state and logs require the Phase 2 store.
