import Link from "next/link";
import { ArrowRight, Footprints, Plus, Route } from "lucide-react";
import { PlaceLibrary } from "@/components/dashboard/place-library";
import { Button } from "@/components/ui/button";
import { waypointPhotoUrl } from "@/lib/capture-media";
import { requireOwner } from "@/lib/dashboard";
import { walkFixture } from "@/lib/store/fixture";
import { getDashboardStore } from "@/lib/store/server";
import { addSamplePlace } from "./actions";

/** Opens the Owner's saved Places and an editable example of a landmark walk. */
export default async function Home() {
  const ownerId = await requireOwner();
  const store = await getDashboardStore();
  const [places, covers] = await Promise.all([store.listPlaces(ownerId), store.listPlaceCovers(ownerId)]);
  const [sample] = walkFixture.routes;
  return <>
    <header className="library-heading"><h1 className="page-title">Places</h1>
      <Button asChild><Link href="/places/new"><Plus />Add a place</Link></Button>
    </header>
    <div className="library-grid">
      <PlaceLibrary places={places.map(({ id, name, openingLanguage, pin }) => ({ id, name, openingLanguage, pin, cover: waypointPhotoUrl(covers.get(id)) }))} />
      <aside className="sample-card">
        <img src="/neighborhood.webp" alt="" width={1024} height={683} className="sample-art" />
        <div className="sample-body">
          <span className="sample-label"><Route size={15} />Sample walk</span>
          <h2>{walkFixture.places[0].name}</h2>
          <p>{sample.name}</p>
          <div className="sample-meta"><Footprints size={16} />{sample.waypoints.length} waypoints</div>
          <form action={addSamplePlace}><Button variant="outline">Open sample place<ArrowRight /></Button></form>
        </div>
      </aside>
    </div>
  </>;
}
