/** Summarizes a Route and computes geometry for following Waypoints. */
import type { AgentResponses, CallContext, LatLng, Waypoint } from "@/lib/types";

const radians = Math.PI / 180;

/** Orders Waypoints by their persisted positions. */
export function orderedWaypoints(waypoints: Waypoint[]) {
  return [...waypoints].sort((first, second) => first.position - second.position);
}

/** Measures the straight-line geographic distance between two points. */
export function distanceMeters(from: LatLng, to: LatLng) {
  const lat = (to.lat - from.lat) * radians;
  const lng = (to.lng - from.lng) * radians;
  const halfChord = Math.sin(lat / 2) ** 2
    + Math.cos(from.lat * radians) * Math.cos(to.lat * radians) * Math.sin(lng / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(halfChord)));
}

/** Returns the initial bearing of a Route segment. */
function bearingDegrees(from: LatLng, to: LatLng) {
  const longitudeDelta = (to.lng - from.lng) * radians;
  const startLat = from.lat * radians;
  const endLat = to.lat * radians;
  return Math.atan2(
    Math.sin(longitudeDelta) * Math.cos(endLat),
    Math.cos(startLat) * Math.sin(endLat) - Math.sin(startLat) * Math.cos(endLat) * Math.cos(longitudeDelta),
  ) / radians;
}

/** Describes the current Place and Route for an agent starting a call. */
export function summarizeRoute({ place, route }: CallContext): AgentResponses["start"] {
  return {
    place_name: place.name,
    opening_language: place.openingLanguage,
    delivery_notes: place.deliveryNotes,
    route_summary: orderedWaypoints(route.waypoints).map((waypoint) => waypoint.label).join(" → "),
    waypoint_count: route.waypoints.length,
  };
}

/** Builds the remaining Route instructions from the given Waypoint. */
export function getDirections(waypoints: Waypoint[], fromPosition: number): AgentResponses["get_directions"] | undefined {
  const ordered = orderedWaypoints(waypoints);
  const startIndex = ordered.findIndex((waypoint) => waypoint.position === fromPosition);
  if (startIndex < 0) return;

  const steps = ordered.slice(startIndex).map(({ position, label, instruction, coords, indoor, headingDeg }, offset) => {
    const next = ordered[startIndex + offset + 1];
    const step: AgentResponses["get_directions"]["steps"][number] = { position, label, instruction };
    if (!coords || !next?.coords || indoor || next.indoor) return step;
    const meters = distanceMeters(coords, next.coords);
    step.distance_m = Math.round(meters);

    const previous = ordered[startIndex + offset - 1];
    const approach = previous?.coords && !previous.indoor && distanceMeters(previous.coords, coords) >= 3
      ? bearingDegrees(previous.coords, coords)
      : headingDeg;
    if (approach !== undefined && meters >= 3) {
      const delta = ((bearingDegrees(coords, next.coords) - approach + 540) % 360) - 180;
      step.turn = Math.abs(delta) < 25 ? "straight" : Math.abs(delta) >= 150 ? "turn around" : delta > 0 ? "right" : "left";
    }
    return step;
  });
  return { steps, spoken: steps.map((step) => step.instruction).join(" ") };
}
