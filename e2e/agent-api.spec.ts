import { expect, test } from "@playwright/test";

const data = { call_id: "5dc53286-f594-4240-8651-ffe3235d1d67" };
const headers = { authorization: "Bearer playwright-fixture-secret" };

test("authenticates and validates the agent HTTP routes before accessing the store", async ({ request }) => {
  for (const path of ["/api/agent/start", "/api/agent/locate", "/api/agent/directions", "/api/webhooks/sarvam"]) {
    expect((await request.post(path, { data })).status()).toBe(401);
    expect((await request.post(path, { data: {}, headers })).status()).toBe(400);
  }
});
