import { z } from "zod";
import { getOwnerId } from "@/lib/auth";
import { beginCapture } from "@/lib/capture-upload";
import { findOwnedPlace } from "@/lib/dashboard";
import { getDashboardStore } from "@/lib/store/server";

/** Starts a durable capture for a Place owned by the signed-in user. */
export async function POST(request: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) return Response.json({ error: "Sign in to record a walk." }, { status: 401 });
  const input = z.object({ placeId: z.uuid() }).safeParse(await request.json().catch(() => null));
  if (!input.success || !(await findOwnedPlace(ownerId, input.data.placeId))) {
    return Response.json({ error: "Place not found." }, { status: 404 });
  }
  const captureId = await beginCapture(await getDashboardStore(), input.data.placeId);
  return Response.json({ captureId }, { status: 201 });
}
