<p><img src="public/pataa-192.png" width="64" alt="Pataa logo"></p>

# Pataa

Pataa guides delivery drivers from a landmark to your door.

## Why we built it

- A map pin can get a Driver to your building. It may miss the right gate, lift, or door.
- Record the walk once. Pataa can then call Drivers and guide them in a language they speak using a voice agent powered by Sarvam.

## How it works

1. **Add a Place.** Set the destination pin, opening language, and delivery notes.
2. **Record a walk.** Start somewhere easy to find, like a main-road turn. Walk to your door and say what the Driver should look for. The app captures photos, location, and narration.
3. **Review the Route.** Pataa labels landmarks in the photos and matches spoken directions to them by time. Check the order and instructions, fill any gaps, then mark the Route **Ready**. If drafting is unavailable, the photos are saved in an editable draft.
4. **Guide a Driver.** Tap **Guide a driver** and enter their phone number with the country code. Pataa queues the call, and a worker on AWS dials through LiveKit and Vobiz. The worker connects the Sarvam AI voice agent when the Driver picks up.
5. **Give one direction at a time.** The Driver describes what they see. Pataa matches it to a Waypoint. The multilingual agent gives the next direction in the Driver's language. The call status appears in the Place's history.

## Mobile app

| Places | Add a Place | Record a walk | Edit a Route |
| :---: | :---: | :---: | :---: |
| <img src="docs/assets/places.jpg" width="180" alt="Saved Places on a phone"> | <img src="docs/assets/add-a-place.jpg" width="180" alt="New Place form on a phone"> | <img src="docs/assets/record-a-walk.jpg" width="180" alt="Walk recording guide on a phone"> | <img src="docs/assets/route-editor.jpg" width="180" alt="Route map and Waypoints on a phone"> |

## Data flow

![Pataa uses Sarvam AI to draft Waypoints from a recorded walk and saves the Route in Supabase. For phone calls, Pataa queues a call ID in Amazon SQS. A Lightsail worker connects the Sarvam voice agent to the Driver through LiveKit and Vobiz and reports the result to Pataa.](docs/assets/data-flow.svg)

[Editable Excalidraw diagram](docs/assets/data-flow.excalidraw)

## Stack

![Sarvam AI, Supabase, Vercel, Vobiz, Next.js, TypeScript, Tailwind CSS, and MapLibre logos](docs/assets/stack.svg)

- **Speech, Route drafting, and voice guidance** · [Sarvam AI](https://www.sarvam.ai/)
- **Sign-in and data** · Supabase
- **Hosting** · Vercel
- **Phone calls** · LiveKit and [Vobiz](https://www.vobiz.ai/)
- **Outbound call jobs** · Amazon SQS and a worker on AWS Lightsail
- **App and maps** · Next.js, TypeScript, Tailwind CSS, MapLibre

## Run locally

1. Install **Node.js 22 or newer** and **pnpm 11**.
2. From the repo root, run:

   ```sh
   pnpm install --frozen-lockfile
   cp .env.example .env.local
   ```

3. Create a Supabase project and apply the SQL files in [`supabase/migrations/`](supabase/migrations) in filename order. Create an email/password user in **Authentication → Users**.
4. In `.env.local`, set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`. Set `BINDU_DEV_EMAIL` and `BINDU_DEV_PASS` to the user's credentials.
5. Run `pnpm dev`. Open [localhost:3000](http://localhost:3000), sign in with **Sign in with email**, and choose **Open sample place** to try the Route editor.

Set `SARVAM_MODEL_API_KEY` to enable automatic drafting for new recordings. Pataa sends the narration and selected photos to Sarvam for transcription and landmark recognition.

### Set up voice calls

1. Set the Sarvam variables in `.env.local`. Use [`.env.example`](.env.example) for the names, including the model key, published agent version, Vobiz connection ID, and Vobiz caller number.
2. Set `SARVAM_CALLBACK_ORIGIN` to your public HTTPS app URL. Use that URL for the hooks and tools in [`agent/config.json`](agent/config.json), and set their bearer credential to `SARVAM_TOOL_SECRET`.

For **Guide a driver → In browser**, apply the browser guidance call migration and configure the Sarvam workspace key, organization, workspace, agent ID and committed agent version. The agent’s tool callbacks must use a Pataa instance connected to the same Supabase project. Open Pataa over HTTPS or localhost and allow microphone access. The browser uses Sarvam directly for audio.

### Try LiveKit outbound locally

1. Set `PATAA_PHONE_TRANSPORT=livekit` in `.env.development.local`. Set the LiveKit project credentials, the stored `SIP_OUTBOUND_TRUNK_ID`, and the E.164 `CIRCUIT_TEST_PHONE` in your local env file. See [`.env.example`](.env.example) for the variable names. Use a published Pataa Sarvam agent version and the same authenticated tool callbacks as the browser flow.
2. In a Python 3.12+ virtual environment, install with `python -m pip install -r agent/livekit/requirements.txt`, then run `python -B agent/livekit/worker.py` alongside `pnpm dev`. If Next uses a different port, set `PATAA_DEV_PORT` for the worker.
3. Open a Place with a Ready Route and choose **Guide a driver → By phone**. Enter the configured test phone. The worker accepts one local test at a time with a ten-minute call limit, starts the Sarvam session after the carrier reports pickup, and reports the result to Call history.
4. Check the worker logs for dialing and first-audio timings. When Sarvam emits a speech-end event, the worker times it to the first outgoing LiveKit audio frame. A separate transcript-to-audio measurement is available when only a user transcript arrives. To measure what a Driver hears, time the gap from their last spoken sound to the agent’s first audible reply on a handset recording.

### Run outbound calls on AWS

- Keep the Next.js app on Vercel. Set `PATAA_PHONE_TRANSPORT=aws`, `AWS_REGION`, `PATAA_CALL_QUEUE_URL`, `PATAA_CALL_QUEUE_ROLE_ARN`, and `PATAA_BRIDGE_SECRET` on the target deployment. Give the Vercel OIDC role only `sqs:SendMessage` on that environment's queue. Production and preview use separate queues, credentials, and bridge secrets.
- Run the worker on Ubuntu in Lightsail Mumbai with Python 3.12. Copy the files from [`agent/livekit/`](agent/livekit/) to `/opt/pataa-outbound`. Create a virtual environment there and install `requirements-aws.txt`. Install the [systemd service template](agent/livekit/pataa-outbound@.service). For production, create a `pataa-outbound-production` system user and enable `pataa-outbound@production.service`.
- Put the production worker settings in root-only `/etc/pataa-outbound-production.env`. Include the region, queue URL, LiveKit credentials, trunk ID, published Sarvam agent credentials and version, the matching bridge secret, and `PATAA_BRIDGE_ORIGIN=https://heypataa.vercel.app`. Give the worker only `sqs:ReceiveMessage` and `sqs:DeleteMessage` on its queue. A protected preview also needs `PATAA_VERCEL_PREVIEW_SHARE` for its branch alias.
- Each worker takes one call at a time. Set the SQS visibility timeout to 900 seconds and enable 20-second long polling. Jobs older than two minutes expire instead of dialing. The Owner still enters the Driver's number in **By phone** and sees the result in Call history.
- Merge through GitHub to activate the configured production environment in Vercel. Before a handset test, verify the production deployment is ready and that `/api/agent/livekit` rejects an unauthenticated request. To roll back the app, promote the previous production deployment in Vercel and stop the production worker after its active call ends.

### Checks

- `pnpm typecheck` checks types.
- `pnpm test` runs unit tests.
- `pnpm exec playwright install chromium` installs the browser for `pnpm test:e2e`.
