import { revalidatePath } from "next/cache";
import { z } from "zod";
import { draftCapture } from "@/lib/agent-stubs";
import { draftWaypoints } from "@/lib/agent/draft";
import { getOwnerId } from "@/lib/auth";
import { captureLimits } from "@/lib/capture-limits";
import { isFrameKey } from "@/lib/capture-media";
import {
  captureMediaPath, discardCaptureUpload, downloadCaptureMedia, findCaptureUpload, finishCapture,
  readCaptureMedia, saveCaptureMedia,
} from "@/lib/capture-upload";
import { coordinates } from "@/lib/dashboard";
import { getDashboardStore } from "@/lib/store/server";
import type { Waypoint } from "@/lib/types";

export const maxDuration = 300;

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
  const store = await getDashboardStore();
  const upload = await findCaptureUpload(store, ownerId, captureId);
  return upload ? { store, upload } : Response.json({ error: "This capture could not be found." }, { status: 404 });
}

/** Stores a single still or the audio track from the capture screen. */
export async function PUT(request: Request, context: { params: Promise<{ captureId: string }> }) {
  const access = await getUpload(context);
  if (access instanceof Response) return access;
  const { store, upload } = access;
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
  if (captureMediaPath(upload.capture, key)) return new Response(null, { status: 204 });

  const blob = await readCaptureMedia(request, type, narration ? captureLimits.narrationBytes : captureLimits.frameBytes);
  if (!blob) return Response.json({ error: "The capture file was empty or exceeded the upload limit." }, { status: 413 });
  if (!(await saveCaptureMedia(store, upload, key, blob, parsed.data))) {
    return Response.json({ error: "This capture is closed." }, { status: 409 });
  }
  return new Response(null, { status: 204 });
}

/** Drafts Waypoints from the Owner's uploaded media and opens the Route editor. */
export async function PATCH(_request: Request, context: { params: Promise<{ captureId: string }> }) {
  const access = await getUpload(context);
  if (access instanceof Response) return access;
  const { store, upload: { placeId, capture } } = access;
  const base = `/places/${placeId}`;
  const editorPath = `${base}/routes/${capture.routeId}`;
  if (capture.status === "drafted") return Response.json({ editorPath });
  if (capture.status !== "uploading") return Response.json({ error: "This walk is currently drafting." }, { status: 409 });
  if (!capture.frames.length || !capture.narrationPath) return Response.json({ error: "Record at least one frame and an audio track." }, { status: 400 });

  let waypoints: Waypoint[];
  try {
    waypoints = await draftWaypoints(capture, async (path) => {
      const media = await downloadCaptureMedia(store.client, path);
      return { data: new Uint8Array(await media.arrayBuffer()), mediaType: media.type };
    });
    if (!waypoints.length) throw new Error("No Waypoints were generated");
  } catch {
    waypoints = draftCapture(capture, placeId).waypoints;
  }

  try {
    if (!(await finishCapture(store, capture, waypoints))) {
      return Response.json({ error: "The capture changed before the draft could be saved. Try again." }, { status: 409 });
    }
  } catch {
    return Response.json({ error: "Couldn’t prepare this draft. Try again." }, { status: 500 });
  }
  revalidatePath(base);
  return Response.json({ editorPath });
}

/** Returns one uploaded still or narration track to its Owner. */
export async function GET(request: Request, context: { params: Promise<{ captureId: string }> }) {
  const access = await getUpload(context);
  if (access instanceof Response) return access;
  const { store, upload } = access;
  const file = new URL(request.url).searchParams.get("file");
  const path = file && captureMediaPath(upload.capture, file);
  if (!path) return new Response(null, { status: 404 });
  const blob = await downloadCaptureMedia(store.client, path);
  return new Response(blob, { headers: { "Content-Type": blob.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

/** Cancels an unfinished upload without publishing a Route. */
export async function DELETE(_request: Request, context: { params: Promise<{ captureId: string }> }) {
  const access = await getUpload(context);
  if (access instanceof Response) return access;
  if (!(await discardCaptureUpload(access.store, access.upload.capture.id))) {
    return Response.json({ error: "This capture is already closed." }, { status: 409 });
  }
  return new Response(null, { status: 204 });
}
