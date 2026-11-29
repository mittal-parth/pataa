import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import cases from "@/evals/locate-cases.json";
import credits from "@/fixtures/walk-01/frame-credits.json";
import { walkFixture } from "./fixture";

test("shares one Route between the Capture and the locating cases", async () => {
  const [place] = walkFixture.places;
  const [route] = walkFixture.routes;
  const [capture] = walkFixture.captures;

  expect(route.placeId).toBe(place.id);
  expect(capture.routeId).toBe(route.id);
  expect(route.waypoints.map(({ position }) => position)).toEqual(route.waypoints.map((_, index) => index));
  expect(new Set(cases.map(({ id }) => id)).size).toBe(40);

  for (const { expectedPosition, expectedWaypointId } of cases) {
    expect(route.waypoints[expectedPosition].id).toBe(expectedWaypointId);
  }

  const outdoorWaypoints = route.waypoints.filter(({ indoor }) => !indoor);
  expect(capture.frames.map(({ path }) => path)).toEqual(outdoorWaypoints.map(({ photoPath }) => photoPath));
  expect(credits.map(({ path }) => path)).toEqual(capture.frames.map(({ path }) => path));

  for (const frame of capture.frames) {
    expect(frame.headingDeg).toBeGreaterThanOrEqual(0);
    expect(frame.headingDeg).toBeLessThan(360);
    const image = await readFile(new URL(`../../fixtures/walk-01/${frame.path}`, import.meta.url));
    expect(image.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  }

  if (capture.narrationPath) {
    const audio = await readFile(new URL(`../../fixtures/walk-01/${capture.narrationPath}`, import.meta.url));
    expect(audio.length).toBeGreaterThan(0);
  }
});
