import { PageHeader } from "@/components/dashboard/navigation";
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

  return (
    <>
      <PageHeader href={`/places/${placeId}`} parent={place.name}>Edit route</PageHeader>
      <RouteEditor key={routeId} route={route} center={place.pin} save={saveRoute.bind(null, placeId, routeId)} />
    </>
  );
}
