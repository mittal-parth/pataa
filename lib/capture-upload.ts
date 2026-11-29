/** Holds private capture media next to the process-local dashboard fixtures. */
import { randomUUID } from "node:crypto";
import { captureLimits } from "@/lib/capture-limits";
import type { CaptureUpload } from "@/lib/types";

const processState = globalThis as typeof globalThis & { pataaCaptureUploads?: Map<string, CaptureUpload> };
const uploads = processState.pataaCaptureUploads ??= new Map<string, CaptureUpload>();
const uploadLifetimeMs = 30 * 60 * 1000;

/** Allocates an upload scoped to the signed-in Owner and Place. */
export function beginCapture(ownerId: string, placeId: string) {
  const now = Date.now();
  for (const [id, upload] of uploads) {
    if (upload.expiresAt < now) uploads.delete(id);
  }
  if (uploads.size >= 12) return;
  const id = randomUUID();
  uploads.set(id, {
    ownerId, placeId,
    capture: { id, routeId: randomUUID(), status: "uploading", frames: [] },
    media: new Map(),
    expiresAt: now + uploadLifetimeMs,
  });
  return id;
}

/** Finds a capture and its private media for the owning account. */
export function findCaptureUpload(ownerId: string, id: string) {
  const upload = uploads.get(id);
  return upload?.ownerId === ownerId && upload.expiresAt >= Date.now() ? upload : undefined;
}

/** Releases an unfinished capture and its media. */
export function discardCaptureUpload(ownerId: string, id: string) {
  if (findCaptureUpload(ownerId, id)?.capture.status === "uploading") uploads.delete(id);
}

/** Reads upload bytes while enforcing the media size limit. */
export async function readCaptureMedia(request: Request, type: string, limit: number) {
  if (!request.body || Number(request.headers.get("content-length")) > limit) return;
  const reader = request.body.getReader();
  const chunks: BlobPart[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return;
    }
    chunks.push(new Uint8Array(value));
  }
  return total ? new Blob(chunks, { type }) : undefined;
}

/** Identifies the permitted frame keys and reserves a separate narration key. */
export function isFrameKey(value: string) {
  return /^(0|[1-9]\d{0,2})$/.test(value) && Number(value) < captureLimits.frameCount;
}
