"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { placeCall } from "@/lib/agent/outbound";
import { coordinates, requireOwner, requirePlace } from "@/lib/dashboard";
import { walkFixture } from "@/lib/store/fixture";
import { getDashboardStore } from "@/lib/store/server";
import { sarvamLanguages, type DashboardFormState, type GuidanceCall, type RouteEdit } from "@/lib/types";

const placeInput = z.object({
  name: z.string().trim().min(1, "Enter a place name.").max(120),
  openingLanguage: z.enum(sarvamLanguages),
  deliveryNotes: z.string().trim().max(2_000),
  pin: coordinates,
});

const routeInput = z.object({
  name: z.string().trim().min(1, "Enter a route name.").max(120),
  status: z.enum(["draft", "ready"]),
  waypoints: z.array(z.object({
    id: z.uuid(),
    label: z.string().trim().max(120),
    instruction: z.string().trim().max(2_000),
    coords: coordinates.optional(),
  })).max(150),
});

const phoneInput = z.string().trim().transform((value) => value.replace(/[ ()-]/g, ""))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Enter a phone number with its country code."));

/** Creates or updates an Owner's Place from the dashboard form. */
export async function savePlace(placeId: string | null, _state: DashboardFormState, form: FormData): Promise<DashboardFormState> {
  const ownerId = await requireOwner();
  const store = await getDashboardStore();
  const existing = placeId ? await requirePlace(placeId) : undefined;
  const lat = String(form.get("lat") ?? "").trim();
  const lng = String(form.get("lng") ?? "").trim();
  if (!lat || !lng) return { error: "Set the latitude and longitude for the place pin." };
  const parsed = placeInput.safeParse({
    name: form.get("name"),
    openingLanguage: form.get("openingLanguage"),
    deliveryNotes: form.get("deliveryNotes"),
    pin: { lat: Number(lat), lng: Number(lng) },
  });
  if (!parsed.success) return { error: "Enter a name, valid coordinates, and an opening language. Check the field lengths." };

  const id = existing?.id ?? randomUUID();
  await store.savePlace({ id, ownerId, ...parsed.data });
  revalidatePath("/");
  revalidatePath(`/places/${id}`);
  if (!existing) redirect(`/places/${id}`);
  return { message: "Place saved." };
}

/** Opens one editable copy of the fixture per Owner. */
export async function addSamplePlace() {
  const ownerId = await requireOwner();
  const store = await getDashboardStore();
  const [samplePlace] = walkFixture.places;
  const [sampleRoute] = walkFixture.routes;
  const placeId = createHash("sha256").update(`${ownerId}:${samplePlace.id}`).digest("hex").slice(0, 32);
  const id = `${placeId.slice(0, 8)}-${placeId.slice(8, 12)}-4${placeId.slice(13, 16)}-8${placeId.slice(17, 20)}-${placeId.slice(20)}`;
  const routeId = id;
  if (!(await store.getPlace(id))) await store.savePlace({ ...samplePlace, id, ownerId });
  if (!(await store.getRoute(routeId))) {
    await store.saveRoute({
      ...sampleRoute, id: routeId, placeId: id,
      waypoints: sampleRoute.waypoints.map((waypoint) => ({ ...waypoint, id: randomUUID(), routeId })),
    });
  }
  revalidatePath("/");
  redirect(`/places/${id}`);
}

/** Saves the route order and preserves capture metadata on existing Waypoints. */
export async function saveRoute(placeId: string, routeId: string, edit: RouteEdit): Promise<DashboardFormState> {
  await requirePlace(placeId);
  const store = await getDashboardStore();
  const route = await store.getRoute(routeId);
  if (!route || route.placeId !== placeId) notFound();
  const parsed = routeInput.safeParse(edit);
  if (!parsed.success) return { error: "Check the route name and waypoint field lengths and coordinates." };
  const { name, status, waypoints } = parsed.data;
  if (new Set(waypoints.map(({ id }) => id)).size !== waypoints.length) return { error: "Each waypoint needs its own ID." };
  if (status === "ready" && (!waypoints.length || waypoints.some(({ label, instruction }) => !label || !instruction))) {
    return { error: "Give every waypoint a label and instruction before marking the route Ready." };
  }
  const previous = new Map(route.waypoints.map((waypoint) => [waypoint.id, waypoint]));
  await store.saveRoute({
    ...route, name, status,
    waypoints: waypoints.map((waypoint, position) => ({
      visualDescription: "", indoor: true, source: "manual",
      ...previous.get(waypoint.id), ...waypoint, routeId, position,
    })),
  });
  revalidatePath(`/places/${placeId}`);
  return { message: "Route saved." };
}

/** Starts guidance for an Owner's ready Route by phone or in the development preview. */
export async function startCall(placeId: string, mode: GuidanceCall["mode"], _state: DashboardFormState, form: FormData): Promise<DashboardFormState> {
  await requirePlace(placeId);
  const store = await getDashboardStore();
  if (mode !== "phone" && (mode !== "dashboard_test" || process.env.NODE_ENV !== "development")) {
    return { error: "Test calls are available in development." };
  }

  const route = await store.getRoute(String(form.get("routeId") ?? ""));
  if (!route || route.placeId !== placeId || route.status !== "ready" || !route.waypoints.length) {
    return { error: "Choose a route marked Ready." };
  }

  const phone = phoneInput.safeParse(form.get("driverPhone"));
  if (mode === "phone" && !phone.success) return { error: "Enter a phone number with its country code." };
  const useBridge = process.env.NODE_ENV === "development" && process.env.PATAA_PHONE_TRANSPORT === "livekit";
  if (mode === "phone" && useBridge && phone.data !== process.env.CIRCUIT_TEST_PHONE) {
    return { error: "Enter the phone number configured for the LiveKit test." };
  }
  const call: GuidanceCall = {
    id: randomUUID(), placeId, routeId: route.id, mode, status: "created", createdAt: new Date().toISOString(),
    driverPhone: mode === "phone" && phone.success ? phone.data : undefined,
  };
  await store.saveCall(call);
  const placePath = `/places/${placeId}`;
  if (!call.driverPhone) {
    revalidatePath(placePath);
    return { callId: call.id };
  }

  try {
    await placeCall(call.id, call.driverPhone, store);
    return { message: "Call requested. Check Call history for the outcome." };
  } catch {
    const current = await store.getCall(call.id);
    if (current?.status === "created") {
      await store.saveCall({ ...current, status: "failed" });
      return { error: "Phone calling is unavailable. Check the outbound calling settings." };
    }
    if (current?.status === "dialing" || current?.status === "in_progress") {
      return { error: "Call status is pending. Check Call history before trying again." };
    }
    if (current?.status === "completed") return { message: "Call completed." };
    return { error: "The phone call could not be started. Check Call history for the outcome." };
  } finally {
    revalidatePath(placePath);
  }
}
