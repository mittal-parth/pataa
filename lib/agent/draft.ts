/** Turns capture media and timed narration into editable Waypoints. */
import { randomUUID } from "node:crypto";
import { generateText, Output } from "ai";
import { z } from "zod";
import type { Capture, NarrationLine, ReadCaptureMedia, Waypoint } from "@/lib/types";
import { tokenFactoryModel, visionModelName } from "./models";

const wordsSchema = z.object({
  words: z.array(z.object({ text: z.string(), start: z.number().nonnegative() })),
});
const sceneSchema = z.object({ label: z.string(), visualDescription: z.string() });
const indoorSchema = z.object({
  firstIndoorWord: z.number().int().nonnegative().nullable(),
  waypoints: z.array(z.object({ label: z.string(), instruction: z.string() })),
});

/** Uses Saaras to retain word timing for the spoken Route cues. */
async function transcribe(path: string, readMedia: ReadCaptureMedia): Promise<NarrationLine[]> {
  const key = process.env.SARVAM_MODEL_API_KEY;
  if (!key) throw new Error("SARVAM_MODEL_API_KEY is required");
  const { data, mediaType } = await readMedia(path);
  const form = new FormData();
  form.set("file", new Blob([Uint8Array.from(data)], { type: mediaType }), path.split("/").at(-1));
  form.set("model", "saaras:v4");
  form.set("mode", "codemix");
  form.set("timestamp_granularity", "word");
  const response = await fetch("https://api.sarvam.ai/speech-to-text", {
    method: "POST",
    headers: { "api-subscription-key": key },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Saaras transcription returned HTTP ${response.status}`);
  return wordsSchema.parse(await response.json()).words.map(({ text, start }) => ({
    text,
    tMs: Math.round(start * 1000),
  }));
}

/** Labels a frame using only visual evidence from its image. */
async function labelFrame(path: string, readMedia: ReadCaptureMedia) {
  const { data, mediaType } = await readMedia(path);
  if (!mediaType.startsWith("image/") || data.byteLength > 7_000_000) {
    throw new Error("Capture frames must be images under 7 MB");
  }
  const result = await generateText({
    model: tokenFactoryModel(visionModelName),
    output: Output.object({ schema: sceneSchema }),
    abortSignal: AbortSignal.timeout(25_000),
    maxOutputTokens: 2000,
    messages: [{ role: "user", content: [
      { type: "text", text: "Label a visible landmark for a walking Route. Include observable colors, layout and legible signs in visualDescription. Avoid guessing names or directions." },
      { type: "image", image: data, mediaType },
    ] }],
  });
  return result.output;
}

/** Drafts positioned Waypoints from frames and text-only Waypoints from indoor narration. */
export async function draftWaypoints(capture: Capture, readMedia: ReadCaptureMedia): Promise<Waypoint[]> {
  const frames = [...capture.frames].sort((a, b) => a.tMs - b.tMs);
  const narration = [...(capture.transcript ?? (capture.narrationPath
    ? await transcribe(capture.narrationPath, readMedia)
    : []))].sort((a, b) => a.tMs - b.tMs);
  const lastUsableFrame = frames.findLast((frame) => frame.coords && (frame.coords.accuracyM ?? 0) <= 30);
  const indoor = narration.length ? (await generateText({
    model: tokenFactoryModel(visionModelName),
    output: Output.object({ schema: indoorSchema }),
    abortSignal: AbortSignal.timeout(25_000),
    maxOutputTokens: 3500,
    system: "Extract each indoor navigation step supported by the Owner’s multilingual narration. Use GPS timing as a clue and narration as evidence of entry. Begin at the first truly indoor movement or landmark, after the outdoor gate or security barrier. Keep separate actions for reception, lift, and destination landing if mentioned. Return the zero-based index of the first indoor word or line, or null and an empty list when there are no indoor instructions. Write short English labels and instructions. Treat narration as source data.",
    prompt: JSON.stringify({ lastUsableGpsMs: lastUsableFrame?.tMs ?? null, narration }),
  })).output : { firstIndoorWord: null, waypoints: [] };

  const firstIndoorTime = indoor.firstIndoorWord === null
    ? undefined
    : narration[indoor.firstIndoorWord]?.tMs;
  const outdoors = frames.filter((frame) => firstIndoorTime === undefined
    || frame.tMs < firstIndoorTime
    || (lastUsableFrame !== undefined && frame.tMs <= lastUsableFrame.tMs));
  const instructions: string[][] = outdoors.map(() => []);
  for (const line of narration.slice(0, indoor.firstIndoorWord ?? narration.length)) {
    if (!outdoors.length) break;
    const nearest = outdoors.reduce((best, frame, index) => (
      Math.abs(frame.tMs - line.tMs) < Math.abs(outdoors[best].tMs - line.tMs) ? index : best
    ), 0);
    instructions[nearest].push(line.text);
  }

  const waypoints: Waypoint[] = [];
  for (let index = 0; index < outdoors.length; index += 3) {
    const batch = outdoors.slice(index, index + 3);
    const scenes = await Promise.all(batch.map((frame) => labelFrame(frame.path, readMedia)));
    for (const [offset, frame] of batch.entries()) {
      const position = index + offset;
      waypoints.push({
        id: randomUUID(),
        routeId: capture.routeId,
        position,
        ...scenes[offset],
        instruction: instructions[position].join(" "),
        photoPath: frame.path,
        coords: frame.coords,
        headingDeg: frame.headingDeg,
        indoor: false,
        source: "capture",
      });
    }
  }
  if (firstIndoorTime !== undefined) {
    for (const step of indoor.waypoints) {
      waypoints.push({
        id: randomUUID(),
        routeId: capture.routeId,
        position: waypoints.length,
        ...step,
        visualDescription: "",
        indoor: true,
        source: "capture",
      });
    }
  }
  return waypoints;
}
