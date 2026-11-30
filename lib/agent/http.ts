/** Authenticated HTTP handlers for Sarvam agent tools and call completion. */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getDirections, summarizeRoute } from "./directions";
import { locateDriver, unconfirmedLocation } from "./locate";
import { completionToken } from "./outbound";
import type { Store } from "@/lib/store";
import { locationConfirmationStates, locationRetryStates, locationStates, type AgentResponses, type CallContext, type ToolCallLog } from "@/lib/types";

const callRequest = z.object({ call_id: z.uuid() });
const locationState = z.enum(locationStates).optional();
const locateRequest = callRequest.extend({
  location_state: locationState,
  description: z.string().trim().min(1).max(2_000).optional(),
  transcript: z.string().trim().min(1).max(50_000).optional(),
}).refine(({ description, transcript }) => Boolean(description || transcript));

const waypointPosition = z.int().nonnegative();
// Sarvam's dashboard sends numeric test inputs as strings.
const wirePosition = z.union([waypointPosition, z.string().regex(/^\d+$/).transform(Number).pipe(waypointPosition)]);
const directionsRequest = callRequest.extend({
  location_state: locationState,
  from_position: wirePosition.optional(),
  direction_position: z.union([z.literal("start"), wirePosition]).optional(),
  // Sarvam's HTTP connector serializes its Boolean tool arguments as these two strings.
  progress_confirmed: z.preprocess(
    (value) => value === "True" ? true : value === "False" ? false : value,
    z.boolean().optional(),
  ),
});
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
  if (!matchesSecret(authorization, `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
}

/** Compares two credentials in constant time regardless of their lengths. */
function matchesSecret(received: string, expected: string) {
  return timingSafeEqual(
    createHash("sha256").update(received).digest(),
    createHash("sha256").update(expected).digest(),
  );
}

/** Finds the Place and Route for an active Guidance call. */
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

  const { route } = context;
  let input: unknown = parsedCall.data;
  let output: AgentResponses[typeof tool] | { error: string; invalid_fields?: string[] };
  let status = 200;

  switch (tool) {
    case "start":
      output = summarizeRoute(context);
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
      const previous = fields.location_state;
      if (previous === "end_call" || previous === locationConfirmationStates.at(-1)) {
        output = { ...unconfirmedLocation(route), location_state: "end_call", direction_position: "start" };
        break;
      }

      let match;
      try {
        match = await locateDriver(route, fields.description ?? transcript!);
      } catch {
        if (previous === undefined) {
          output = { error: "Location provider unavailable" };
          status = 502;
          break;
        }
        match = unconfirmedLocation(route);
      }
      // Sarvam carries the last outcome between lookups. An ambiguous match and a miss each use one attempt.
      const attemptIndex = 1 + Math.max(
        locationRetryStates.findIndex((state) => state === previous),
        locationConfirmationStates.findIndex((state) => state === previous),
      );
      const nextState = match.confidence === "high" ? "confirmed"
        : match.confidence === "medium" ? locationConfirmationStates[attemptIndex]
          : locationRetryStates[attemptIndex] ?? "end_call";
      output = { ...match, location_state: nextState, direction_position: "start" };
      break;
    }
    case "get_directions": {
      const parsed = directionsRequest.safeParse(body);
      if (!parsed.success) {
        // Keep the original JSON values so transport changes are visible in the tool log.
        input = body;
        const fields = parsed.error.issues.flatMap(({ path }) => typeof path[0] === "string" ? [path[0]] : []);
        output = { error: "Invalid directions request", invalid_fields: [...new Set(fields)] };
        status = 400;
        break;
      }
      input = parsed.data;
      const previous = parsed.data.location_state;
      if (previous === "locate" || previous === "end_call" || locationRetryStates.some((state) => state === previous)) {
        output = { error: "Location must be confirmed before requesting directions" };
        status = 409;
        break;
      }
      const { from_position: firstPosition, direction_position: lastIssued, progress_confirmed: confirmed } = parsed.data;
      // Once guidance starts, only the saved cursor determines the next position.
      const current = typeof lastIssued === "number" ? getDirections(route.waypoints, lastIssued) : undefined;
      if (typeof lastIssued === "number" && !current) {
        output = { error: "Relocate the Driver before resuming guidance" };
        status = 409;
        break;
      }
      if (current && confirmed && current.next_position === null) {
        output = { error: "There are no more directions. Confirm the handoff and end the call" };
        status = 409;
        break;
      }
      const nextPosition = current ? current.next_position : firstPosition;
      const directions = current && !confirmed ? current
        : nextPosition == null ? undefined : getDirections(route.waypoints, nextPosition);
      if (firstPosition === undefined && !current) {
        input = body;
        output = { error: "A starting Waypoint is required" };
        status = 400;
        break;
      }
      if (!directions) {
        output = { error: "Waypoint not found" };
        status = 404;
        break;
      }
      output = { ...directions, location_state: "confirmed" };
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

/** Updates the Guidance call associated with Sarvam’s completion event. */
export async function handleSarvamCompletion(request: Request, store?: Store) {
  const token = new URL(request.url).searchParams.get("token");
  const authError = token === null ? authenticate(request) : undefined;
  if (authError) return authError;

  const parsed = completion.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid completion payload" }, { status: 400 });

  const { interaction_id: interactionId, status, duration, webhook_config: webhookConfig } = parsed.data;
  const callId = webhookConfig?.metadata?.call_id;
  if (token !== null) {
    const secret = process.env.SARVAM_WEBHOOK_SECRET;
    if (!secret || !callId || !matchesSecret(token, completionToken(callId, secret))) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
  }
  store ??= (await import("@/lib/store/server")).getAgentStore();
  const call = callId
    ? await store.getCall(callId)
    : interactionId && await store.getCallByInteractionId(interactionId);
  if (!call || (interactionId && call.sarvamInteractionId && call.sarvamInteractionId !== interactionId)) {
    return Response.json({ error: "Call not found" }, { status: 404 });
  }

  if (call.status === "completed" || call.status === "failed") return new Response(null, { status: 204 });

  await store.saveCall({
    ...call,
    status: status === "connected" ? "completed" : "failed",
    sarvamInteractionId: interactionId ?? call.sarvamInteractionId,
    durationS: duration ?? call.durationS,
  });
  return new Response(null, { status: 204 });
}
