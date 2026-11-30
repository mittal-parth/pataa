/** Placeholder Capture drafting used by the dashboard. */
import { randomUUID } from "node:crypto";
import type { Capture, Route } from "@/lib/types";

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
