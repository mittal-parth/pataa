/** Owner overview of one entrance, its recorded walks, and driver calls. */
import Link from "next/link";
import { BackLink } from "@/components/dashboard/navigation";
import { ChevronRight, ClipboardList, ExternalLink, FlaskConical, Footprints, History, Mic, Pencil, Phone, Route as RouteIcon } from "lucide-react";
import { CopyId, DriverCalls } from "@/components/dashboard/driver-calls";
import { Drawer } from "@/components/dashboard/drawer";
import { PlaceForm } from "@/components/dashboard/place-form";
import { RouteMap } from "@/components/dashboard/route-map";
import { Button } from "@/components/ui/button";
import { requirePlace } from "@/lib/dashboard";
import { getDashboardStore } from "@/lib/store/server";
import { savePlace, startCall } from "../../actions";

/** Groups driver and recording actions above the editable routes. */
export default async function PlacePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  const place = await requirePlace(placeId);
  const store = await getDashboardStore();
  const [routes, calls] = await Promise.all([store.listRoutes(placeId), store.listCalls(placeId)]);
  const readyRoutes = routes.filter(({ status, waypoints }) => status === "ready" && waypoints.length > 0);
  const base = `/places/${placeId}`;
  const sarvamLogUrl = process.env.SARVAM_CALL_LOG_URL_TEMPLATE;
  return <article className="place-overview">
    <nav aria-label="Parent page" className="overview-return"><BackLink href="/" parent="Places" /></nav>
    <div className="overview-map">
      <RouteMap center={place.pin} pins={[{ id: place.id, label: place.name, number: 1, coords: place.pin }]} />
    </div>
    <div className="place-sheet">
      <header className="detail-heading">
        <div><h1 className="page-title">{place.name}</h1>
          {place.deliveryNotes && <p className="delivery-notes">{place.deliveryNotes}</p>}
        </div>
        <Drawer title="Edit place" description="Update the entrance pin and the details your driver will hear."
          trigger={<Button variant="secondary" size="icon" aria-label="Edit place" title="Edit place"><Pencil /></Button>}>
          <PlaceForm place={place} action={savePlace.bind(null, placeId)} />
        </Drawer>
      </header>
      <div className="place-commands">
        {readyRoutes.length > 0 && <DriverCalls placeId={placeId} placeName={place.name} routes={readyRoutes} phoneAction={startCall.bind(null, placeId, "phone")} testAction={process.env.NODE_ENV === "development" ? startCall.bind(null, placeId, "dashboard_test") : undefined} />}
        <Button asChild variant={readyRoutes.length ? "outline" : "default"}><Link href={`${base}/capture`}><Footprints />Record a walk</Link></Button>
      </div>
      <div className="detail-columns">
        <section aria-labelledby="routes-heading">
          <div className="section-row"><h2 id="routes-heading" className="section-title">Routes</h2><span className="count">{routes.length}</span></div>
          {routes.length ? <ul className="route-list">
            {routes.map((route) => <li key={route.id}><Link href={`${base}/routes/${route.id}`} className="route-tile">
              <span className="route-tile-meta"><RouteIcon size={16} />{route.status === "ready" ? "Ready" : "Draft"}<span>·</span>{route.waypoints.length} {route.waypoints.length === 1 ? "waypoint" : "waypoints"}</span>
              <strong>{route.name}</strong><span className="route-tile-action"><Pencil size={14} />Edit route<ChevronRight size={16} /></span>
            </Link></li>)}
          </ul> : <p className="muted-line">Record the walk from a familiar landmark to this entrance.</p>}
          {routes.length > 0 && !readyRoutes.length && <p className="muted-line">Mark a route Ready to guide a driver.</p>}
        </section>
        <section aria-label="Driver activity">
          <details className="call-history activity-log">
            <summary><History size={19} /><span>Call history</span><small>{calls.length}</small></summary>
            {calls.length ? <ul aria-label="Call history">
              {calls.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((call) => <li key={call.id} className="call-row">
                <span className="call-icon">{call.mode === "dashboard_test" ? <FlaskConical size={17} /> : call.mode === "browser" ? <Mic size={17} /> : <Phone size={17} />}</span>
                <div className="call-info"><strong>{call.mode === "dashboard_test" ? "Test call" : call.mode === "browser" ? "Browser call" : call.driverPhone || "Driver call"}</strong>
                  <small><span className="capitalize">{call.status.replaceAll("_", " ")}</span> · <time dateTime={call.createdAt}>{new Date(call.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</time></small></div>
                <CopyId value={call.id} label="Copy call ID" />
                {call.sarvamInteractionId && <>
                  <CopyId value={call.sarvamInteractionId} label="Copy interaction ID" interaction />
                  <a className="call-tool" aria-label={sarvamLogUrl ? "Open Sarvam call log" : "Open Sarvam dashboard"} title="View in Sarvam"
                    href={sarvamLogUrl?.replace("{interaction_id}", encodeURIComponent(call.sarvamInteractionId)) || "https://apps.sarvam.ai/"} target="_blank" rel="noreferrer"><ExternalLink size={16} /></a>
                </>}
              </li>)}
            </ul> : <p className="empty-calls"><ClipboardList size={16} />No calls yet.</p>}
          </details>
        </section>
      </div>
    </div>
  </article>;
}
