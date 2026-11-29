import capture from "@/fixtures/walk-01/capture.json";
import place from "@/fixtures/walk-01/place.json";
import route from "@/fixtures/walk-01/route.json";
import type { Capture, FixtureData, GuidanceCall, Place, Route, ToolCallLog } from "@/lib/types";
import type { Store } from "./index";

/** Keeps a process-local copy of fixture data so callers can exercise edits. */
export class FixtureStore implements Store {
  private readonly places: Map<string, Place>;
  private readonly routes: Map<string, Route>;
  private readonly captures: Map<string, Capture>;
  private readonly calls: Map<string, GuidanceCall>;
  private readonly logs = new Map<string, ToolCallLog>();

  constructor(data: FixtureData) {
    this.places = new Map(data.places.map((place) => [place.id, structuredClone(place)]));
    this.routes = new Map(data.routes.map((route) => [route.id, structuredClone(route)]));
    this.captures = new Map(data.captures.map((capture) => [capture.id, structuredClone(capture)]));
    this.calls = new Map(data.calls?.map((call) => [call.id, structuredClone(call)]));
  }

  /** Returns the Places belonging to an Owner. */
  async listPlaces(ownerId: string) {
    return structuredClone([...this.places.values()].filter((place) => place.ownerId === ownerId));
  }

  /** Loads a Place by ID. */
  async getPlace(id: string) {
    return structuredClone(this.places.get(id));
  }

  /** Creates or replaces a Place. */
  async savePlace(place: Place) {
    this.places.set(place.id, structuredClone(place));
  }

  /** Lists the Routes for a Place. */
  async listRoutes(placeId: string) {
    return structuredClone([...this.routes.values()].filter((route) => route.placeId === placeId));
  }

  /** Loads a Route and its Waypoints. */
  async getRoute(id: string) {
    return structuredClone(this.routes.get(id));
  }

  /** Creates or replaces a Route and its Waypoints. */
  async saveRoute(route: Route) {
    this.routes.set(route.id, structuredClone(route));
  }

  /** Loads the input to Waypoint drafting. */
  async getCapture(id: string) {
    return structuredClone(this.captures.get(id));
  }

  /** Creates or updates a Capture as drafting progresses. */
  async saveCapture(capture: Capture) {
    this.captures.set(capture.id, structuredClone(capture));
  }

  /** Lists Guidance calls for a Place. */
  async listCalls(placeId: string) {
    return structuredClone([...this.calls.values()].filter((call) => call.placeId === placeId));
  }

  /** Loads a Guidance call from its Pataa ID. */
  async getCall(id: string) {
    return structuredClone(this.calls.get(id));
  }

  /** Finds the Guidance call corresponding to a Sarvam interaction. */
  async getCallByInteractionId(interactionId: string) {
    return structuredClone([...this.calls.values()].find((call) => call.sarvamInteractionId === interactionId));
  }

  /** Creates or updates the state of a Guidance call. */
  async saveCall(call: GuidanceCall) {
    this.calls.set(call.id, structuredClone(call));
  }

  /** Records an agent tool request and its outcome. */
  async logToolCall(log: ToolCallLog) {
    this.logs.set(log.id, structuredClone(log));
  }

  /** Lists tool requests recorded for a Guidance call. */
  async listToolCalls(callId: string) {
    return structuredClone([...this.logs.values()].filter((log) => log.callId === callId));
  }
}

export const walkFixture = {
  places: [place as Place],
  routes: [route as Route],
  captures: [capture as Capture],
} satisfies FixtureData;

export const demoCallId = "5dc53286-f594-4240-8651-ffe3235d1d67";

const processState = globalThis as typeof globalThis & { pataaFixtureStore?: FixtureStore };

// Next.js loads pages and route handlers through separate bundles. Share their fixture data.
export const fixtureStore = processState.pataaFixtureStore ??= new FixtureStore({
  ...walkFixture,
  calls: [{
    id: demoCallId,
    placeId: place.id,
    routeId: route.id,
    mode: "dashboard_test",
    status: "created",
    sarvamInteractionId: "phase-0-demo",
    createdAt: new Date().toISOString(),
  }],
});
