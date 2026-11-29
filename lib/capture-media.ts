/** Defines the private object keys shared by capture recording, the editor, and drafting. */
import { captureLimits } from "@/lib/capture-limits";

/** Recognizes frame slots; narration uses a separate named slot. */
export function isFrameKey(value: string) {
  return /^(0|[1-9]\d{0,2})$/.test(value) && Number(value) < captureLimits.frameCount;
}

/** Parses a persisted capture key without treating fixture filenames as private objects. */
export function parseCaptureObjectPath(path: string) {
  const [bucket, ownerId, captureId, file, objectName, ...extra] = path.split("/");
  const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
  if (extra.length || !uuid.test(ownerId) || !uuid.test(captureId) || !/^[\da-f-]{36}\.[a-z]+$/.test(objectName)) return;
  if (!(bucket === "frames" && isFrameKey(file)) && !(bucket === "narration" && file === "narration")) return;
  return { bucket, ownerId, captureId, file, objectKey: `${ownerId}/${captureId}/${file}/${objectName}` };
}

/** Resolves a private capture still or bundled sample photo for the Route editor. */
export function waypointPhotoUrl(path: string | undefined) {
  if (!path) return;
  const object = parseCaptureObjectPath(path);
  if (object?.bucket === "frames") return `/api/dashboard/capture/${object.captureId}?file=${object.file}`;
  if (/^frames\/[^/]+$/.test(path)) return `/api/dashboard/fixture/${encodeURIComponent(path.slice("frames/".length))}`;
}
