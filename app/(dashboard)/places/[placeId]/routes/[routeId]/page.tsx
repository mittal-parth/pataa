import Link from "next/link";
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
      <Link href={`/places/${placeId}`} className="text-sm underline underline-offset-4">{place.name}</Link>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight">Edit route</h1>
      <RouteEditor key={routeId} route={route} center={place.pin} save={saveRoute.bind(null, placeId, routeId)} />
    </>
  );
}
