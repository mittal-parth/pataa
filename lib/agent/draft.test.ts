import { readFile } from "node:fs/promises";
import { afterEach, expect, test, vi } from "vitest";
import { generateText } from "ai";
import { walkFixture } from "@/lib/store/fixture";
import { draftWaypoints } from "./draft";

vi.mock("ai", async (importOriginal) => ({
  ...await importOriginal<typeof import("ai")>(),
  generateText: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("aligns the fixture's outdoors with timed cues and drafts GPS-free indoor steps", async () => {
  vi.stubEnv("SARVAM_MODEL_API_KEY", "fixture-key");
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ words: [
    { text: "first driveway", start: 1 },
    { text: "second driveway", start: 7 },
    { text: "sidewalk turn", start: 13 },
    { text: "security gate", start: 17 },
    { text: "lobby reception", start: 18 },
    { text: "take the lift", start: 20 },
  ] }))));
  vi.mocked(generateText).mockImplementation(async (options) => ({
    output: options.messages
      ? { label: "Outdoor landmark", visualDescription: "Visible from the sidewalk" }
      : { firstIndoorWord: 4, waypoints: [
        { label: "Lobby", instruction: "Check in at reception" },
        { label: "Lift", instruction: "Take the lift to the fourth floor" },
      ] },
  }) as unknown as Awaited<ReturnType<typeof generateText>>);

  const [capture] = walkFixture.captures;
  const draft = await draftWaypoints(capture, async (path) => ({
    data: await readFile(new URL(`../../fixtures/walk-01/${path}`, import.meta.url)),
    mediaType: path === capture.narrationPath ? "audio/mpeg" : "image/jpeg",
  }));

  expect(draft.slice(0, 4).map(({ instruction }) => instruction)).toEqual([
    "first driveway", "second driveway", "sidewalk turn", "security gate",
  ]);
  expect(draft.slice(4)).toMatchObject([
    { position: 4, indoor: true, label: "Lobby" },
    { position: 5, indoor: true, label: "Lift" },
  ]);
  expect(draft.slice(4).every(({ coords, photoPath }) => !coords && !photoPath)).toBe(true);
});
