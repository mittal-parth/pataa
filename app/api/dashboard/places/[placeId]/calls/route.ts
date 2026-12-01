import { z } from "zod";
import { getOwnerId } from "@/lib/auth";
import { getDashboardStore } from "@/lib/store/server";

/** Reads fresh Guidance calls using the Owner's session and the database's Place ownership policy. */
export async function GET(_request: Request, { params }: RouteContext<"/api/dashboard/places/[placeId]/calls">) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!await getOwnerId()) return new Response(null, { status: 401, headers });

  const { placeId } = await params;
  if (!z.uuid().safeParse(placeId).success) return new Response(null, { status: 404, headers });

  const store = await getDashboardStore();
  return Response.json(await store.listCalls(placeId), { headers });
}
