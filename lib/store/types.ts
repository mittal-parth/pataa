/** PostgREST projections used by the Supabase Store. */
import type { Capture, GuidanceCall, Place, Route, ToolCallLog } from "@/lib/types";

export type PlaceRow = {
  id: Place["id"];
  owner_id: Place["ownerId"];
  name: Place["name"];
  pin: Place["pin"];
  opening_language: Place["openingLanguage"];
  delivery_notes: Place["deliveryNotes"];
};

/** First available frame on a visible route for a saved-place card. */
export type PlaceCoverRow = { id: string; routes: { waypoints: { photo_path: string }[] }[] };

export type RouteRow = Omit<Route, "placeId"> & { place_id: Route["placeId"] };

export type CaptureRow = Pick<Capture, "id" | "status" | "frames"> & {
  route_id: Capture["routeId"];
  narration_path: NonNullable<Capture["narrationPath"]> | null;
  transcript: NonNullable<Capture["transcript"]> | null;
};

export type CallRow = Pick<GuidanceCall, "id" | "mode" | "status"> & {
  place_id: GuidanceCall["placeId"];
  route_id: GuidanceCall["routeId"];
  driver_phone: NonNullable<GuidanceCall["driverPhone"]> | null;
  sarvam_interaction_id: NonNullable<GuidanceCall["sarvamInteractionId"]> | null;
  duration_s: NonNullable<GuidanceCall["durationS"]> | null;
  created_at: GuidanceCall["createdAt"];
};

export type ToolLogRow = Pick<ToolCallLog, "id" | "tool" | "input" | "output"> & {
  call_id: ToolCallLog["callId"];
  latency_ms: ToolCallLog["latencyMs"];
  created_at: ToolCallLog["createdAt"];
};

/** Minimal schema for the tables, views, and RPCs the app uses. */
export type StoreDatabase = {
  public: {
    Tables: {
      places: StoreTable<Omit<PlaceRow, "pin"> & { pin: string; pin_accuracy_m: number | null }>;
      routes: StoreTable<Omit<RouteRow, "waypoints"> & { capture_pending: boolean }>;
      captures: StoreTable<CaptureRow>;
      guidance_calls: StoreTable<CallRow>;
      tool_call_logs: StoreTable<ToolLogRow>;
    };
    Views: {
      store_places: { Row: PlaceRow; Relationships: [] };
      store_routes: { Row: RouteRow; Relationships: [] };
    };
    Functions: {
      store_save_route: {
        Args: { p_id: string; p_place_id: string; p_name: string; p_status: Route["status"]; p_waypoints: Route["waypoints"] };
        Returns: undefined;
      };
      store_begin_capture: {
        Args: { p_capture_id: string; p_route_id: string; p_place_id: string };
        Returns: undefined;
      };
      store_record_capture_media: {
        Args: { p_id: string; p_slot: string; p_path: string; p_frame: Omit<Capture["frames"][number], "path"> | null };
        Returns: "closed" | "exists" | "saved";
      };
      store_finish_capture: {
        Args: { p_id: string; p_frames: Capture["frames"]; p_narration_path: string | null; p_waypoints: Route["waypoints"] };
        Returns: boolean;
      };
      store_cancel_capture: { Args: { p_id: string }; Returns: string[] | null };
    };
  };
};

type StoreTable<Row> = { Row: Row; Insert: Row; Update: Partial<Row>; Relationships: [] };
