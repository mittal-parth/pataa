import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FixtureStore, walkFixture, demoCallId } from "@/lib/store/fixture";
import { handleAgentTool, handleSarvamCompletion } from "./http";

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
  expect(response.steps[1].turn).toBe("right");
  expect(response.steps.at(-1)).not.toHaveProperty("distance_m");
  expect(response).toMatchObject({
    steps: route.waypoints.slice(1).map(({ position, label, instruction }) => ({ position, label, instruction })),
  });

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

test("returns an unconfirmed location without a model configuration and keeps the transcript out of the log", async () => {
  const response = await handleAgentTool("locate_driver", request({ call_id: demoCallId, transcript: "I see the lobby." }), store);
  expect(await response.json()).toMatchObject({ position: 0, confidence: "low" });
  expect((await store.listToolCalls(demoCallId)).at(-1)?.input).toEqual({ call_id: demoCallId, transcript_supplied: true });
});

test("ends location attempts after two misses and blocks directions from an unconfirmed position", async () => {
  const locate = (state: string) => handleAgentTool("locate_driver", request({
    call_id: demoCallId, description: "I cannot see a landmark.", location_state: state,
  }), store);
  const first = await locate("locate");
  expect(await first.json()).toMatchObject({ confidence: "low", location_state: "retry", next_instruction: "" });
  const second = await locate("retry");
  expect(await second.json()).toMatchObject({ confidence: "low", location_state: "end_call", next_instruction: "" });
  const third = await locate("end_call");
  expect(await third.json()).toMatchObject({ confidence: "low", location_state: "end_call", next_instruction: "" });
  const directions = await handleAgentTool("get_directions", request({
    call_id: demoCallId, from_position: 0, location_state: "end_call",
  }), store);
  expect(directions.status).toBe(409);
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
