import type { Capture, GuidanceCall, Place, Route, ToolCallLog } from "@/lib/types";

/** Persistence boundary used by the dashboard and agent pipeline. */
export interface Store {
  listPlaces(ownerId: string): Promise<Place[]>;
  getPlace(id: string): Promise<Place | undefined>;
  savePlace(place: Place): Promise<void>;
  listRoutes(placeId: string): Promise<Route[]>;
  getRoute(id: string): Promise<Route | undefined>;
  saveRoute(route: Route): Promise<void>;
  getCapture(id: string): Promise<Capture | undefined>;
  saveCapture(capture: Capture): Promise<void>;
  listCalls(placeId: string): Promise<GuidanceCall[]>;
  getCall(id: string): Promise<GuidanceCall | undefined>;
  getCallByInteractionId(interactionId: string): Promise<GuidanceCall | undefined>;
  saveCall(call: GuidanceCall): Promise<void>;
  logToolCall(log: ToolCallLog): Promise<void>;
  listToolCalls(callId: string): Promise<ToolCallLog[]>;
}
