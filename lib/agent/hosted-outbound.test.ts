import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FixtureStore, walkFixture } from "@/lib/store/fixture";
import type { GuidanceCall } from "@/lib/types";
import { PATCH, POST } from "@/app/api/agent/livekit/route";

const { getAgentStore } = vi.hoisted(() => ({ getAgentStore: vi.fn() }));
vi.mock("@/lib/store/server", () => ({ getAgentStore }));

const secret = "fixture-worker-secret-at-least-32-characters";
const callId = "a61db773-92aa-4f2d-8303-892993df1cd4";
const [route] = walkFixture.routes;
let store: FixtureStore;
let current: GuidanceCall;

beforeEach(async () => {
  vi.stubEnv("PATAA_BRIDGE_SECRET", secret);
  store = new FixtureStore(walkFixture);
  current = {
    id: callId, placeId: route.placeId, routeId: route.id, mode: "phone", status: "dialing",
    createdAt: new Date().toISOString(), driverPhone: "+919876543210",
  };
  await store.saveCall(current);
  getAgentStore.mockReturnValue(Object.assign(store, {
    transitionPhoneCall: vi.fn(async (_id, expected, patch) => {
      if (current.status !== expected) return false;
      current = { ...current, status: patch.status, sarvamInteractionId: patch.sarvam_interaction_id };
      await store.saveCall(current);
      return true;
    }),
  }));
});

afterEach(() => vi.unstubAllEnvs());

/** Builds a worker request without passing through the external queue. */
function request(body: Record<string, unknown>, auth = secret, method = "POST") {
  return new Request("https://pataa.example/api/agent/livekit", {
    method, headers: { Authorization: `Bearer ${auth}` }, body: JSON.stringify({ callId, ...body }),
  });
}

test("returns the saved Driver number to one worker and records its outcome once", async () => {
  expect((await POST(request({}, "incorrect"))).status).toBe(401);
  const claims = await Promise.all([POST(request({})), POST(request({}))]);
  expect(claims.map(({ status }) => status).sort()).toEqual([200, 204]);
  expect(await claims.find(({ status }) => status === 200)!.json()).toEqual({
    driverPhone: "+919876543210", openingLanguage: "Hindi", dialBy: expect.any(String),
  });
  const completion = { status: "connected", interactionId: "sarvam-livekit-interaction", durationS: 80 };
  expect((await PATCH(request(completion, secret, "PATCH"))).status).toBe(204);
  expect((await PATCH(request({ status: "failed", interactionId: null }, secret, "PATCH"))).status).toBe(204);
  expect(current).toMatchObject({ status: "completed", sarvamInteractionId: "sarvam-livekit-interaction" });
});

test("expires a queued request before the worker can dial", async () => {
  current.createdAt = new Date(Date.now() - 121_000).toISOString();
  await store.saveCall(current);
  expect((await POST(request({}))).status).toBe(204);
  expect(current.status).toBe("failed");
});
