import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FixtureStore, walkFixture, demoCallId } from "@/lib/store/fixture";
import { handleAgentTool, handleSarvamCompletion } from "./http";
import * as location from "./locate";

const testSecret = "fixture-only-secret";
const [place] = walkFixture.places;
const [route] = walkFixture.routes;

const store = new FixtureStore(walkFixture);

beforeEach(async () => {
  vi.stubEnv("SARVAM_TOOL_SECRET", testSecret);
  vi.stubEnv("SARVAM_MODEL_API_KEY", "");
  await store.saveCall({
    id: demoCallId,
    placeId: place.id,
    routeId: route.id,
    mode: "dashboard_test",
    status: "in_progress",
    sarvamInteractionId: "test-interaction",
    createdAt: new Date().toISOString(),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Creates requests matching Sarvam's tool transport. */
function request(body: object, secret = testSecret) {
  return new Request("https://pataa.test", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("requires the shared secret and rejects unknown calls", async () => {
  const query = { call_id: demoCallId };
  const unauthorized = await handleAgentTool("start", request(query, "wrong"), store);
  const unknown = await handleAgentTool("start", request({ call_id: crypto.randomUUID() }), store);
  vi.stubEnv("SARVAM_TOOL_SECRET", "");
  const unconfigured = await handleAgentTool("start", request(query), store);
  expect([unauthorized.status, unknown.status, unconfigured.status]).toEqual([401, 404, 503]);
});

test("rejects calls once they reach one hour old", async () => {
  const call = await store.getCall(demoCallId);
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse(call!.createdAt) + 3_600_000);
  const response = await handleAgentTool("start", request({ call_id: demoCallId }), store);
  expect(response.status).toBe(404);
});

test("starts a call and gives directions from the requested Waypoint", async () => {
  const start = await handleAgentTool("start", request({ call_id: demoCallId }), store);
  expect(await start.json()).toMatchObject({ place_name: place.name, waypoint_count: route.waypoints.length });
  const directions = await handleAgentTool("get_directions", request({ call_id: demoCallId, from_position: 1 }), store);
  const response = await directions.json();
  expect(response.steps[0].distance_m).toBeGreaterThan(0);
  expect(response).toMatchObject({
    steps: [{ position: 1, label: route.waypoints[1].label, instruction: route.waypoints[1].instruction }],
    spoken: route.waypoints[1].instruction,
    next_position: 2,
  });
  const turning = await handleAgentTool("get_directions", request({ call_id: demoCallId, from_position: 2 }), store);
  expect((await turning.json()).steps[0].turn).toBe("right");
  const final = await handleAgentTool("get_directions", request({ call_id: demoCallId, from_position: 6 }), store);
  const finalStep = await final.json();
  expect(finalStep.steps[0]).not.toHaveProperty("distance_m");
  expect(finalStep.next_position).toBeNull();

  const badPosition = await handleAgentTool("get_directions", request({ call_id: demoCallId, from_position: 20 }), store);
  expect(badPosition.status).toBe(404);
  expect((await store.listToolCalls(demoCallId)).at(-1)?.output).toEqual({ error: "Waypoint not found" });
});

test("accepts a numeric Waypoint string from Sarvam without coercing other values", async () => {
  const result = await handleAgentTool("get_directions", request({ call_id: demoCallId, from_position: "3" }), store);
  expect(result.status).toBe(200);
  expect((await result.json()).steps[0]).toMatchObject({ position: 3 });
  for (const invalid of ["", "3.5", " 3 ", null, true]) {
    const response = await handleAgentTool("get_directions", request({ call_id: demoCallId, from_position: invalid }), store);
    expect(response.status).toBe(400);
  }
});

test.each(["false", "true", "FALSE", "yes", 0, null])("rejects and logs unsupported progress confirmation values (%j)", async (confirmation) => {
  const body = {
    call_id: demoCallId,
    location_state: "confirmed",
    from_position: "0",
    direction_position: "start",
    progress_confirmed: confirmation,
  };
  const response = await handleAgentTool("get_directions", request(body), store);
  const error = { error: "Invalid directions request", invalid_fields: ["progress_confirmed"] };

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual(error);
  const log = (await store.listToolCalls(demoCallId)).at(-1);
  expect(log?.input).toEqual(body);
  expect(log?.output).toEqual(error);
});

test("decodes Sarvam's connector booleans without advancing before the Driver confirms", async () => {
  const first = await handleAgentTool("get_directions", request({
    call_id: demoCallId,
    from_position: "3",
    location_state: "confirm_second",
    direction_position: "start",
    progress_confirmed: "False",
  }), store);
  expect(first.status).toBe(200);
  const gate = await first.json();
  expect(gate).toMatchObject({ steps: [{ position: 3 }], direction_position: "3" });
  expect((await store.listToolCalls(demoCallId)).at(-1)?.input).toMatchObject({ progress_confirmed: false });

  for (const [confirmation, position] of [["False", 3], ["True", 4]] as const) {
    const response = await handleAgentTool("get_directions", request({
      call_id: demoCallId, location_state: "confirmed", direction_position: gate.direction_position,
      progress_confirmed: confirmation,
    }), store);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ steps: [{ position }] });
  }
});

test("issues one direction and waits for progress confirmation before advancing", async () => {
  const ask = (from: number | undefined, last: string, confirmed: boolean) => handleAgentTool("get_directions", request({
    call_id: demoCallId,
    location_state: "confirmed",
    from_position: from,
    direction_position: last,
    progress_confirmed: confirmed,
  }), store);

  const first = await ask(3, "start", false);
  const gate = await first.json();
  expect(gate).toMatchObject({
    spoken: route.waypoints[3].instruction,
    steps: [{ position: 3 }],
    direction_position: "3",
    next_position: 4,
  });
  expect(JSON.stringify(gate)).not.toContain(route.waypoints[4].instruction);

  const premature = await ask(4, gate.direction_position, false);
  expect(await premature.json()).toEqual(gate);

  const repeated = await ask(undefined, gate.direction_position, false);
  expect(await repeated.json()).toEqual(gate);

  const next = await ask(5, gate.direction_position, true);
  expect(await next.json()).toMatchObject({
    spoken: route.waypoints[4].instruction,
    steps: [{ position: 4 }],
    direction_position: "4",
    next_position: 5,
  });
  expect((await ask(undefined, "6", true)).status).toBe(409);
  expect((await ask(undefined, "start", false)).status).toBe(400);
  const following = await ask(undefined, "4", true);
  expect((await following.json()).steps).toMatchObject([{ position: 5 }]);
});

test("returns an unconfirmed location without a model configuration and keeps the transcript out of the log", async () => {
  const response = await handleAgentTool("locate_driver", request({ call_id: demoCallId, transcript: "I see the lobby." }), store);
  expect(await response.json()).toMatchObject({ position: 0, confidence: "low" });
  expect((await store.listToolCalls(demoCallId)).at(-1)?.input).toEqual({ call_id: demoCallId, transcript_supplied: true });
});

test("ends after five location misses and blocks directions during every retry", async () => {
  let state = "locate";
  for (const next of ["retry", "retry_second", "retry_third", "retry_fourth", "end_call", "end_call"]) {
    const response = await handleAgentTool("locate_driver", request({
      call_id: demoCallId, description: "I cannot see a landmark.", location_state: state,
    }), store);
    expect(await response.json()).toMatchObject({ confidence: "low", location_state: next, next_instruction: "", direction_position: "start" });

    const directions = await handleAgentTool("get_directions", request({
      call_id: demoCallId, from_position: 0, location_state: next,
    }), store);
    expect(directions.status).toBe(409);
    state = next;
  }
});

test.each([["high", "confirmed"], ["medium", "confirm_fifth"]] as const)("can recover with %s confidence on the fifth location attempt", async (confidence, finalState) => {
  const gate = route.waypoints[3];
  const match = { position: gate.position, label: gate.label, reason: "The Driver described the gate.", next_instruction: gate.instruction };
  const locate = vi.spyOn(location, "locateDriver").mockResolvedValue({ ...match, confidence: "medium" });
  locate.mockRejectedValueOnce(new DOMException("Location lookup timed out", "TimeoutError"));
  locate.mockResolvedValueOnce({ ...match, confidence: "low" });
  let state = "confirmed";
  for (const next of ["retry", "retry_second", "confirm_third", "confirm_fourth", finalState]) {
    if (next === finalState) locate.mockResolvedValueOnce({ ...match, confidence });
    const response = await handleAgentTool("locate_driver", request({
      call_id: demoCallId, description: "I see the gate.", location_state: state,
    }), store);
    expect(await response.json()).toMatchObject({ location_state: next });
    state = next;
  }

  if (finalState === "confirm_fifth") {
    const response = await handleAgentTool("locate_driver", request({
      call_id: demoCallId, description: "No, it is a different gate.", location_state: state,
    }), store);
    expect(await response.json()).toMatchObject({ location_state: "end_call", next_instruction: "" });
  }
  expect(locate).toHaveBeenCalledTimes(5);
});

test("updates a matched fixture call on completion", async () => {
  const response = await handleSarvamCompletion(request({
    interaction_id: "test-interaction",
    status: "connected",
    duration: 14.3,
  }), store);
  expect(response.status).toBe(204);
  expect(await store.getCall(demoCallId)).toMatchObject({ status: "completed", durationS: 14.3 });
});

test("keeps edits isolated by copying fixture data across the store boundary", async () => {
  const saved = await store.getRoute(route.id);
  saved!.waypoints[0].label = "new name";
  expect(await store.getRoute(route.id)).toEqual(route);
  expect(await store.listPlaces("another-owner")).toEqual([]);
});

test("correlates unanswered calls by metadata when Sarvam did not create an interaction", async () => {
  const response = await handleSarvamCompletion(request({
    interaction_id: null,
    status: "no_answer",
    webhook_config: { metadata: { call_id: demoCallId } },
  }), store);
  expect(response.status).toBe(204);
  expect(await store.getCall(demoCallId)).toMatchObject({ status: "failed" });
});
