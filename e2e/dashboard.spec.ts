import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("serves the dashboard manifest and app icons", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "Pataa", start_url: "/", display: "standalone" });
  expect(manifest.icons).toHaveLength(2);

  for (const { src } of manifest.icons) {
    const icon = await request.get(src);
    expect(icon.ok()).toBe(true);
    expect(icon.headers()["content-type"]).toContain("image/png");
  }
});

test("keeps dashboard pages and capture uploads behind sign-in", async ({ request }) => {
  const place = await request.get("/places/new", { maxRedirects: 0 });
  expect(place.headers().location).toContain("/sign-in");
  const upload = await request.post("/api/dashboard/capture", { data: {} });
  expect(upload.status()).toBe(401);
  const browserCall = await request.post("/api/dashboard/browser-call", { data: {} });
  expect(browserCall.status()).toBe(401);
  const calls = await request.get(`/api/dashboard/places/${randomUUID()}/calls`);
  expect(calls.status()).toBe(401);
  expect(calls.headers()["cache-control"]).toContain("no-store");
});

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--enable-unsafe-swiftshader"] } });

test("sets and centers a new Place pin from the map's location control", async ({ page, context }) => {
  test.skip(process.env.PATAA_TEST_HOSTED_AUTH !== "1", "Requires a development account");
  await context.setGeolocation({ latitude: 12.9603, longitude: 77.6433, accuracy: 8 });
  await context.grantPermissions(["geolocation"]);

  await page.goto("/places/new");
  try {
    await page.getByLabel("Email", { exact: true }).fill(process.env.BINDU_DEV_EMAIL!);
    await page.getByLabel("Password", { exact: true }).fill(process.env.BINDU_DEV_PASS!);
  } catch {
    throw new Error("Could not fill the development sign-in form.");
  }
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.getByRole("link", { name: "Add a place" }).click();

  const map = page.getByLabel("Route map");
  const locate = map.getByRole("button", { name: "Find my location" });
  const latitude = page.getByLabel("Latitude");
  const longitude = page.getByLabel("Longitude");
  await expect(latitude).toHaveValue("");
  await expect(longitude).toHaveValue("");
  await locate.click();
  await expect(latitude).toHaveValue("12.9603000");
  await expect(longitude).toHaveValue("77.6433000");
  await expect(page.getByText("Pin set to your location. Drag it to adjust.")).toBeVisible();
  const pin = map.getByRole("button", { name: "Move pin for place" });
  await expect.poll(async () => {
    const [bounds, marker] = await Promise.all([map.boundingBox(), pin.boundingBox()]);
    if (!bounds || !marker) return Infinity;
    return Math.hypot(
      marker.x + marker.width / 2 - bounds.x - bounds.width / 2,
      marker.y + marker.height / 2 - bounds.y - bounds.height / 2,
    );
  }).toBeLessThan(5);

  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (_success, error) => {
      error?.({ code: 1, message: "Permission denied", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    };
  });
  await locate.click();
  await expect(page.getByText(/Location access was denied/)).toBeVisible();
  await expect(latitude).toHaveValue("12.9603000");
  await longitude.fill("77.64");
  await expect(longitude).toHaveValue("77.64");
});

