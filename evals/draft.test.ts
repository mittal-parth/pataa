import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { draftWaypoints } from "@/lib/agent/draft";
import { walkFixture } from "@/lib/store/fixture";

test("drafts outdoor frames and text-only indoor instructions from the sample Capture", async () => {
  const [capture] = walkFixture.captures;
  const waypoints = await draftWaypoints(capture, async (path) => ({
    data: await readFile(new URL(`../fixtures/walk-01/${path}`, import.meta.url)),
    mediaType: path.endsWith(".mp3") ? "audio/mpeg" : "image/jpeg",
  }));
  const outdoor = waypoints.filter(({ indoor }) => !indoor);
  const indoor = waypoints.filter(({ indoor }) => indoor);
  expect(outdoor.map(({ photoPath }) => photoPath)).toEqual(capture.frames.map(({ path }) => path));
  expect(outdoor.every(({ label, visualDescription }) => label && visualDescription)).toBe(true);
  expect(outdoor.some(({ instruction }) => instruction)).toBe(true);
  expect(indoor.map(({ label, instruction }) => `${label} ${instruction}`).join(" ")).toMatch(/lift|elevator/i);
  expect(indoor.every(({ coords, photoPath }) => !coords && !photoPath)).toBe(true);
  expect(waypoints.map(({ position }) => position)).toEqual(waypoints.map((_, index) => index));
}, 120_000);
