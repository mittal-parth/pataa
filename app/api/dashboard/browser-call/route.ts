/** Creates scoped browser voice sessions and records their outcomes in Call history. */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { languageNames } from "@/lib/agent/outbound";
import { getOwnerId } from "@/lib/auth";
import { getDashboardStore } from "@/lib/store/server";
import type { BrowserVoiceSession } from "@/lib/types";

const startInput = z.object({ placeId: z.uuid(), routeId: z.uuid() });
const resultInput = z.object({
  callId: z.uuid(),
  interactionId: z.string().trim().min(1).max(200).optional(),
  durationS: z.number().min(0).max(3600).optional(),
});
const sessionResponse = z.object({ url: z.url({ protocol: /^wss$/, hostname: /(^|\.)sarvam\.ai$/ }) });
const voiceConfig = z.object({
  SARVAM_API_KEY: z.string().min(1),
  SARVAM_ORG_ID: z.string().min(1),
  SARVAM_WORKSPACE_ID: z.string().min(1),
  SARVAM_APP_ID: z.string().min(1),
  SARVAM_APP_VERSION: z.coerce.number().int().positive(),
});

/** Signs a session for an Owner's ready Route without exposing the workspace credential. */
export async function POST(request: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) return new Response(null, { status: 401 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const input = startInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Choose a route marked Ready." }, { status: 400 });
  const { placeId, routeId } = input.data;
  const store = await getDashboardStore();
  const [place, route] = await Promise.all([store.getPlace(placeId), store.getRoute(routeId)]);
  if (place?.ownerId !== ownerId || route?.placeId !== placeId || route.status !== "ready" || !route.waypoints.length) {
    return Response.json({ error: "Choose a route marked Ready." }, { status: 404 });
  }

  const config = voiceConfig.safeParse(process.env);
  if (!config.success) return Response.json({ error: "Browser calls are unavailable." }, { status: 503 });
  const { SARVAM_API_KEY, SARVAM_ORG_ID, SARVAM_WORKSPACE_ID, SARVAM_APP_ID, SARVAM_APP_VERSION } = config.data;
  const url = new URL(`https://apps.sarvam.ai/api/app-runtime/orgs/${encodeURIComponent(SARVAM_ORG_ID)}/workspaces/${encodeURIComponent(SARVAM_WORKSPACE_ID)}/apps/${encodeURIComponent(SARVAM_APP_ID)}/url`);
  url.searchParams.set("interaction_type", "call");
  url.searchParams.set("version", String(SARVAM_APP_VERSION));
  const callId = randomUUID();

  try {
    const response = await fetch(url, {
      headers: { "X-API-Key": SARVAM_API_KEY },
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
    });
    const session = sessionResponse.safeParse(response.ok ? await response.json() : null);
    if (!session.success) throw new Error(`Sarvam browser signing returned HTTP ${response.status}`);
    if (request.signal.aborted) return new Response(null, { status: 408 });
    await store.saveCall({ id: callId, placeId, routeId, mode: "browser", status: "dialing", createdAt: new Date().toISOString() });
    return Response.json(
      { callId, url: session.data.url, openingLanguage: languageNames[place.openingLanguage] } satisfies BrowserVoiceSession,
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Sarvam browser signing")) console.warn(error.message);
    else console.warn("Could not prepare browser guidance call", { callId });
    return Response.json({ error: "Couldn’t connect the browser call." }, { status: 502 });
  }
}

/** Updates a browser call owned by the current Owner without changing phone call records. */
export async function PATCH(request: Request) {
  if (!(await getOwnerId())) return new Response(null, { status: 401 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const result = resultInput.safeParse(await request.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  const { callId, interactionId, durationS } = result.data;
  const store = await getDashboardStore();
  const call = await store.getCall(callId);
  if (call?.mode !== "browser") return new Response(null, { status: 404 });
  if (call.status === "completed" || call.status === "failed") return new Response(null, { status: 204 });
  const connected = durationS !== undefined || Boolean(interactionId);
  await store.saveCall({
    ...call, status: connected ? "completed" : "failed",
    sarvamInteractionId: interactionId, durationS,
  });
  return new Response(null, { status: 204 });
}
