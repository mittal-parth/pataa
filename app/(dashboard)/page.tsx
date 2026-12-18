import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Footprints, Plus, Route } from "lucide-react";
import { PlaceLibrary } from "@/components/dashboard/place-library";
import { LandingPage } from "@/components/landing-page";
import { Button } from "@/components/ui/button";
import { placeCover } from "@/lib/place-covers";
import { getOwnerId } from "@/lib/auth";
import { walkFixture } from "@/lib/store/fixture";
import { getDashboardStore } from "@/lib/store/server";
import { addSamplePlace } from "./actions";

/** Introduces Pataa to visitors and opens saved Places for returning Owners. */
export default async function Home() {
  const ownerId = await getOwnerId();
  if (!ownerId) return <LandingPage />;

  const [sample] = walkFixture.routes;
  return <>
    <header className="library-heading"><h1 className="page-title">Places</h1>
      <Button asChild><Link href="/places/new"><Plus />Add a place</Link></Button>
    </header>
    <div className="library-grid">
      <Suspense fallback={<section aria-labelledby="saved-places" aria-busy="true">
        <div className="section-row"><h2 id="saved-places" className="section-title">Saved places</h2></div>
        <p className="muted-line" role="status">Loading saved places…</p>
      </section>}>
        <SavedPlaces ownerId={ownerId} />
      </Suspense>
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

/** Waits for the Owner's saved Places without holding up the rest of the library. */
async function SavedPlaces({ ownerId }: { ownerId: string }) {
  const store = await getDashboardStore();
  const places = await store.listPlaces(ownerId);
  return <PlaceLibrary places={places.map((place) => ({
    id: place.id, name: place.name, openingLanguage: place.openingLanguage, pin: place.pin, cover: placeCover(place),
  }))} />;
}
