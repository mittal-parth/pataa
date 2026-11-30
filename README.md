<p><img src="public/pataa-192.png" width="64" alt="Pataa logo"></p>

# Pataa

Pataa guides delivery drivers from a landmark to your door.

## Why we built it

- A map pin can get a Driver to your building. It may miss the right gate, lift, or door.
- Record the walk once. Pataa can then call Drivers and guide them in a language they speak using a voice agent powered by Sarvam.

## How it works

1. **Add a Place.** Set the destination pin, opening language, and delivery notes.
2. **Record a walk.** Start somewhere easy to find, like a main-road turn. Walk to your door and say what the Driver should look for. The app captures photos, location, and narration.
3. **Review the Route.** Pataa drafts Waypoints from the walk. Check the order and instructions, then mark the Route **Ready**.
4. **Guide a Driver.** Tap **Guide a driver** and enter their phone number with the country code. The Sarvam AI voice agent calls through Vobiz.
5. **Give one direction at a time.** The Driver describes what they see. Pataa matches it to a Waypoint. The multilingual agent gives the next direction in the Driver's language. The call status appears in the Place's history.

## Mobile app

| Places | Add a Place | Record a walk | Edit a Route |
| :---: | :---: | :---: | :---: |
| <img src="docs/assets/places.jpg" width="180" alt="Saved Places on a phone"> | <img src="docs/assets/add-a-place.jpg" width="180" alt="New Place form on a phone"> | <img src="docs/assets/record-a-walk.jpg" width="180" alt="Walk recording guide on a phone"> | <img src="docs/assets/route-editor.jpg" width="180" alt="Route map and Waypoints on a phone"> |

## Data flow

![Data flow from the Owner's recorded walk through Pataa, Supabase, Sarvam AI, and Vobiz to the Driver](docs/assets/data-flow.svg)

[Editable Excalidraw diagram](docs/assets/data-flow.excalidraw)

## Stack

![Sarvam AI, Supabase, Vercel, Vobiz, Next.js, TypeScript, Tailwind CSS, and MapLibre logos](docs/assets/stack.svg)

- **Speech, Route drafting, and voice guidance** · [Sarvam AI](https://www.sarvam.ai/)
- **Sign-in and data** · Supabase
- **Hosting** · Vercel
- **Phone calls** · [Vobiz](https://www.vobiz.ai/)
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

### Set up voice calls

1. Set the Sarvam variables in `.env.local`. Use [`.env.example`](.env.example) for the names, including the model key, published agent version, Vobiz connection ID, and Vobiz caller number.
2. Set `SARVAM_CALLBACK_ORIGIN` to your public HTTPS app URL. Use that URL for the hooks and tools in [`agent/config.json`](agent/config.json), and set their bearer credential to `SARVAM_TOOL_SECRET`.

For **Guide a driver → In browser**, apply the browser guidance call migration and configure the Sarvam workspace key, organization, workspace, agent ID and committed agent version. The agent’s tool callbacks must use a Pataa instance connected to the same Supabase project. Open Pataa over HTTPS or localhost and allow microphone access. The browser uses Sarvam directly for audio. Vobiz connection settings are only needed for **By phone**.

### Checks

- `pnpm typecheck` checks types.
- `pnpm test` runs unit tests.
- `pnpm exec playwright install chromium` installs the browser for `pnpm test:e2e`.
