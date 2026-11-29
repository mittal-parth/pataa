import Link from "next/link";
import { DriverCalls } from "@/components/dashboard/driver-calls";
import { PlaceForm } from "@/components/dashboard/place-form";
import { Button } from "@/components/ui/button";
import { requirePlace } from "@/lib/dashboard";
import { getDashboardStore } from "@/lib/store/server";
import { savePlace, startCall } from "../../actions";

/** Shows Place details, Routes, and call history for the signed-in Owner. */
export default async function PlacePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  const place = await requirePlace(placeId);
  const store = await getDashboardStore();
  const [routes, calls] = await Promise.all([store.listRoutes(placeId), store.listCalls(placeId)]);
  const readyRoutes = routes.filter(({ status, waypoints }) => status === "ready" && waypoints.length > 0);
  const base = `/places/${placeId}`;
  const sarvamLogUrl = process.env.SARVAM_CALL_LOG_URL_TEMPLATE;

  return (
    <>
      <Link href="/" className="text-sm underline underline-offset-4">Places</Link>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight">{place.name}</h1>
      <section className="mb-8 grid gap-4" aria-labelledby="routes-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="routes-heading" className="text-lg font-semibold">Routes</h2>
          <Button asChild variant="outline"><Link href={`${base}/capture`}>Record a walk</Link></Button>
        </div>
        {routes.length ? (
          <ul className="grid gap-2">
            {routes.map((route) => (
              <li key={route.id}>
                <Link href={`${base}/routes/${route.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 hover:bg-accent">
                  <span className="font-medium">{route.name}</span>
                  <span className="text-sm text-muted-foreground">{route.status === "ready" ? "Ready" : "Draft"} · {route.waypoints.length} waypoints</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No routes yet.</p>}
      </section>
      <section className="mb-8 grid gap-4" aria-labelledby="calls-heading">
        <h2 id="calls-heading" className="text-lg font-semibold">Calls</h2>
        <DriverCalls routes={readyRoutes} phoneAction={startCall.bind(null, placeId, "phone")} testAction={process.env.NODE_ENV === "development" ? startCall.bind(null, placeId, "dashboard_test") : undefined} />
        {calls.length ? (
          <ul aria-label="Call history" className="divide-y rounded-lg border">
            {calls.sort((first, second) => second.createdAt.localeCompare(first.createdAt)).map((call) => (
              <li key={call.id} className="grid gap-1 p-3 text-sm">
                <p className="font-medium">{call.mode === "dashboard_test" ? "Test call" : call.driverPhone}</p>
                <p className="text-muted-foreground capitalize">{call.status.replaceAll("_", " ")} · <time dateTime={call.createdAt}>{new Date(call.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</time></p>
                {call.sarvamInteractionId && (
                  <div className="flex flex-wrap gap-x-2">
                    <a className="underline underline-offset-4" href={sarvamLogUrl?.replace("{interaction_id}", encodeURIComponent(call.sarvamInteractionId)) || "https://apps.sarvam.ai/"} target="_blank" rel="noreferrer">{sarvamLogUrl ? "Open Sarvam call log" : "Open Sarvam dashboard"}</a>
                    <code className="break-all select-all">{call.sarvamInteractionId}</code>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No calls yet.</p>}
      </section>
      <section aria-labelledby="details-heading">
        <h2 id="details-heading" className="mb-4 text-lg font-semibold">Place details</h2>
        <PlaceForm place={place} action={savePlace.bind(null, placeId)} />
      </section>
    </>
  );
}