test("runs browser guidance with mic input, mute, and end controls", async ({ page, context }) => {
  test.skip(process.env.PATAA_TEST_HOSTED_AUTH !== "1", "Requires a development account");
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(process.env.BINDU_DEV_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.BINDU_DEV_PASS!);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.getByRole("button", { name: "Open sample place" }).click();
  await expect(page.getByRole("heading", { name: "Diamond District" })).toBeVisible();
  await context.grantPermissions(["microphone"]);

  const callId = randomUUID();
  const starts: unknown[] = [];
  const audioFrames: string[] = [];
  const results: unknown[] = [];
  await page.routeWebSocket("wss://voice.example.test/**", (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === "client.action.interaction_start") {
        starts.push(message.agent_variables);
        socket.send(JSON.stringify({ type: "server.event.transcription", text: "internal test transcript" }));
      }
      if (message.type === "client.media.audio_chunk") {
        if (!audioFrames.length) socket.send(JSON.stringify({
          type: "server.media.audio_chunk", audio_base64: "AQACAA==", sample_rate: 16_000,
        }));
        audioFrames.push(message.audio_base64);
      }
    });
  });
  await page.route("**/api/dashboard/browser-call", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const placeId = new URL(page.url()).pathname.split("/").at(-1);
      expect(request.postDataJSON()).toMatchObject({ placeId, routeId: expect.any(String) });
      return route.fulfill({ json: { callId, url: "wss://voice.example.test/voice", openingLanguage: "Hindi" } });
    }
    results.push(request.postDataJSON());
    return route.fulfill({ status: 204 });
  });

  await page.getByRole("button", { name: "Guide a driver" }).click();
  const launch = page.getByRole("button", { name: "Start browser call" });
  await launch.click();
  const call = page.getByRole("dialog", { name: "Diamond District" });
  await expect(call.getByRole("status")).toHaveText("In call");
  expect(starts).toEqual([{ call_id: callId }]);
  await expect.poll(() => audioFrames.some((frame) => Buffer.from(frame, "base64").some((byte) => byte !== 0))).toBe(true);
  await expect(call).not.toContainText("internal test transcript");

  for (const width of [320, 375, 414, 768, 1440]) {
    await page.setViewportSize({ width, height: 780 });
    await expect(call.getByRole("button", { name: "End call" })).toBeInViewport();
    expect(await call.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }

  const mute = call.getByRole("button", { name: "Mute" });
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(call.getByRole("status")).toHaveText("Microphone muted");
  await expect.poll(() => Buffer.from(audioFrames.at(-1) ?? "", "base64").every((byte) => byte === 0)).toBe(true);
  await call.getByRole("button", { name: "End call" }).click();
  await expect(call).toHaveCount(0);
  await expect(launch).toBeFocused();
  await expect.poll(() => results).toEqual([{ callId, durationS: expect.any(Number) }]);

  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Permission denied", "NotAllowedError"); };
  });
  await launch.click();
  await expect(call.getByRole("alert")).toHaveText("Allow microphone access to make a browser call.");
  await expect(call.getByRole("button", { name: "Mute" })).toBeDisabled();
  await call.getByRole("button", { name: "End call" }).click();
});

