"use client";

/** Searchable collection of the Owner's saved delivery destinations. */
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MapPin, MapPinned, Search } from "lucide-react";
import { RouteMap } from "./route-map";
import type { Place } from "@/lib/types";

const languages = new Intl.DisplayNames(["en"], { type: "language" });

/** Renders the searchable list and distinguishes an empty collection from an empty search. */
export function PlaceLibrary({ places }: { places: Pick<Place, "id" | "name" | "openingLanguage" | "pin">[] }) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => places.filter(({ name }) => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [places, query]);
  const pins = useMemo(() => matches.map((place, index) => ({
    id: place.id, label: place.name, coords: place.pin, number: index + 1, href: `/places/${place.id}`,
  })), [matches]);
  return <section aria-labelledby="saved-places" className="place-library">
    <div className="section-row"><h2 id="saved-places" className="section-title">Saved places</h2><span className="count">{places.length}</span></div>
    {places.length > 0 && <div className="library-map"><RouteMap center={places[0].pin} pins={pins} /></div>}
    {places.length > 0 && <label className="search-field"><Search size={18} />
      <input type="search" aria-label="Find a place" placeholder="Find a place" value={query} onChange={(event) => setQuery(event.target.value)} />
    </label>}
    {matches.length > 0 ? <ul className="place-list">
      {matches.map((place) => <li key={place.id}><Link href={`/places/${place.id}`} className="place-row">
        <span className="place-symbol"><MapPin /></span>
        <span className="min-w-0"><strong>{place.name}</strong><small>{languages.of(place.openingLanguage.split("-")[0])} voice guidance</small></span>
        <ArrowUpRight className="row-arrow" size={18} />
      </Link></li>)}
    </ul> : <div className="empty-place">
      <MapPinned size={32} strokeWidth={1.5} />
      <h3>{places.length ? "No matching places" : "Save your first place"}</h3>
      <p>{places.length ? "Try another place name." : "Add a place and pin the entrance your driver should look for."}</p>
    </div>}
  </section>;
}
