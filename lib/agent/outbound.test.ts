import { afterEach, expect, test, vi } from "vitest";
import { FixtureStore, walkFixture } from "@/lib/store/fixture";
import { handleSarvamCompletion } from "./http";
import { placeCall } from "./outbound";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("places each Guidance call once and accepts only its own completion token", async () => {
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
