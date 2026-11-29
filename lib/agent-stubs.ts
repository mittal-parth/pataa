/** Placeholder Capture and Guidance call operations used by the dashboard. */
import { randomUUID } from "node:crypto";
import type { Store } from "@/lib/store";
import type { Capture, Route } from "@/lib/types";

/** Exercises the outbound call contract without contacting a phone provider. */
export async function placeCall(callId: string, driverPhone: string, store: Store) {
  const call = await store.getCall(callId);
  if (call?.mode !== "phone" || call.driverPhone !== driverPhone) {
    throw new Error("Phone call record not found");
  }
}

/** Builds editable placeholders around real capture frames until drafting is connected. */
export function draftCapture(capture: Capture, placeId: string): Route {
  return {
    id: capture.routeId,
    placeId,
    name: "Recorded walk",
    status: "draft",
    waypoints: [...capture.frames].sort((first, second) => first.tMs - second.tMs).map((frame, position) => ({
      id: randomUUID(),
      routeId: capture.routeId,
      position,
      label: position === 0 ? "Start" : `Waypoint ${position + 1}`,
      instruction: "",
      visualDescription: "",
      coords: frame.coords,
      photoPath: frame.path,
      headingDeg: frame.headingDeg,
      indoor: false,
      source: "capture",
    })),
  };
}
