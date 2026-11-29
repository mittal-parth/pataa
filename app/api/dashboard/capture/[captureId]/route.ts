import { revalidatePath } from "next/cache";
import { z } from "zod";
import { draftCapture } from "@/lib/agent-stubs";
import { getOwnerId } from "@/lib/auth";
import { captureLimits } from "@/lib/capture-limits";
import { discardCaptureUpload, findCaptureUpload, isFrameKey, readCaptureMedia } from "@/lib/capture-upload";
import { coordinates } from "@/lib/dashboard";
import { fixtureStore } from "@/lib/store/fixture";

const frameMetadata = z.object({
  tMs: z.number().min(0).max(captureLimits.durationMs + 5_000),
  coords: coordinates.optional(),
  headingDeg: z.number().min(0).lt(360).optional(),
});

/** Returns the signed-in Owner's capture upload or an HTTP error. */
async function getUpload({ params }: { params: Promise<{ captureId: string }> }) {
  const ownerId = await getOwnerId();
  if (!ownerId) return Response.json({ error: "Sign in to access this capture." }, { status: 401 });
  const { captureId } = await params;
  const upload = findCaptureUpload(ownerId, captureId);
  return upload ?? Response.json({ error: "This capture has expired or could not be found." }, { status: 404 });
}

/** Stores a single still or the audio track from the capture screen. */
export async function PUT(request: Request, context: { params: Promise<{ captureId: string }> }) {
  const upload = await getUpload(context);
  if (upload instanceof Response) return upload;
  if (upload.capture.status !== "uploading") return Response.json({ error: "This walk has already been submitted." }, { status: 409 });

  const key = new URL(request.url).searchParams.get("file") ?? "";
  const narration = key === "narration";
  const type = (request.headers.get("content-type") ?? "").split(";")[0];
  if (narration ? !["audio/webm", "audio/mp4", "audio/ogg", "audio/aac"].includes(type) : !isFrameKey(key) || type !== "image/jpeg") {
    return Response.json({ error: "Unsupported capture media." }, { status: 415 });
  }

  let metadata: unknown;
  try {
    metadata = JSON.parse(request.headers.get("x-frame-metadata") ?? "null");
  } catch {
    return Response.json({ error: "Invalid frame metadata." }, { status: 400 });
  }
  const parsed = frameMetadata.safeParse(metadata);
  if (!narration && !parsed.success) return Response.json({ error: "Invalid frame metadata." }, { status: 400 });

  const blob = await readCaptureMedia(request, type, narration ? captureLimits.narrationBytes : captureLimits.frameBytes);
  if (!blob) return Response.json({ error: "The capture file was empty or exceeded the upload limit." }, { status: 413 });
  if (upload.capture.status !== "uploading" || findCaptureUpload(upload.ownerId, upload.capture.id) !== upload) {
    return Response.json({ error: "This capture is closed." }, { status: 409 });
  }

  const mediaPath = `/api/dashboard/capture/${upload.capture.id}?file=${key}`;
  upload.media.set(key, blob);
  if (narration) upload.capture.narrationPath = mediaPath;
  if (!narration && parsed.success) {
    const frame = { ...parsed.data, path: mediaPath };
    const index = upload.capture.frames.findIndex(({ path }) => path === mediaPath);
    if (index === -1) upload.capture.frames.push(frame);
    else upload.capture.frames[index] = frame;
  }
  return new Response(null, { status: 204 });
}

/** Completes the uploaded Capture and returns the URL of its fixture draft. */
export async function PATCH(_request: Request, context: { params: Promise<{ captureId: string }> }) {
  const upload = await getUpload(context);
  if (upload instanceof Response) return upload;
  const { placeId, capture } = upload;
  const base = `/places/${placeId}`;
  const editorPath = `${base}/routes/${capture.routeId}`;
  if (capture.status === "drafted") return Response.json({ editorPath });
  if (capture.status !== "uploading") return Response.json({ error: "This walk is currently drafting." }, { status: 409 });
  if (!capture.frames.length || !capture.narrationPath) return Response.json({ error: "Record at least one frame and an audio track." }, { status: 400 });

  capture.status = "drafting";
  await fixtureStore.saveCapture(capture);
  try {
    await fixtureStore.saveRoute(draftCapture(capture, placeId));
    capture.status = "drafted";
    upload.expiresAt = Infinity;
    await fixtureStore.saveCapture(capture);
  } catch {
    capture.status = "uploading";
    await fixtureStore.saveCapture(capture);
    return Response.json({ error: "Couldn’t prepare this draft. Try again." }, { status: 500 });
  }
  revalidatePath(base);
  return Response.json({ editorPath });
}

/** Returns one uploaded still or narration track to its Owner. */
export async function GET(request: Request, context: { params: Promise<{ captureId: string }> }) {
  const upload = await getUpload(context);
  if (upload instanceof Response) return upload;
  const file = new URL(request.url).searchParams.get("file");
  const blob = file ? upload.media.get(file) : undefined;
  if (!blob) return new Response(null, { status: 404 });
  return new Response(blob, { headers: { "Content-Type": blob.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

/** Cancels an unfinished upload without creating a Route. */
export async function DELETE(_request: Request, context: { params: Promise<{ captureId: string }> }) {
  const upload = await getUpload(context);
  if (upload instanceof Response) return upload;
  discardCaptureUpload(upload.ownerId, upload.capture.id);
  return new Response(null, { status: 204 });
}
