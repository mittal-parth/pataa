import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { getOwnerId } from "@/lib/auth";
import { fixtureStore, walkFixture } from "@/lib/store/fixture";
import { signOut } from "./sign-in/actions";

/** Opens the Owner's Places and offers a sample Route during onboarding. */
export default async function Home() {
  const ownerId = await getOwnerId();
  if (!ownerId) redirect("/sign-in");

  const places = await fixtureStore.listPlaces(ownerId);
  const [samplePlace] = walkFixture.places;
  const [sampleRoute] = walkFixture.routes;

  return (
    <div className="mx-auto grid min-h-dvh max-w-6xl md:grid-cols-[13rem_1fr]">
      <aside className="flex items-center justify-between gap-4 border-b border-border p-5 md:flex-col md:items-start md:border-r md:border-b-0">
        <p className="text-2xl font-semibold tracking-tight">Pataa</p>
        <details className="relative">
          <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium hover:bg-accent">Account</summary>
          <form action={signOut} className="absolute right-0 z-10 mt-2 min-w-max rounded-md border border-border bg-background p-2 shadow md:right-auto md:left-0">
            <Button type="submit" variant="ghost">Sign out</Button>
          </form>
        </details>
      </aside>
      <main className="px-5 py-6 sm:px-8">
        <header className="mb-8 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">Places</h1>
          <ThemeToggle />
        </header>
        {places.length ? (
          <ul className="grid gap-3">
            {places.map((place) => <li key={place.id} className="rounded-lg border border-border p-4">{place.name}</li>)}
          </ul>
        ) : (
          <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">You haven’t added any Places yet.</p>
        )}
        <details className="mt-5 rounded-lg border border-border p-4">
          <summary className="cursor-pointer font-medium">Sample Route · {samplePlace.name}</summary>
          <p className="mt-4 text-sm text-muted-foreground">{sampleRoute.name}</p>
          <ol className="mt-3 grid list-decimal gap-3 pl-6">
            {sampleRoute.waypoints.map((waypoint) => (
              <li key={waypoint.id} className="pl-1 text-sm">
                <p className="font-medium">{waypoint.label}</p>
                <p className="text-muted-foreground">{waypoint.instruction}</p>
              </li>
            ))}
          </ol>
        </details>
      </main>
    </div>
  );
}
