import { readFile } from "node:fs/promises";
import { afterEach, expect, test, vi } from "vitest";
import { generateText } from "ai";
import { walkFixture } from "@/lib/store/fixture";
import { draftWaypoints } from "./draft";
import { transcribeNarration } from "./transcription";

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
    { text: "Pass", start: 1 },
    { text: "first", start: null },
    { text: "driveway", start: 2 },
    { text: "second driveway", start: 7 },
    { text: "sidewalk turn", start: 13 },
    { text: "turn", start: 14 },
    { text: "at security gate", start: 17 },
    { text: "lobby reception", start: 18 },
    { text: "take the lift", start: 20 },
  ] }))));
  vi.mocked(generateText).mockImplementation(async (options) => ({
    output: options.messages
      ? { scenes: [3, 2, 1, 0].map((frame) => ({
        frame, label: `Landmark ${frame}`, visualDescription: "Visible from the sidewalk",
      })) }
      : { firstIndoorWord: 7, outdoorCues: [
        { landmarkWord: 2, instruction: "Pass the first driveway." },
        { landmarkWord: 3, instruction: "Pass the second driveway." },
        { landmarkWord: 4, instruction: "Follow the sidewalk." },
        { landmarkWord: 6, instruction: "Turn at the security gate." },
      ], indoorSteps: [
        { label: "Lobby", instruction: "Check in at reception" },
        { label: "Lift", instruction: "Take the lift to the fourth floor" },
      ] },
  }) as unknown as Awaited<ReturnType<typeof generateText>>);

  const [capture] = walkFixture.captures;
  const draft = await draftWaypoints(capture, async (path) => ({
    data: await readFile(new URL(`../../fixtures/walk-01/${path}`, import.meta.url)),
    mediaType: path === capture.narrationPath ? "audio/mpeg" : "image/jpeg",
  }));

  expect(draft.slice(0, 4).map(({ label, instruction, photoPath }) => ({ label, instruction, photoPath }))).toEqual(
    ["Pass the first driveway.", "Pass the second driveway.", "Follow the sidewalk.", "Turn at the security gate."]
      .map((instruction, index) => ({ label: `Landmark ${index}`, instruction, photoPath: capture.frames[index].path })),
  );
  expect(draft.slice(4)).toMatchObject([
    { position: 4, indoor: true, label: "Lobby" },
    { position: 5, indoor: true, label: "Lift" },
  ]);
  expect(draft.slice(4).every(({ coords, photoPath }) => !coords && !photoPath)).toBe(true);
});

test("uses Saaras batch transcription for a long capture and preserves its full-file timestamps", async () => {
  vi.stubEnv("SARVAM_MODEL_API_KEY", "fixture-key");
  const uploadUrl = "https://storage.test/upload";
  const downloadUrl = "https://storage.test/download";
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ job_id: "job_123" }, { status: 202 }))
    .mockResolvedValueOnce(Response.json({
      storage_container_type: "Azure_V1", upload_urls: { "walk.webm": { file_url: uploadUrl } },
    }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ job_state: "Running" }))
    .mockResolvedValueOnce(Response.json({
      job_state: "Completed", job_details: [{ outputs: [{ file_name: "0.json" }] }],
    }))
    .mockResolvedValueOnce(Response.json({ download_urls: { "0.json": { file_url: downloadUrl } } }))
    .mockResolvedValueOnce(Response.json({ words: [{ text: "blue gate", start: 42.25 }] }));
  vi.stubGlobal("fetch", fetchMock);
  const file = new File(["audio"], "walk.webm", { type: "audio/webm" });

  expect(await transcribeNarration(file, 52_000, new AbortController().signal)).toEqual([
    { text: "blue gate", tMs: 42_250 },
  ]);
  const jobUrl = "https://api.sarvam.ai/speech-to-text/job/v1";
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    jobUrl, `${jobUrl}/upload-files`, uploadUrl, `${jobUrl}/job_123/start`,
    `${jobUrl}/job_123/status`, `${jobUrl}/download-files`, downloadUrl,
  ]);
  expect(fetchMock.mock.calls[0][1]?.body).toBe(JSON.stringify({
    job_parameters: { model: "saaras:v4", mode: "codemix", timestamp_granularity: "word" },
  }));
  expect(fetchMock.mock.calls[2][1]).toMatchObject({
    method: "PUT", headers: { "x-ms-blob-type": "BlockBlob", "content-type": "audio/webm" }, body: file,
  });
});
