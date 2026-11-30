import Link from "next/link";
import { ArrowLeft, BadgeCheck, ChevronRight, Footprints, Pencil, Route as RouteIcon, Waypoints } from "lucide-react";
import { DriverCalls } from "@/components/dashboard/driver-calls";
import { Drawer } from "@/components/dashboard/drawer";
import { PlaceForm } from "@/components/dashboard/place-form";
import { RouteMap } from "@/components/dashboard/route-map";
import { Button } from "@/components/ui/button";
import { requirePlace } from "@/lib/dashboard";
import { getDashboardStore } from "@/lib/store/server";
import { savePlace, startCall } from "../../actions";

/** Shows the entrance, route readiness and driver activity for one Place. */
export default async function PlacePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  const place = await requirePlace(placeId);
  const store = await getDashboardStore();
  const [routes, calls] = await Promise.all([store.listRoutes(placeId), store.listCalls(placeId)]);
  const readyRoutes = routes.filter(({ status, waypoints }) => status === "ready" && waypoints.length > 0);
  const waypointCount = routes.reduce((total, route) => total + route.waypoints.length, 0);
  const base = `/places/${placeId}`;
  const sarvamLogUrl = process.env.SARVAM_CALL_LOG_URL_TEMPLATE;
  return <article className="place-overview">
    <div className="overview-map">
      <RouteMap center={place.pin} pins={[{ id: place.id, label: place.name, number: 1, coords: place.pin }]} />
      <Link className="map-back" href="/"><ArrowLeft size={18} />Places</Link>
    </div>
    <div className="place-sheet">
      <header className="detail-heading">
        <div><h1 className="page-title">{place.name}</h1>
          {place.deliveryNotes && <p className="delivery-notes">{place.deliveryNotes}</p>}
        </div>
        <div className="detail-actions">
        <DriverCalls routes={readyRoutes} phoneAction={startCall.bind(null, placeId, "phone")} testAction={process.env.NODE_ENV === "development" ? startCall.bind(null, placeId, "dashboard_test") : undefined} />
        <Drawer title="Edit place" description="Update the entrance pin and the details your driver will hear."
          trigger={<Button variant="outline"><Pencil />Edit place</Button>}>
          <PlaceForm place={place} action={savePlace.bind(null, placeId)} />
        </Drawer>
        </div>
      </header>
      <div className="detail-columns">
        <section aria-labelledby="routes-heading">
          <div className="section-row"><h2 id="routes-heading" className="section-title">Routes</h2><span className="count">{routes.length}</span></div>
          {routes.length ? <ul className="route-list">
            {routes.map((route) => <li key={route.id}><Link href={`${base}/routes/${route.id}`} className="place-row">
              <span className="place-symbol"><RouteIcon /></span><span className="min-w-0">
                <strong>{route.name}</strong><small>{route.status === "ready" ? "Ready" : "Draft"} · {route.waypoints.length} waypoints</small>
              </span><ChevronRight className="row-arrow" size={18} />
            </Link></li>)}
          </ul> : <p className="muted-line">Record the walk from a familiar landmark to this entrance.</p>}
          <Button asChild variant={readyRoutes.length ? "outline" : "default"}><Link href={`${base}/capture`}><Footprints />Record a walk</Link></Button>
          <section className="calls-section" aria-labelledby="calls-heading">
            <h2 id="calls-heading" className="section-title">Driver calls</h2>
            {calls.length ? <details className="call-history"><summary>Call history ({calls.length})</summary>
              <ul aria-label="Call history">
                {calls.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((call) => <li key={call.id} className="grid gap-1 py-3 text-sm">
                  <strong>{call.mode === "dashboard_test" ? "Test call" : call.driverPhone}</strong>
                  <p className="text-muted-foreground capitalize">{call.status.replaceAll("_", " ")} · <time dateTime={call.createdAt}>{new Date(call.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</time></p>
                  {call.sarvamInteractionId && <div className="grid gap-1">
                    <a className="underline underline-offset-4" href={sarvamLogUrl?.replace("{interaction_id}", encodeURIComponent(call.sarvamInteractionId)) || "https://apps.sarvam.ai/"} target="_blank" rel="noreferrer">{sarvamLogUrl ? "Open Sarvam call log" : "Open Sarvam dashboard"}</a>
                    <code className="break-all select-all">{call.sarvamInteractionId}</code>
                  </div>}
                </li>)}
              </ul></details> : <p className="text-sm text-muted-foreground">No calls yet.</p>}
          </section>
        </section>
        <section aria-labelledby="progress-heading"><h2 id="progress-heading" className="section-title">Route progress</h2>
          <dl className="progress-grid">
            <div className="progress-card"><BadgeCheck aria-hidden="true" /><dt>Ready routes</dt><dd>{readyRoutes.length}</dd></div>
            <div className="progress-card"><Waypoints aria-hidden="true" /><dt>Waypoints</dt><dd>{waypointCount}</dd></div>
          </dl>
        </section>
      </div>
    </div>
  </article>;
}
