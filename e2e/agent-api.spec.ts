import { expect, test } from "@playwright/test";

const data = { call_id: "5dc53286-f594-4240-8651-ffe3235d1d67" };
const headers = { authorization: "Bearer playwright-fixture-secret" };

test("serves the fixture through the agent HTTP routes", async ({ request }) => {
  const unauthorized = await request.post("/api/agent/start", { data });
  expect(unauthorized.status()).toBe(401);

  const start = await request.post("/api/agent/start", { data, headers });
  expect(start.ok()).toBe(true);
  expect(await start.json()).toMatchObject({ place_name: "Diamond District", waypoint_count: 7 });

  const locate = await request.post("/api/agent/locate", { data: { ...data, description: "I see the gate." }, headers });
  expect(locate.ok()).toBe(true);
  expect(await locate.json()).toMatchObject({ position: 0, confidence: "low" });

  const directions = await request.post("/api/agent/directions", { data: { ...data, from_position: 6 }, headers });
  expect(directions.ok()).toBe(true);
  expect(await directions.json()).toMatchObject({ steps: [{ position: 6, label: "Fourth-floor lift landing" }] });

  const completion = await request.post("/api/webhooks/sarvam", {
    data: { interaction_id: "phase-0-demo", status: "connected", duration: 14 },
    headers,
  });
  expect(completion.status()).toBe(204);
});
