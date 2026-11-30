import { notFound } from "next/navigation";
import { RouteEditor } from "@/components/dashboard/route-editor";
import { requirePlace } from "@/lib/dashboard";
import { getDashboardStore } from "@/lib/store/server";
import { saveRoute } from "../../../../actions";

/** Opens the saved Route editor for an Owner. */
export default async function RoutePage({ params }: { params: Promise<{ placeId: string; routeId: string }> }) {
  const { placeId, routeId } = await params;
  const place = await requirePlace(placeId);
  const store = await getDashboardStore();
  const route = await store.getRoute(routeId);
  if (!route || route.placeId !== placeId) notFound();

  return <RouteEditor key={routeId} route={route} place={place} save={saveRoute.bind(null, placeId, routeId)} />;
}
