/** Domain and wire contracts shared by the dashboard, store and agent pipeline. */
export const sarvamLanguages = [
  "as-IN", "bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN",
  "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN",
] as const;

export type SarvamLanguage = (typeof sarvamLanguages)[number];

export type LatLng = { lat: number; lng: number; accuracyM?: number };

export type Place = {
  id: string;
  ownerId: string;
  name: string;
  pin: LatLng;
  openingLanguage: SarvamLanguage;
  deliveryNotes: string;
};

export type Route = {
  id: string;
  placeId: string;
  name: string;
  status: "draft" | "ready";
  waypoints: Waypoint[];
};

export type Waypoint = {
  id: string;
  routeId: string;
  /** Zero-based order. Position zero is the Start. */
  position: number;
  label: string;
  instruction: string;
  visualDescription: string;
  photoPath?: string;
  coords?: LatLng;
  headingDeg?: number;
  indoor: boolean;
  source: "capture" | "manual";
};

export type CaptureFrame = {
  path: string;
  tMs: number;
  coords?: LatLng;
  headingDeg?: number;
};

export type Capture = {
  id: string;
  routeId: string;
  status: "uploading" | "drafting" | "drafted" | "failed";
  frames: CaptureFrame[];
  narrationPath?: string;
  transcript?: { tMs: number; text: string }[];
};

export type GuidanceCall = {
  id: string;
  placeId: string;
  routeId: string;
  mode: "phone" | "browser" | "dashboard_test";
  driverPhone?: string;
  status: "created" | "dialing" | "in_progress" | "completed" | "failed";
  sarvamInteractionId?: string;
  durationS?: number;
  createdAt: string;
};

export type BrowserVoiceSession = {
  callId: string;
  url: string;
  openingLanguage: string;
};

export type BrowserVoiceResult = {
  callId: string;
  interactionId?: string;
  durationS?: number;
};

export type BrowserVoiceEvents = {
  connected: () => void;
  ended: (error?: string) => void;
  inputLevel: (level: number) => void;
  saved: () => void;
};

export type BrowserVoiceMessage = {
  type?: string;
  interaction_id?: string;
  audio_base64?: string;
  sample_rate?: number;
  event_id?: number;
};

export type ToolCallLog = {
  id: string;
  callId: string;
  tool: "start" | "locate_driver" | "get_directions";
  input: unknown;
  output: unknown;
  latencyMs: number;
  createdAt: string;
};

export const locationRetryStates = ["retry", "retry_second", "retry_third", "retry_fourth"] as const;
export const locationConfirmationStates = ["confirm_first", "confirm_second", "confirm_third", "confirm_fourth", "confirm_fifth"] as const;
export const locationStates = ["locate", ...locationRetryStates, ...locationConfirmationStates, "confirmed", "end_call"] as const;
export type LocationState = (typeof locationStates)[number];

export type AgentRequests = {
  start: { call_id: string };
  locate_driver: { call_id: string; description?: string; transcript?: string; location_state?: LocationState };
  get_directions: {
    call_id: string;
    from_position?: number;
    location_state?: LocationState;
    direction_position?: number | "start";
    progress_confirmed?: boolean;
  };
};

export type AgentResponses = {
  start: {
    place_name: string;
    opening_language: SarvamLanguage;
    delivery_notes: string;
    route_summary: string;
    waypoint_count: number;
  };
  locate_driver: {
    position: number;
    label: string;
    confidence: "high" | "medium" | "low";
    reason: string;
    next_instruction: string;
    location_state?: LocationState;
    direction_position?: "start";
  };
  get_directions: {
    steps: { position: number; label: string; instruction: string; distance_m?: number; turn?: string }[];
    spoken: string;
    next_position: number | null;
    direction_position: string;
    location_state?: LocationState;
  };
};

export type CallContext = { call: GuidanceCall; place: Place; route: Route };

export type FixtureData = {
  places: Place[];
  routes: Route[];
  captures: Capture[];
  calls?: GuidanceCall[];
};

export type NarrationLine = NonNullable<Capture["transcript"]>[number];

export type ReadCaptureMedia = (path: string) => Promise<{ data: Uint8Array; mediaType: string }>;

/** Result returned to dashboard forms after a server-side mutation. */
export type DashboardFormState = { error?: string; message?: string; callId?: string };

export type RouteEdit = Pick<Route, "name" | "status"> & {
  waypoints: (Pick<Waypoint, "id" | "label" | "instruction" | "coords">)[];
};

export type MapPin = { id: string; label: string; number: number; coords: LatLng; href?: string };

export type CaptureUpload = {
  ownerId: string;
  placeId: string;
  capture: Capture;
};

export type WalkRecording = {
  uploadUrl: string;
  stream: MediaStream;
  recorder: MediaRecorder;
  narration: Promise<Blob>;
  startedAt: number;
  frames: number;
  lastCoords?: LatLng;
  lastFrameAt: number;
  queue: Promise<void>;
  finishing?: boolean;
  error?: string;
  timer?: number;
};
