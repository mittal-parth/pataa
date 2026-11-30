import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PATCH, POST } from "@/app/api/dashboard/browser-call/route";
import { FixtureStore, walkFixture } from "@/lib/store/fixture";

const { getOwnerId, getDashboardStore } = vi.hoisted(() => ({
  getOwnerId: vi.fn(),
  getDashboardStore: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getOwnerId }));
vi.mock("@/lib/store/server", () => ({ getDashboardStore }));

const [place] = walkFixture.places;
const [route] = walkFixture.routes;
const signedUrl = "wss://apps.sarvam.ai/session?token=single-use";

beforeEach(() => {
  getOwnerId.mockResolvedValue(place.ownerId);
  for (const [name, value] of Object.entries({
    SARVAM_API_KEY: "workspace-only-key",
    SARVAM_ORG_ID: "org",
    SARVAM_WORKSPACE_ID: "workspace",
    SARVAM_APP_ID: "agent",
    SARVAM_APP_VERSION: "4",
    SARVAM_CONNECTION_ID: "",
    SARVAM_AGENT_PHONE: "",
  })) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("signs an owned browser route with server credentials and saves its result", async () => {
  const store = new FixtureStore(walkFixture);
  getDashboardStore.mockResolvedValue(store);
  const sign = vi.fn(async () => Response.json({ url: signedUrl, reference_id: "fixture" }));
  vi.stubGlobal("fetch", sign);

  const response = await POST(new Request("https://pataa.test/api/dashboard/browser-call", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ placeId: place.id, routeId: route.id }),
  }));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const session = await response.json();
  expect(session).toEqual({ callId: expect.any(String), url: signedUrl, openingLanguage: "Hindi" });
  expect(sign).toHaveBeenCalledExactlyOnceWith(
    new URL("https://apps.sarvam.ai/api/app-runtime/orgs/org/workspaces/workspace/apps/agent/url?interaction_type=call&version=4"),
    expect.objectContaining({ headers: { "X-API-Key": "workspace-only-key" } }),
  );
  expect(await store.getCall(session.callId)).toMatchObject({ mode: "browser", status: "dialing", routeId: route.id });

  const result = await PATCH(new Request("https://pataa.test/api/dashboard/browser-call", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callId: session.callId, interactionId: "browser-interaction", durationS: 18 }),
  }));
  expect(result.status).toBe(204);
  expect(await store.getCall(session.callId)).toMatchObject({
    status: "completed", sarvamInteractionId: "browser-interaction", durationS: 18,
  });
});

test("does not sign a browser session for another Owner's Route", async () => {
  getDashboardStore.mockResolvedValue(new FixtureStore(walkFixture));
  getOwnerId.mockResolvedValue("other-owner");
  const sign = vi.fn();
  vi.stubGlobal("fetch", sign);

  const response = await POST(new Request("https://pataa.test/api/dashboard/browser-call", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ placeId: place.id, routeId: route.id }),
  }));
  expect(response.status).toBe(404);
  expect(sign).not.toHaveBeenCalled();
});
