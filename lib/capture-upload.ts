/** Saves private capture media and coordinates the upload lifecycle in Supabase. */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCaptureObjectPath } from "@/lib/capture-media";
import { storeResult, type SupabaseStore } from "@/lib/store/supabase";
import type { Capture, CaptureFrame, CaptureUpload, Waypoint } from "@/lib/types";

const mediaExtensions: Record<string, string> = {
  "image/jpeg": "jpg", "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/aac": "aac",
};

/** Starts a durable Capture and reserves its Route in one transaction. */
export async function beginCapture(store: SupabaseStore, placeId: string) {
  const id = randomUUID();
  storeResult(await store.client.rpc("store_begin_capture", {
    p_capture_id: id, p_route_id: randomUUID(), p_place_id: placeId,
  }));
  return id;
}

/** Loads a Capture and its Place using the Owner's RLS-scoped connection. */
export async function findCaptureUpload(store: SupabaseStore, ownerId: string, id: string): Promise<CaptureUpload | undefined> {
  const capture = await store.getCapture(id);
  if (!capture) return;
  const parent = storeResult(await store.client.from("routes").select("place_id").eq("id", capture.routeId).maybeSingle());
  if (parent) return { ownerId, placeId: parent.place_id, capture };
}

/** Resolves the accepted object for one media slot. */
export function captureMediaPath(capture: Capture, file: string) {
  return file === "narration" ? capture.narrationPath :
    capture.frames.find(({ path }) => parseCaptureObjectPath(path)?.file === file)?.path;
}

/** Downloads a private Capture object, using the caller's Owner or agent credentials. */
export async function downloadCaptureMedia(client: Pick<SupabaseClient, "storage">, path: string) {
  const object = parseCaptureObjectPath(path);
  if (!object) throw new Error("Invalid capture object path");
  const { data, error } = await client.storage.from(object.bucket).download(object.objectKey);
  if (error || !data) throw new Error("Could not download capture media");
  return data;
}

/** Removes objects no longer referenced by a Capture. */
async function removeCaptureMedia(client: Pick<SupabaseClient, "storage">, paths: string[]) {
  for (const bucket of ["frames", "narration"]) {
    const keys = paths.flatMap((path) => {
      const object = parseCaptureObjectPath(path);
      return object?.bucket === bucket ? [object.objectKey] : [];
    });
    if (keys.length) {
      const { error } = await client.storage.from(bucket).remove(keys);
      if (error) console.error("Could not remove unreferenced capture media", bucket);
    }
  }
}

/** Saves the file before registering its private object key against the Capture. */
export async function saveCaptureMedia(
  store: SupabaseStore, upload: CaptureUpload, file: string, blob: Blob, frame?: Omit<CaptureFrame, "path">,
) {
  const bucket = file === "narration" ? "narration" : "frames";
  const objectKey = `${upload.ownerId}/${upload.capture.id}/${file}/${randomUUID()}.${mediaExtensions[blob.type]}`;
  const path = `${bucket}/${objectKey}`;
  const { error } = await store.client.storage.from(bucket).upload(objectKey, blob, { contentType: blob.type });
  if (error) throw new Error("Could not upload capture media");

  const result = storeResult(await store.client.rpc("store_record_capture_media", {
    p_id: upload.capture.id, p_slot: file, p_path: path, p_frame: frame ?? null,
  }));
  // Remove only objects the DB definitely did not accept; a network error may hide a committed write.
  if (result !== "saved") await removeCaptureMedia(store.client, [path]);
  return result !== "closed";
}

/** Publishes the draft and completed Capture together so the editor never observes a partial draft. */
export async function finishCapture(store: SupabaseStore, capture: Capture, waypoints: Waypoint[]) {
  return storeResult(await store.client.rpc("store_finish_capture", {
    p_id: capture.id, p_frames: capture.frames, p_narration_path: capture.narrationPath ?? null, p_waypoints: waypoints,
  }));
}

/** Cancels an unfinished upload and releases its registered private media. */
export async function discardCaptureUpload(store: SupabaseStore, id: string) {
  const paths = storeResult(await store.client.rpc("store_cancel_capture", { p_id: id }));
  if (!paths) return false;
  await removeCaptureMedia(store.client, paths);
  return true;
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