test("creates a Place, edits the sample Route, records a walk, and persists a test call", async ({ page, context }) => {
  test.setTimeout(90_000);
  test.skip(process.env.PATAA_TEST_HOSTED_AUTH !== "1", "Requires a migrated Supabase stack and development account");
  const email = process.env.BINDU_DEV_EMAIL;
  const password = process.env.BINDU_DEV_PASS;
  if (!email || !password) throw new Error("Set BINDU_DEV_EMAIL and BINDU_DEV_PASS to run this test.");

  await page.goto("/");
  try {
    await page.getByRole("link", { name: "Get started" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    try {
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
    } catch {
      throw new Error("Could not fill the development sign-in form.");
    }
    await page.getByRole("button", { name: "Sign in with email" }).click();
    await expect(page.getByRole("heading", { name: "Places", exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Places", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Add a place" }).click();
    await page.getByLabel("Place name").fill("Dashboard test office");
    await page.getByLabel("Latitude").fill("12.9603");
    await page.getByLabel("Longitude").fill("77.6433");
    await page.getByRole("button", { name: "Save place" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard test office" })).toBeVisible();
    const placeUrl = page.url();
    await page.getByRole("button", { name: "Edit place" }).click();
    await page.getByLabel("Delivery notes").fill("Use Gate 2.");
    await page.getByRole("button", { name: "Save place" }).click();
    await expect(page.getByText("Place saved.")).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Edit place" }).click();
    await expect(page.getByRole("dialog").getByLabel("Delivery notes")).toHaveValue("Use Gate 2.");
    await page.getByRole("button", { name: "Close" }).click();

    await page.getByRole("link", { name: "Back to Places", exact: true }).click();
    await page.getByRole("button", { name: "Open sample place" }).click();
    await expect(page.getByRole("heading", { name: "Diamond District" })).toBeVisible();
    await page.getByRole("link", { name: /Airport Road sidewalk to Gate 2/ }).click();
    const stops = page.getByRole("button", { name: /^Edit waypoint / });
    await expect(stops.last()).toHaveAccessibleName(/Fourth-floor lift landing/);
    await expect(page.getByLabel("Instruction", { exact: true })).toHaveCount(0);
    const editorUrl = page.url();
    await stops.nth(1).click();
    const label = page.getByLabel("Label", { exact: true });
    const secondLabel = await label.inputValue();
    await stops.first().click();
    const firstLabel = await label.inputValue();
    await page.getByText("Coordinates", { exact: true }).click();
    const pin = page.getByRole("button", { name: `Move pin for ${firstLabel}`, exact: true });
    await expect(pin).toBeVisible();
    await page.getByLabel("Map style").selectOption("street");
    await expect(page.getByLabel("Map style")).toHaveValue("street");
    const latitude = page.getByLabel("Latitude").first();
    const beforeMove = await latitude.inputValue();
    await pin.press("Shift+ArrowUp");
    await expect(latitude).not.toHaveValue(beforeMove);
    const afterKeyboardMove = await latitude.inputValue();
    const box = (await pin.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 12, y + 12, { steps: 4 });
    await page.mouse.up();
    await expect(latitude).not.toHaveValue(afterKeyboardMove);
    await stops.nth(1).click();
    await page.getByRole("button", { name: "Move waypoint 2 up" }).click();
    await expect(stops.first()).toHaveAccessibleName(`Edit waypoint 1: ${secondLabel}`);
    await page.getByRole("button", { name: "Move waypoint 1 down" }).click();
    await expect(stops.first()).toHaveAccessibleName(`Edit waypoint 1: ${firstLabel}`);
    await page.getByRole("button", { name: "Add waypoint" }).click();
    await label.fill("Apartment door");
    await page.getByLabel("Instruction", { exact: true }).fill("Ring the bell.");
    await expect(page.getByRole("link", { name: "Back to Diamond District" })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Save route" }).click();
    await expect(page.getByText("Route saved.")).toBeVisible();
    await page.reload();
    await stops.last().click();
    await expect(label).toHaveValue("Apartment door");
    const editedPhoto = await page.request.get("/api/dashboard/fixture/117058267100129.jpg");
    expect(editedPhoto.headers()["content-type"]).toBe("image/jpeg");
    await page.getByRole("button", { name: "Delete waypoint 8" }).click();
    await page.getByText("Route settings", { exact: true }).click();
    await page.getByLabel("Route status").selectOption("draft");
    await page.getByRole("button", { name: "Save route" }).click();
    await expect(page.getByText("Route saved.")).toBeVisible();
    await page.getByRole("link", { name: "Back to Diamond District", exact: true }).click();
    await expect(page.getByText("Mark a route Ready to guide a driver.")).toBeVisible();

    await page.goto(editorUrl);
    await page.getByText("Route settings", { exact: true }).click();
    await page.getByLabel("Route status").selectOption("ready");
    await page.getByRole("button", { name: "Save route" }).click();
    await expect(page.getByText("Route saved.")).toBeVisible();
    await page.getByRole("link", { name: "Back to Diamond District", exact: true }).click();
    await page.getByRole("button", { name: "Guide a driver" }).click();
    await page.getByText("Development tools", { exact: true }).click();
    await page.getByRole("button", { name: "Test call", exact: true }).click();
    await expect(page.getByText("Test call created")).toBeVisible();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("dialog").getByRole("button", { name: "Copy call ID" }).click();
    await expect(page.getByText("Copied", { exact: true })).toBeVisible();
    const callId = await page.evaluate(() => navigator.clipboard.readText());
    await page.getByRole("button", { name: "Close" }).click();
    const agentStart = await page.request.post("/api/agent/start", {
      data: { call_id: callId },
      headers: { authorization: "Bearer playwright-fixture-secret" },
    });
    expect(agentStart.ok()).toBe(true);
    expect(await agentStart.json()).toMatchObject({ place_name: "Diamond District", waypoint_count: 7 });
    const locate = await page.request.post("/api/agent/locate", {
      data: { call_id: callId, description: "I see the gate." },
      headers: { authorization: "Bearer playwright-fixture-secret" },
    });
    expect(await locate.json()).toMatchObject({ position: 0, confidence: "low" });
    const directions = await page.request.post("/api/agent/directions", {
      data: { call_id: callId, from_position: 6 },
      headers: { authorization: "Bearer playwright-fixture-secret" },
    });
    expect(await directions.json()).toMatchObject({ steps: [{ position: 6, label: "Fourth-floor lift landing" }] });

    await page.locator("summary").filter({ hasText: "Call history" }).click();
    const recordedCall = page.getByRole("list", { name: "Call history" }).getByRole("listitem").first();
    await expect(recordedCall.getByRole("button", { name: "Copy interaction ID" })).toHaveCount(0);

    const interactionId = `dashboard-e2e-${randomUUID()}`;
    const completion = await page.request.post("/api/webhooks/sarvam", {
      data: { interaction_id: interactionId, status: "connected", duration: 14, webhook_config: { metadata: { call_id: callId } } },
      headers: { authorization: "Bearer playwright-fixture-secret" },
    });
    expect(completion.status()).toBe(204);
    await expect(recordedCall.getByText("completed", { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(recordedCall).not.toContainText(interactionId);
    const copyInteraction = recordedCall.getByRole("button", { name: "Copy interaction ID" });
    const copyTarget = await copyInteraction.boundingBox();
    expect(copyTarget?.width).toBeGreaterThanOrEqual(44);
    expect(copyTarget?.height).toBeGreaterThanOrEqual(44);
    await copyInteraction.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(interactionId);
    await expect(recordedCall.getByRole("link", { name: "Open Sarvam call log" })).toHaveAttribute("href", `https://example.test/calls/${interactionId}`);
    await page.getByRole("button", { name: "Guide a driver" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("radio", { name: "By phone" }).check();
    await sheet.getByLabel("Driver phone number").fill("+12025550123");
    await sheet.getByRole("button", { name: "Start call" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Phone calling is unavailable. Check the Vobiz connection settings.");
    await sheet.getByRole("button", { name: "Close" }).click();
    const failedCall = page.getByRole("list", { name: "Call history" }).getByRole("listitem").first();
    await expect(failedCall).toContainText("+12025550123");
    await expect(failedCall).toContainText("failed");

    await context.grantPermissions(["geolocation", "camera", "microphone"]);
    await context.setGeolocation({ latitude: 12.9603, longitude: 77.6433, accuracy: 8 });
    await page.goto(placeUrl);
    await page.getByRole("link", { name: "Record a walk" }).click();
    await expect(page.getByRole("heading", { name: "Start at a familiar spot" })).toBeVisible();
    const record = page.getByRole("button", { name: "Start recording", exact: true });
    await expect(record).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next step" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Show the way" })).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole("heading", { name: "Stop at your door" })).toBeVisible({ timeout: 8000 });
    await page.getByRole("button", { name: /^Step 2 of 3/ }).click();
    await expect(record).toHaveCount(0);
    await page.getByRole("button", { name: /^Step 3 of 3/ }).click();
    await expect(page.getByRole("button", { name: /^Step 3 of 3/ })).toHaveAttribute("aria-current", "step");
    await record.click();
    await expect(page.getByText("GPS accuracy ±8 m")).toBeVisible();
    const camera = await page.getByLabel("Camera preview").boundingBox();
    expect(camera).toMatchObject({ x: 0, y: 0, ...page.viewportSize() });
    await expect(page.getByText(/Frames uploaded [1-9]/)).toBeVisible();
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(page.getByRole("heading", { name: "Edit route" })).toBeVisible();
    await page.getByText("Route settings", { exact: true }).click();
    await expect(page.getByLabel("Route status")).toHaveValue("draft");
    await page.reload();
    await stops.first().click();
    const frame = page.getByRole("img", { name: "View at waypoint 1" });
    await expect(frame).toBeVisible();
    const framePath = (await frame.getAttribute("src"))!;
    expect((await page.request.get(framePath)).headers()["content-type"]).toBe("image/jpeg");
    expect((await page.request.get(framePath.replace(/file=\d+/, "file=narration"))).headers()["content-type"]).toMatch(/^audio\//);
    await page.goto("/");
    const savedCard = page.locator(".saved-card").filter({ hasText: "Dashboard test office" }).and(page.locator(`[href="${new URL(placeUrl).pathname}"]`));
    await expect(savedCard.locator("img")).toHaveAttribute("src", /^\/place-covers\/(office|studio)\.webp$/);
    await savedCard.scrollIntoViewIfNeeded();
    await expect.poll(() => savedCard.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  } finally {
    const account = page.getByText("Account", { exact: true });
    if (await account.isVisible()) {
      await account.click();
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/sign-in$/);
    }
  }
});
