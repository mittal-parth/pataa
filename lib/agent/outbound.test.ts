import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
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

test("development phone calls use the local bridge and keep the same Call history record", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("PATAA_PHONE_TRANSPORT", "livekit");
  vi.stubEnv("CIRCUIT_TEST_PHONE", "+12025550102");
  vi.stubEnv("SARVAM_CONNECTION_ID", "");
  vi.stubEnv("SARVAM_TOOL_SECRET", "bridge-test-secret");
  const [route] = walkFixture.routes;
  const store = new FixtureStore(walkFixture);
  getDashboardStore.mockResolvedValue(store);
  const submit = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", submit);
  const form = new FormData();
  form.set("routeId", route.id);
  form.set("driverPhone", "+12025550103");
  expect(await startCall(route.placeId, "phone", {}, form)).toEqual({
    error: "Enter the phone number configured for the LiveKit test.",
  });
  expect(submit).not.toHaveBeenCalled();
  expect(await store.listCalls(route.placeId)).toHaveLength(0);

  form.set("driverPhone", "+1 (202) 555-0102");
  expect(await startCall(route.placeId, "phone", {}, form)).toEqual({
    message: "Call requested. Check Call history for the outcome.",
  });
  const [call] = await store.listCalls(route.placeId);
  expect(call).toMatchObject({ status: "dialing", driverPhone: "+12025550102", mode: "phone" });
  expect(submit).toHaveBeenCalledExactlyOnceWith("http://127.0.0.1:8765/calls", expect.objectContaining({
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer bridge-test-secret" },
    body: JSON.stringify({ callId: call.id, driverPhone: "+12025550102", openingLanguage: "Hindi" }),
  }));
  const response = await handleSarvamCompletion(new Request("http://127.0.0.1:3000/api/webhooks/sarvam", {
    method: "POST",
    headers: { Authorization: "Bearer bridge-test-secret" },
    body: JSON.stringify({
      status: "connected", duration: 16, interaction_id: "bridge-interaction",
      webhook_config: { metadata: { call_id: call.id } },
    }),
  }), store);
  expect(response.status).toBe(204);
  expect(await store.getCall(call.id)).toMatchObject({
    status: "completed", durationS: 16, sarvamInteractionId: "bridge-interaction",
  });
});

test("deployed phone calls enqueue only their call ID and keep the number the Owner entered", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PATAA_PHONE_TRANSPORT", "aws");
  vi.stubEnv("AWS_REGION", "ap-south-1");
  vi.stubEnv("PATAA_CALL_QUEUE_URL", "https://sqs.ap-south-1.amazonaws.com/123456789012/pataa-outbound");
  vi.stubEnv("PATAA_CALL_QUEUE_ROLE_ARN", undefined);
  vi.stubEnv("PATAA_BRIDGE_SECRET", "fixture-worker-secret-at-least-32-characters");
  vi.stubEnv("CIRCUIT_TEST_PHONE", "+12025550102");
  vi.stubEnv("SARVAM_CONNECTION_ID", "");
  const send = vi.spyOn(SQSClient.prototype, "send").mockImplementation(async () => ({}));
  const [route] = walkFixture.routes;
  const store = new FixtureStore(walkFixture);
  getDashboardStore.mockResolvedValue(store);
  const form = new FormData();
  form.set("routeId", route.id);
  form.set("driverPhone", "+91 98765 43210");

  expect(await startCall(route.placeId, "phone", {}, form)).toEqual({
    message: "Call requested. Check Call history for the outcome.",
  });
  const [call] = await store.listCalls(route.placeId);
  expect(call).toMatchObject({ status: "dialing", driverPhone: "+919876543210", mode: "phone" });
  const command = send.mock.calls[0][0];
  expect(command).toBeInstanceOf(SendMessageCommand);
  expect(command.input).toMatchObject({ MessageBody: JSON.stringify({ callId: call.id }) });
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
