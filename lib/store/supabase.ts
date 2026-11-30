/** Maps the shared Store contract to PostgREST tables and transactional writes. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Capture, GuidanceCall, Place, Route, ToolCallLog } from "@/lib/types";
import type { Store } from "./index";
import type { CallRow, PlaceCoverRow, PlaceRow, RouteRow, StoreDatabase } from "./types";

/** Distinguishes a missing row from a failed database operation. */
export function storeResult<T>({ data, error }: { data: T; error: { code?: string } | null }): T {
  if (error) throw new Error(`Supabase store request failed (${error.code || "unknown error"})`);
  return data;
}

/** Converts a persisted Place into the Owner-facing contract. */
function placeFromRow(row: PlaceRow): Place {
  return {
    id: row.id, ownerId: row.owner_id, name: row.name, pin: row.pin,
    openingLanguage: row.opening_language, deliveryNotes: row.delivery_notes,
  };
}

/** Converts the Route projection including all ordered Waypoints. */
function routeFromRow({ place_id, ...route }: RouteRow): Route {
  return { ...route, placeId: place_id };
}

/** Converts a persisted Guidance call for the dashboard or agent. */
function callFromRow(row: CallRow): GuidanceCall {
  return {
    id: row.id, placeId: row.place_id, routeId: row.route_id, mode: row.mode, status: row.status,
    driverPhone: row.driver_phone ?? undefined, sarvamInteractionId: row.sarvam_interaction_id ?? undefined,
    durationS: row.duration_s ?? undefined, createdAt: row.created_at,
  };
}

/** Shared database implementation for both Owner sessions and the authenticated agent. */
export class SupabaseStore implements Store {
  constructor(readonly client: SupabaseClient<StoreDatabase>) {}

  /** Lists the Owner's Places. */
  async listPlaces(ownerId: string) {
    const rows = storeResult(await this.client.from("store_places").select().eq("owner_id", ownerId)
      .order("name").order("id"));
    return (rows ?? []).map(placeFromRow);
  }

  /** Loads one cover per Place without fetching complete walks or their media. */
  async listPlaceCovers(ownerId: string) {
    const rows = storeResult(await this.client.from("places")
      .select("id,routes!inner(waypoints!inner(photo_path))").eq("owner_id", ownerId)
      .eq("routes.capture_pending", false).not("routes.waypoints.photo_path", "is", null)
      .order("id", { referencedTable: "routes" }).limit(1, { referencedTable: "routes" })
      .order("position", { referencedTable: "routes.waypoints" }).limit(1, { referencedTable: "routes.waypoints" })
      .overrideTypes<PlaceCoverRow[], { merge: false }>());
    return new Map((rows ?? []).map((row) => [row.id, row.routes[0]?.waypoints[0]?.photo_path]));
  }

  /** Loads a visible Place. */
  async getPlace(id: string) {
    if (!z.uuid().safeParse(id).success) return;
    const row = storeResult(await this.client.from("store_places").select().eq("id", id)
      .maybeSingle());
    return row ? placeFromRow(row) : undefined;
  }

  /** Persists a Place pin including optional GPS accuracy. */
  async savePlace(place: Place) {
    storeResult(await this.client.from("places").upsert({
      id: place.id, owner_id: place.ownerId, name: place.name,
      pin: `SRID=4326;POINT(${place.pin.lng} ${place.pin.lat})`, pin_accuracy_m: place.pin.accuracyM ?? null,
      opening_language: place.openingLanguage, delivery_notes: place.deliveryNotes,
    }));
  }

  /** Lists editor-visible Routes and their Waypoints. */
  async listRoutes(placeId: string) {
    const rows = storeResult(await this.client.from("store_routes").select().eq("place_id", placeId)
      .order("name").order("id"));
    return (rows ?? []).map(routeFromRow);
  }

  /** Loads one published-to-editor Route. */
  async getRoute(id: string) {
    if (!z.uuid().safeParse(id).success) return;
    const row = storeResult(await this.client.from("store_routes").select().eq("id", id)
      .maybeSingle());
    return row ? routeFromRow(row) : undefined;
  }

  /** Saves the Route and replaces its ordered Waypoints atomically. */
  async saveRoute(route: Route) {
    storeResult(await this.client.rpc("store_save_route", {
      p_id: route.id, p_place_id: route.placeId, p_name: route.name, p_status: route.status, p_waypoints: route.waypoints,
    }));
  }

  /** Loads Capture media references and drafting state. */
  async getCapture(id: string): Promise<Capture | undefined> {
    if (!z.uuid().safeParse(id).success) return;
    const row = storeResult(await this.client.from("captures").select().eq("id", id)
      .maybeSingle());
    return row ? {
      id: row.id, routeId: row.route_id, status: row.status, frames: row.frames,
      narrationPath: row.narration_path ?? undefined, transcript: row.transcript ?? undefined,
    } : undefined;
  }

  /** Persists the Capture as it moves through drafting. */
  async saveCapture(capture: Capture) {
    storeResult(await this.client.from("captures").upsert({
      id: capture.id, route_id: capture.routeId, status: capture.status, frames: capture.frames,
      narration_path: capture.narrationPath ?? null, transcript: capture.transcript ?? null,
    }));
  }

  /** Lists the newest calls for a Place. */
  async listCalls(placeId: string) {
    const rows = storeResult(await this.client.from("guidance_calls").select().eq("place_id", placeId)
      .order("created_at", { ascending: false }).order("id"));
    return (rows ?? []).map(callFromRow);
  }

  /** Finds a Guidance call by either application or provider identity. */
  private async lookupCall(key: "id" | "sarvam_interaction_id", value: string) {
    const row = storeResult(await this.client.from("guidance_calls").select().eq(key, value)
      .maybeSingle());
    return row ? callFromRow(row) : undefined;
  }

  /** Loads a Guidance call by its Pataa ID. */
  async getCall(id: string) {
    return z.uuid().safeParse(id).success ? this.lookupCall("id", id) : undefined;
  }

  /** Resolves a completion event's Sarvam interaction ID. */
  async getCallByInteractionId(interactionId: string) {
    return this.lookupCall("sarvam_interaction_id", interactionId);
  }

  /** Persists a Guidance call and its provider status. */
  async saveCall(call: GuidanceCall) {
    storeResult(await this.client.from("guidance_calls").upsert({
      id: call.id, place_id: call.placeId, route_id: call.routeId, mode: call.mode,
      status: call.status, driver_phone: call.driverPhone ?? null, sarvam_interaction_id: call.sarvamInteractionId ?? null,
      duration_s: call.durationS ?? null, created_at: call.createdAt,
    }));
  }

  /** Appends an authenticated agent tool request and its outcome. */
  async logToolCall(log: ToolCallLog) {
    storeResult(await this.client.from("tool_call_logs").insert({
      id: log.id, call_id: log.callId, tool: log.tool, input: log.input, output: log.output,
      latency_ms: log.latencyMs, created_at: log.createdAt,
    }));
  }

  /** Lists the ordered tool history for a Guidance call. */
  async listToolCalls(callId: string) {
    const rows = storeResult(await this.client.from("tool_call_logs").select().eq("call_id", callId)
      .order("created_at").order("id"));
    return (rows ?? []).map(({ call_id, latency_ms, created_at, ...log }) => ({
      ...log, callId: call_id, latencyMs: latency_ms, createdAt: created_at,
    }));
  }
}
