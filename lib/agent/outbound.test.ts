import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startCall } from "@/app/(dashboard)/actions";
import { FixtureStore, walkFixture } from "@/lib/store/fixture";
import { handleSarvamCompletion } from "./http";
import { placeCall } from "./outbound";

const { getDashboardStore } = vi.hoisted(() => ({ getDashboardStore: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/dashboard", async () => {
  const { z } = await import("zod");
  return { coordinates: z.unknown(), requirePlace: vi.fn() };
});
vi.mock("@/lib/store/server", () => ({ getDashboardStore }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  for (const [name, value] of Object.entries({
    SARVAM_API_KEY: "fixture-key",
    SARVAM_ORG_ID: "fixture-org",
    SARVAM_WORKSPACE_ID: "fixture-workspace",
    SARVAM_APP_ID: "fixture-app",
    SARVAM_APP_VERSION: "2",
    SARVAM_CONNECTION_ID: "fixture-connection",
    SARVAM_AGENT_PHONE: "+12025550101",
    SARVAM_CALLBACK_ORIGIN: "https://pataa.test",
    SARVAM_WEBHOOK_SECRET: "fixture-webhook-secret-at-least-32-characters",
  })) vi.stubEnv(name, value);
});

test("Start call sends the entered destination and the configured caller to Sarvam", async () => {
  const [route] = walkFixture.routes;
  const store = new FixtureStore(walkFixture);
  getDashboardStore.mockResolvedValue(store);
  const submit = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ attempt_id: "sarvam-attempt" }));
  vi.stubGlobal("fetch", submit);
  const form = new FormData();
  form.set("routeId", route.id);
  form.set("driverPhone", "+1 (202) 555-0102");

  expect(await startCall(route.placeId, "phone", {}, form)).toEqual({
    message: "Call requested. Check Call history for the outcome.",
  });
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    "https://apps.sarvam.ai/api/outbounds/v1/orgs/fixture-org/workspaces/fixture-workspace/outbounds",
    expect.objectContaining({ method: "POST" }),
  );
  const [call] = await store.listCalls(route.placeId);
  expect(call).toMatchObject({ status: "dialing", driverPhone: "+12025550102" });
  expect(JSON.parse(String(submit.mock.calls[0][1].body))).toMatchObject({
    app_config: {
      connection_config: { connection_id: "fixture-connection", agent_phone_number: "+12025550101" },
      agent_variables: { call_id: call.id },
    },
    user_config: { user_phone_number: "+12025550102" },
  });
});

test("places each Guidance call once and accepts only its own completion token", async () => {
  const [route] = walkFixture.routes;
  const store = new FixtureStore(walkFixture);
  const callId = crypto.randomUUID();
  await store.saveCall({
    id: callId, placeId: route.placeId, routeId: route.id,
    mode: "phone", status: "created", createdAt: new Date().toISOString(),
  });
  const submit = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ attempt_id: "sarvam-attempt" }));
  vi.stubGlobal("fetch", submit);

  const phone = "+12025550102";
  const attempts = await Promise.allSettled([placeCall(callId, phone, store), placeCall(callId, phone, store)]);
  expect(attempts.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
  expect(submit).toHaveBeenCalledTimes(1);
  const payload = JSON.parse(String(submit.mock.calls[0][1].body));
  expect(payload.app_config).toMatchObject({
    app_version: 2,
    agent_variables: { call_id: callId },
    app_overrides: { initial_language_name: "Hindi" },
  });
  expect(payload.webhook_config.metadata).toEqual({ call_id: callId });

  const completion = (id: string) => new Request(payload.webhook_config.url, {
    method: "POST",
    body: JSON.stringify({
      interaction_id: "sarvam-interaction",
      status: "connected",
      duration: 12,
      webhook_config: { metadata: { call_id: id } },
    }),
  });
  expect((await handleSarvamCompletion(completion(crypto.randomUUID()), store)).status).toBe(401);
  expect((await handleSarvamCompletion(completion(callId), store)).status).toBe(204);
  expect((await handleSarvamCompletion(completion(callId), store)).status).toBe(204);
  expect(await store.getCall(callId)).toMatchObject({ status: "completed", sarvamInteractionId: "sarvam-interaction", durationS: 12 });
});

test("records a rejected call and logs the provider reason with confidential values removed", async () => {
  const [route] = walkFixture.routes;
  const store = new FixtureStore(walkFixture);
  const callId = crypto.randomUUID();
  const phone = "+12025550102";
  await store.saveCall({
    id: callId, placeId: route.placeId, routeId: route.id,
    mode: "phone", status: "created", createdAt: new Date().toISOString(),
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    error: {
      message: "(422) Invalid Parameter",
      data: { details: `Caller +12025550101 is missing from fixture-connection for ${phone}; key fixture-key` },
    },
  }, { status: 422 })));

  await expect(placeCall(callId, phone, store)).rejects.toThrow("HTTP 422");
  expect(await store.getCall(callId)).toMatchObject({ status: "failed" });
  expect(warn).toHaveBeenCalledExactlyOnceWith("Sarvam outbound rejected", {
    callId, status: 422, reason: "Caller [redacted] is missing from [redacted] for [redacted]; key [redacted]",
  });
});
