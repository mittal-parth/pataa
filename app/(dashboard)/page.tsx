import Link from "next/link";
import { Button } from "@/components/ui/button";
import { requireOwner } from "@/lib/dashboard";
import { walkFixture } from "@/lib/store/fixture";
import { getDashboardStore } from "@/lib/store/server";
import { addSamplePlace } from "./actions";

/** Lists Places and lets new Owners try an editable copy of the sample Route. */
export default async function Home() {
  const ownerId = await requireOwner();
  const store = await getDashboardStore();
  const places = await store.listPlaces(ownerId);
  const [samplePlace] = walkFixture.places;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Places</h1>
        <Button asChild><Link href="/places/new">Add a place</Link></Button>
      </header>
      {places.length ? (
        <ul className="grid gap-3">
          {places.map((place) => (
            <li key={place.id}>
              <Link href={`/places/${place.id}`} className="block rounded-lg border p-4 font-medium hover:bg-accent">
                {place.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">You haven’t added any Places yet.</p>
      )}
      <form action={addSamplePlace} className="mt-5 rounded-lg border p-4">
        <p className="mb-3 font-medium">Sample Route · {samplePlace.name}</p>
        <Button variant="outline">Open sample place</Button>
      </form>
    </>
  );
}
