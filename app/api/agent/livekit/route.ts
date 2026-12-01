/** Gives the hosted worker one claim per Guidance call and accepts its final result. */
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { languageNames } from "@/lib/agent/outbound";
import { getAgentStore } from "@/lib/store/server";

const claimInput = z.object({ callId: z.uuid(), redelivered: z.boolean().optional() });
const resultInput = z.object({
  callId: z.uuid(),
  status: z.enum(["connected", "failed", "busy", "no_answer"]),
  interactionId: z.string().min(1).max(200).nullable(),
  durationS: z.number().min(0).max(660).nullish(),
});
const dialWindowMs = 120_000;
const abandonedCallMs = 14 * 60_000;

/** Checks the worker credential without comparing raw secrets. */
function authorize(request: Request) {
  const secret = process.env.PATAA_BRIDGE_SECRET;
  if (!secret || secret.length < 32) return new Response(null, { status: 503 });
  const input = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(createHash("sha256").update(input).digest(),
    createHash("sha256").update(`Bearer ${secret}`).digest())) {
    return new Response(null, { status: 401 });
  }
}

/** Claims a fresh phone call once and returns only what the worker needs to dial. */
export async function POST(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const input = claimInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });

  const { callId, redelivered } = input.data;
  const store = getAgentStore();
  const call = await store.getCall(callId);
  if (call?.mode !== "phone") return new Response(null, { status: 204 });

  const createdAt = Date.parse(call.createdAt);
  const now = Date.now();
  if (call.status === "in_progress" && redelivered && now - createdAt >= abandonedCallMs) {
    await store.transitionPhoneCall(callId, "in_progress", { status: "failed" });
  }
  if (call.status !== "dialing") return new Response(null, { status: 204 });

  const dialBy = createdAt + dialWindowMs;
  const [place, route] = await Promise.all([store.getPlace(call.placeId), store.getRoute(call.routeId)]);
  if (!place || route?.placeId !== call.placeId || route.status !== "ready" || !route.waypoints.length
    || !call.driverPhone || !/^\+[1-9]\d{7,14}$/.test(call.driverPhone) || !Number.isFinite(dialBy) || dialBy <= now) {
    await store.transitionPhoneCall(callId, "dialing", { status: "failed" });
    return new Response(null, { status: 204 });
  }
  if (!await store.transitionPhoneCall(callId, "dialing", { status: "in_progress" })) {
    return new Response(null, { status: 204 });
  }

  return Response.json({
    driverPhone: call.driverPhone,
    openingLanguage: languageNames[place.openingLanguage],
    dialBy: new Date(dialBy).toISOString(),
  }, { headers: { "Cache-Control": "no-store" } });
}

/** Records the result once and acknowledges completion retries. */
export async function PATCH(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const input = resultInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });

  const { callId, status, interactionId, durationS } = input.data;
  await getAgentStore().transitionPhoneCall(callId, "in_progress", {
    status: status === "connected" ? "completed" : "failed",
    sarvam_interaction_id: interactionId, duration_s: durationS ?? null,
  });
  return new Response(null, { status: 204 });
}
