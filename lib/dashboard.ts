/** Authenticated access and input validation shared by the dashboard. */
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getOwnerId } from "@/lib/auth";
import { getDashboardStore } from "@/lib/store/server";

export const coordinates = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().nonnegative().optional(),
});

/** Returns the current Owner or opens sign-in. */
export async function requireOwner() {
  const ownerId = await getOwnerId();
  if (!ownerId) redirect("/sign-in");
  return ownerId;
}

/** Loads a Place only if it belongs to the given Owner. */
export async function findOwnedPlace(ownerId: string, placeId: string) {
  const store = await getDashboardStore();
  const place = await store.getPlace(placeId);
  return place?.ownerId === ownerId ? place : undefined;
}

/** Opens a Place in an authenticated dashboard page. */
export async function requirePlace(placeId: string) {
  const place = await findOwnedPlace(await requireOwner(), placeId);
  if (!place) notFound();
  return place;
}
