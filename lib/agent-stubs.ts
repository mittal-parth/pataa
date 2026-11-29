/** Placeholder handlers for exercising the Phase 0 HTTP contract. */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Store } from "@/lib/store";
import type { AgentResponses, CallContext, Capture, Route, ToolCallLog } from "@/lib/types";

const callRequest = z.object({ call_id: z.uuid() });
const locateRequest = callRequest.extend({
  description: z.string().trim().min(1).max(2_000).optional(),
  transcript: z.string().trim().min(1).max(50_000).optional(),
}).refine(({ description, transcript }) => Boolean(description || transcript));

const directionsRequest = callRequest.extend({ from_position: z.int().nonnegative() });
const completion = z.object({
  interaction_id: z.string().min(1).nullable(),
  status: z.enum(["connected", "no_answer", "busy", "failed"]),
  duration: z.number().nonnegative().nullish(),
  webhook_config: z.object({ metadata: callRequest.nullish() }).nullish(),
}).refine(({ interaction_id, webhook_config }) => Boolean(interaction_id || webhook_config?.metadata));

const callLifetimeMs = 60 * 60 * 1_000;

/** Checks the shared credential without comparing raw secret strings. */
function authenticate(request: Request) {
  const secret = process.env.SARVAM_TOOL_SECRET;
  if (!secret) return Response.json({ error: "Agent tools are unconfigured" }, { status: 503 });

  const authorization = request.headers.get("authorization") ?? "";
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  const received = createHash("sha256").update(authorization).digest();
  if (!timingSafeEqual(expected, received)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
}

/** Finds the Place and Route for an active call. */
async function getCallContext(store: Store, callId: string, now: number): Promise<CallContext | undefined> {
  const call = await store.getCall(callId);
  if (!call) return;
  const age = now - Date.parse(call.createdAt);
  if (!Number.isFinite(age) || age < 0 || age >= callLifetimeMs) return;

  const [place, route] = await Promise.all([store.getPlace(call.placeId), store.getRoute(call.routeId)]);
  if (place && route?.placeId === place.id && route.waypoints.length > 0) {
    return { call, place, route };
  }
}

/** Handles requests authenticated by Sarvam and logs outcomes for known calls. */
export async function handleAgentTool(tool: ToolCallLog["tool"], request: Request, store?: Store) {
  const authError = authenticate(request);
  if (authError) return authError;

  const now = Date.now();
  const startedAt = performance.now();
  const body: unknown = await request.json().catch(() => null);
  const parsedCall = callRequest.safeParse(body);
  if (!parsedCall.success) return Response.json({ error: "Invalid call_id" }, { status: 400 });

  store ??= (await import("@/lib/store/server")).getAgentStore();
  const callId = parsedCall.data.call_id;
  const context = await getCallContext(store, callId, now);
  if (!context) return Response.json({ error: "Active call not found" }, { status: 404 });

  const { route, place } = context;
  const waypoints = [...route.waypoints].sort((first, second) => first.position - second.position);
  let input: unknown = parsedCall.data;
  let output: AgentResponses[typeof tool] | { error: string };
  let status = 200;

  switch (tool) {
    case "start":
      output = {
        place_name: place.name,
        opening_language: place.openingLanguage,
        delivery_notes: place.deliveryNotes,
        route_summary: waypoints.map((waypoint) => waypoint.label).join(" → "),
        waypoint_count: waypoints.length,
      };
      break;
    case "locate_driver": {
      const parsed = locateRequest.safeParse(body);
      if (!parsed.success) {
        output = { error: "Provide a description or transcript" };
        status = 400;
        break;
      }
      const { transcript, ...fields } = parsed.data;
      input = { ...fields, transcript_supplied: Boolean(transcript) };
      const start = waypoints[0];
      output = {
        position: start.position,
        label: start.label,
        confidence: "low",
        reason: "Fixture response for the Start",
        next_instruction: start.instruction,
      };
      break;
    }
    case "get_directions": {
      const parsed = directionsRequest.safeParse(body);
      if (!parsed.success) {
        output = { error: "Invalid from_position" };
        status = 400;
        break;
      }
      input = parsed.data;
      const index = waypoints.findIndex((waypoint) => waypoint.position === parsed.data.from_position);
      if (index < 0) {
        output = { error: "Waypoint not found" };
        status = 404;
        break;
      }
      const steps = waypoints.slice(index).map(({ position, label, instruction }) => ({ position, label, instruction }));
      output = { steps, spoken: steps.map((step) => step.instruction).join(" ") };
      break;
    }
  }

  await store.logToolCall({
    id: randomUUID(),
    callId,
    tool,
    input,
    output,
    latencyMs: Math.round(performance.now() - startedAt),
    createdAt: new Date(now).toISOString(),
  });
  return Response.json(output, { status });
}

/** Exercises the outbound completion payload against a stored call. */
export async function handleSarvamCompletion(request: Request, store?: Store) {
  const authError = authenticate(request);
  if (authError) return authError;

  const parsed = completion.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid completion payload" }, { status: 400 });

  store ??= (await import("@/lib/store/server")).getAgentStore();
  const { interaction_id: interactionId, status, duration, webhook_config: webhookConfig } = parsed.data;
  const callId = webhookConfig?.metadata?.call_id;
  const call = callId
    ? await store.getCall(callId)
    : interactionId && await store.getCallByInteractionId(interactionId);
  if (!call || (interactionId && call.sarvamInteractionId && call.sarvamInteractionId !== interactionId)) {
    return Response.json({ error: "Call not found" }, { status: 404 });
  }

  await store.saveCall({
    ...call,
    status: status === "connected" ? "completed" : "failed",
    sarvamInteractionId: interactionId ?? call.sarvamInteractionId,
    durationS: duration ?? call.durationS,
  });
  return new Response(null, { status: 204 });
}

/** Exercises the outbound call contract without contacting a phone provider. */
export async function placeCall(callId: string, driverPhone: string, store: Store) {
  const call = await store.getCall(callId);
  if (call?.mode !== "phone" || call.driverPhone !== driverPhone) {
    throw new Error("Phone call record not found");
  }
}

/** Builds editable placeholders around real capture frames until drafting is connected. */
export function draftCapture(capture: Capture, placeId: string): Route {
  return {
    id: capture.routeId,
    placeId,
    name: "Recorded walk",
    status: "draft",
    waypoints: [...capture.frames].sort((first, second) => first.tMs - second.tMs).map((frame, position) => ({
      id: randomUUID(),
      routeId: capture.routeId,
      position,
      label: position === 0 ? "Start" : `Waypoint ${position + 1}`,
      instruction: "",
      visualDescription: "",
      coords: frame.coords,
      photoPath: frame.path,
      headingDeg: frame.headingDeg,
      indoor: false,
      source: "capture",
    })),
  };
}
