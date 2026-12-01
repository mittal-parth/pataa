/** Exercises the dashboard handoff from uploaded media to an editable Route. */
import { beforeEach, expect, test, vi } from "vitest";
import { PATCH } from "@/app/api/dashboard/capture/[captureId]/route";
import { draftWaypoints } from "@/lib/agent/draft";
import { getOwnerId } from "@/lib/auth";
import { downloadCaptureMedia, findCaptureUpload, finishCapture } from "@/lib/capture-upload";
import { getDashboardStore } from "@/lib/store/server";
import { walkFixture } from "@/lib/store/fixture";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getOwnerId: vi.fn() }));
vi.mock("@/lib/store/server", () => ({ getDashboardStore: vi.fn() }));
vi.mock("@/lib/agent/draft", () => ({ draftWaypoints: vi.fn() }));
vi.mock("@/lib/capture-upload", () => ({
  downloadCaptureMedia: vi.fn(),
  findCaptureUpload: vi.fn(),
  finishCapture: vi.fn(),
}));

const [place] = walkFixture.places;
const [route] = walkFixture.routes;
const capture = { ...walkFixture.captures[0], status: "uploading" as const };
const upload = { ownerId: place.ownerId, placeId: place.id, capture };
const store = { client: {} } as Awaited<ReturnType<typeof getDashboardStore>>;
const context = { params: Promise.resolve({ captureId: capture.id }) };
const request = new Request("https://pataa.test/capture", { method: "PATCH" });
const editorPath = `/places/${place.id}/routes/${capture.routeId}`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getOwnerId).mockResolvedValue(place.ownerId);
  vi.mocked(getDashboardStore).mockResolvedValue(store);
  vi.mocked(findCaptureUpload).mockResolvedValue(upload);
  vi.mocked(finishCapture).mockResolvedValue(true);
});

test("reads private Walk media and publishes the generated landmark and narration cue", async () => {
  const waypoints = [{ ...route.waypoints[0], label: "Blue gate", instruction: "Turn left at the gate." }];
  vi.mocked(downloadCaptureMedia).mockResolvedValue(new Blob(["photo"], { type: "image/jpeg" }));
  vi.mocked(draftWaypoints).mockImplementation(async (_capture, readMedia) => {
    expect(await readMedia(capture.frames[0].path)).toEqual({
      data: new TextEncoder().encode("photo"), mediaType: "image/jpeg",
    });
    return waypoints;
  });

  const result = await PATCH(request, context);

  expect(await result.json()).toEqual({ editorPath });
  expect(downloadCaptureMedia).toHaveBeenCalledWith(store.client, capture.frames[0].path);
  expect(finishCapture).toHaveBeenCalledWith(store, capture, waypoints);
});

test("keeps uploaded photos editable when automatic drafting fails", async () => {
  vi.mocked(draftWaypoints).mockRejectedValue(new Error("Provider unavailable"));

  const result = await PATCH(request, context);

  expect(await result.json()).toEqual({ editorPath });
  expect(finishCapture).toHaveBeenCalledWith(store, capture, expect.arrayContaining([
    expect.objectContaining({ label: "Start", instruction: "", photoPath: capture.frames[0].path }),
  ]));
});
