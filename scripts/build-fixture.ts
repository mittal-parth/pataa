/** Builds the Diamond District Route and Capture from curated OSM and Mapillary references. */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type { Capture, CaptureFrame, LatLng, Place, Route } from "../lib/types";

const root = resolve("fixtures/walk-01");
const photos = process.argv.includes("--photos");
const narration = process.argv.includes("--narration");
const sourceSchema = z.object({
  name: z.string(),
  routeName: z.string(),
  outdoorWaypoints: z.array(z.object({
    osmNodeId: z.int().positive(),
    label: z.string(),
    instruction: z.string(),
    visualDescription: z.string(),
    coords: z.object({ lat: z.number(), lng: z.number() }),
    mapillaryId: z.string().regex(/^\d+$/),
    tMs: z.int().nonnegative(),
  })).min(1),
  indoorWaypoints: z.array(z.object({
    label: z.string(),
    instruction: z.string(),
    visualDescription: z.string(),
  })),
  narration: z.string(),
});
const photoSchema = z.object({
  geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
  compass_angle: z.number().min(0).max(360),
  thumb_1024_url: z.url({ protocol: /^https$/ }),
  creator: z.object({ username: z.string() }),
});

/** Gives fixture entities stable IDs so regenerating assets preserves eval references. */
function fixtureId(name: string) {
  const hex = createHash("sha256").update(`pataa:walk-01:${name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Writes a fixture record in a reproducible format. */
async function writeJson(name: string, value: unknown) {
  await writeFile(resolve(root, name), JSON.stringify(value, null, 2) + "\n");
}

const source = sourceSchema.parse(JSON.parse(await readFile(resolve(root, "source.json"), "utf8")));
const place: Place = {
  id: fixtureId("place"),
  ownerId: fixtureId("owner"),
  name: source.name,
  pin: source.outdoorWaypoints.at(-1)!.coords,
  openingLanguage: "hi-IN",
  deliveryNotes: "Check in at Gate 2. For this sample, meet at the fourth-floor lift landing if security permits entry.",
};
const routeId = fixtureId("route");
const capture: Capture = { id: fixtureId("capture"), routeId, status: "drafted", frames: [] };
const route: Route = { id: routeId, placeId: place.id, name: source.routeName, status: "ready", waypoints: [] };

try {
  const existing = JSON.parse(await readFile(resolve(root, "capture.json"), "utf8")) as Capture;
  capture.frames = existing.frames.filter((frame) => source.outdoorWaypoints.some((step) =>
    frame.path === `frames/${step.mapillaryId}.jpg` && frame.tMs === step.tMs));
  capture.narrationPath = existing.narrationPath;
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

if (photos) {
  const token = process.env.MAPILLARY_ACCESS_TOKEN;
  if (!token) throw new Error("Set MAPILLARY_ACCESS_TOKEN to the Mapillary Access Token.");
  const assets = await Promise.all(source.outdoorWaypoints.map(async ({ mapillaryId, tMs }) => {
    const url = new URL(`https://graph.mapillary.com/${mapillaryId}`);
    url.searchParams.set("fields", "geometry,compass_angle,thumb_1024_url,creator");
    const response = await fetch(url, {
      headers: { Authorization: `OAuth ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const subcode = z.object({ error: z.object({ error_subcode: z.number() }) }).safeParse(detail);
      const hint = subcode.success && subcode.data.error.error_subcode === 33
        ? " Check that the value in .env is the READ app’s Access Token."
        : "";
      throw new Error(`Mapillary image ${mapillaryId} returned HTTP ${response.status}.${hint}`);
    }
    const photo = photoSchema.parse(await response.json());
    const thumbnail = await fetch(photo.thumb_1024_url, { signal: AbortSignal.timeout(20_000) });
    if (!thumbnail.ok || thumbnail.headers.get("content-type")?.split(";")[0] !== "image/jpeg") {
      throw new Error(`Mapillary thumbnail ${mapillaryId} did not return a JPEG.`);
    }
    const [lng, lat] = photo.geometry.coordinates;
    const coords: LatLng = { lat, lng };
    const frame: CaptureFrame = {
      path: `frames/${mapillaryId}.jpg`,
      tMs,
      coords,
      headingDeg: photo.compass_angle % 360,
    };
    return { frame, creator: photo.creator.username, mapillaryId, image: Buffer.from(await thumbnail.arrayBuffer()) };
  }));
  await mkdir(resolve(root, "frames"), { recursive: true });
  for (const { frame, image } of assets) await writeFile(resolve(root, frame.path), image);
  capture.frames = assets.map(({ frame }) => frame);
  await writeJson("frame-credits.json", assets.map(({ creator, mapillaryId, frame }) => ({
    path: frame.path, creator, url: `https://www.mapillary.com/app/?pKey=${mapillaryId}`,
  })));
}

if (narration) {
  const key = process.env.SARVAM_MODEL_API_KEY;
  if (!key) throw new Error("Set SARVAM_MODEL_API_KEY to generate the sample narration.");
  const response = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      text: source.narration,
      language_code: "hi-IN",
      model: "bulbul:v4-flash",
      speaker: "shubh_enhi_ads",
      output_audio_codec: "mp3",
      pace: 0.85,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Sarvam Bulbul returned HTTP ${response.status}.`);
  const generated = z.object({ audios: z.array(z.string().min(1)).min(1) }).parse(await response.json());
  capture.narrationPath = "narration.mp3";
  await writeFile(resolve(root, capture.narrationPath), Buffer.from(generated.audios[0], "base64"));
}

for (const { osmNodeId, mapillaryId, ...step } of source.outdoorWaypoints) {
  const frame = capture.frames.find(({ path }) => path === `frames/${mapillaryId}.jpg`);
  route.waypoints.push({
    id: fixtureId(`osm:${osmNodeId}`),
    routeId,
    position: route.waypoints.length,
    label: step.label,
    instruction: step.instruction,
    visualDescription: step.visualDescription,
    coords: step.coords,
    photoPath: frame?.path,
    headingDeg: frame?.headingDeg,
    indoor: false,
    source: frame ? "capture" : "manual",
  });
}

for (const step of source.indoorWaypoints) {
  route.waypoints.push({
    ...step,
    id: fixtureId(`indoor:${step.label}`),
    routeId,
    position: route.waypoints.length,
    indoor: true,
    source: "manual",
  });
}

await Promise.all([
  writeJson("place.json", place),
  writeJson("route.json", route),
  writeJson("capture.json", capture),
]);
console.log(`Built walk-01 with ${route.waypoints.length} Waypoints and ${capture.frames.length} frames.`);
