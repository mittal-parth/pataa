/** Verifies the Store and capture lifecycle against a migrated, disposable Supabase stack. */
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import {
  beginCapture, discardCaptureUpload, downloadCaptureMedia, findCaptureUpload, finishCapture, saveCaptureMedia,
} from "@/lib/capture-upload";
import { draftCapture } from "@/lib/agent-stubs";
import type { GuidanceCall, Place, Route, ToolCallLog } from "@/lib/types";
import { SupabaseStore } from "./supabase";
import type { StoreDatabase } from "./types";

test.skipIf(process.env.PATAA_TEST_SUPABASE !== "1")("persists the full Store contract and isolates Owners", async () => {
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_SECRET_KEY: secret } = process.env;
  if (!url || !key || !secret || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("Point the integration test at a disposable local Supabase stack.");
  }
  const auth = { persistSession: false, autoRefreshToken: false };
  const service = new SupabaseStore(createClient<StoreDatabase>(url, secret, { auth }));

  /** Creates a fresh local Owner and an RLS-scoped Store. */
  async function createOwner() {
    const email = `${randomUUID()}@example.com`;
    const password = randomUUID();
    const { data, error } = await service.client.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw new Error(`Could not seed local test user: ${error?.message}`);
    const client = createClient<StoreDatabase>(url!, key!, { auth });
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw new Error(signedIn.error.message);
    return { id: data.user.id, store: new SupabaseStore(client) };
  }

  const owner = await createOwner();
  const other = await createOwner();
  const { store } = owner;
  const place: Place = {
    id: randomUUID(), ownerId: owner.id, name: "Front gate",
    deliveryNotes: "Keep left.", openingLanguage: "kn-IN", pin: { lat: 12.96, lng: 77.64, accuracyM: 0 },
  };

  try {
    await store.savePlace(place);
    expect(await service.getPlace(place.id)).toEqual(place);
    expect(await store.listPlaces(owner.id)).toEqual([place]);
    expect(await other.store.listPlaces(owner.id)).toEqual([]);
    expect(await other.store.getPlace(place.id)).toBeUndefined();
    await expect(other.store.savePlace({ ...place, name: "Not my Place" })).rejects.toThrow();
    await expect(beginCapture(other.store, place.id)).rejects.toThrow();

    const route: Route = { id: randomUUID(), placeId: place.id, name: "Front gate to door", status: "ready", waypoints: [] };
    route.waypoints = [
      { id: randomUUID(), routeId: route.id, position: 1, label: "Door", instruction: "Knock", visualDescription: "", indoor: true, source: "manual" },
      { id: randomUUID(), routeId: route.id, position: 0, label: "Gate", instruction: "Walk in", visualDescription: "Blue", indoor: false, source: "capture", coords: place.pin, headingDeg: 0 },
    ];
    await store.saveRoute(route);
    expect(await store.getRoute(route.id)).toEqual({ ...route, waypoints: [...route.waypoints].reverse() });
    await expect(other.store.saveRoute(route)).rejects.toThrow();
    expect(await other.store.getRoute(route.id)).toBeUndefined();

    const updated = { ...route, name: "Edited", waypoints: route.waypoints.map((waypoint, position) => ({ ...waypoint, position })) };
    await store.saveRoute(updated);
    expect(await store.listRoutes(place.id)).toEqual([updated]);
    await expect(store.saveRoute({
      ...updated, name: "Should roll back", waypoints: updated.waypoints.map((waypoint) => ({ ...waypoint, position: 0 })),
    })).rejects.toThrow();
    expect(await store.getRoute(route.id)).toEqual(updated);

    const call: GuidanceCall = {
      id: randomUUID(), placeId: place.id, routeId: route.id, mode: "dashboard_test", status: "created",
      createdAt: new Date().toISOString(),
    };
    await store.saveCall(call);
    expect(await service.getCall(call.id)).toMatchObject({ status: "created" });
    const completed: GuidanceCall = { ...call, status: "completed", durationS: 0, sarvamInteractionId: randomUUID() };
    await service.saveCall(completed);
    expect(await service.getCallByInteractionId(completed.sarvamInteractionId!)).toMatchObject({ ...completed, createdAt: expect.any(String) });
    expect(await store.listCalls(place.id)).toHaveLength(1);
    expect(await other.store.getCall(call.id)).toBeUndefined();

    const log: ToolCallLog = {
      id: randomUUID(), callId: call.id, tool: "start", input: { call_id: call.id }, output: "directions", latencyMs: 10, createdAt: call.createdAt,
    };
    await expect(store.logToolCall(log)).rejects.toThrow();
    await service.logToolCall(log);
    expect(await store.listToolCalls(call.id)).toEqual([expect.objectContaining({ ...log, createdAt: expect.any(String) })]);
    expect(await other.store.listToolCalls(call.id)).toEqual([]);

    const captureId = await beginCapture(store, place.id);
    const capture = (await findCaptureUpload(store, owner.id, captureId))!;
    expect(await store.getRoute(capture.capture.routeId)).toBeUndefined();
    expect(await other.store.getCapture(captureId)).toBeUndefined();
    const frame = new Blob(["example still"], { type: "image/jpeg" });
    const audio = new Blob(["example narration"], { type: "audio/webm" });
    await Promise.all([
      saveCaptureMedia(store, capture, "1", frame, { tMs: 30, coords: place.pin }),
      saveCaptureMedia(store, capture, "0", frame, { tMs: 10, coords: place.pin, headingDeg: 0 }),
      saveCaptureMedia(store, capture, "0", frame, { tMs: 10, coords: place.pin, headingDeg: 0 }),
      saveCaptureMedia(store, capture, "narration", audio),
    ]);
    const ready = (await service.getCapture(captureId))!;
    expect(ready.frames).toHaveLength(2);
    const draft = draftCapture(ready, place.id);
    expect(await finishCapture(store, { ...ready, frames: [] }, draft.waypoints)).toBe(false);
    expect(await finishCapture(store, ready, draft.waypoints)).toBe(true);
    expect(await finishCapture(store, ready, draft.waypoints)).toBe(true);
    expect(await store.getRoute(draft.id)).toEqual(draft);
    expect(await store.getCapture(captureId)).toMatchObject({ status: "drafted" });
    await service.saveCapture({ ...ready, status: "drafted", transcript: [{ tMs: 10, text: "Walk in" }] });
    expect(await store.getCapture(captureId)).toMatchObject({ transcript: [{ tMs: 10, text: "Walk in" }] });
    const framePath = draft.waypoints[0].photoPath!;
    expect(await (await downloadCaptureMedia(store.client, framePath)).text()).toBe("example still");
    expect(await (await downloadCaptureMedia(service.client, ready.narrationPath!)).text()).toBe("example narration");
    await expect(downloadCaptureMedia(other.store.client, framePath)).rejects.toThrow();
    expect(await discardCaptureUpload(store, captureId)).toBe(false);

    const abandonedId = await beginCapture(store, place.id);
    const abandoned = (await findCaptureUpload(store, owner.id, abandonedId))!;
    await saveCaptureMedia(store, abandoned, "0", frame, { tMs: 0 });
    const abandonedFile = (await store.getCapture(abandonedId))!.frames[0].path;
    expect(await discardCaptureUpload(store, abandonedId)).toBe(true);
    expect(await store.getCapture(abandonedId)).toBeUndefined();
    await expect(downloadCaptureMedia(service.client, abandonedFile)).rejects.toThrow();
  } finally {
    // Storage's bucket rows cannot be removed directly through SQL and may block deleting their owner.
    for (const bucket of ["frames", "narration"]) {
      const files = await service.client.storage.from(bucket).listV2({ prefix: `${owner.id}/` });
      const keys = files.data?.objects?.flatMap(({ key }) => key ? [key] : []) ?? [];
      if (keys.length) await service.client.storage.from(bucket).remove(keys);
    }
    await Promise.all([service.client.auth.admin.deleteUser(owner.id), service.client.auth.admin.deleteUser(other.id)]);
  }
}, 30_000);
