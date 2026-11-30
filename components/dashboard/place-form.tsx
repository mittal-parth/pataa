"use client";

import { Select } from "@/components/ui/select";
import { useActionState, useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { RouteMap } from "./route-map";
import { sarvamLanguages, type DashboardFormState, type LatLng, type Place } from "@/lib/types";

const defaultCenter = { lat: 12.9716, lng: 77.5946 };
const languages = new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "standard" });
const field = "w-full rounded-md border bg-background px-3 py-2 text-base";

/** Edits place details and lets the Owner set the pin on the map or with coordinates. */
export function PlaceForm({ place, action }: {
  place?: Place;
  action: (state: DashboardFormState, form: FormData) => Promise<DashboardFormState>;
}) {
  const [state, submit, pending] = useActionState(action, {});
  const [name, setName] = useState(place?.name ?? "");
  const [language, setLanguage] = useState(place?.openingLanguage ?? "hi-IN");
  const [notes, setNotes] = useState(place?.deliveryNotes ?? "");
  const [lat, setLat] = useState(place ? String(place.pin.lat) : "");
  const [lng, setLng] = useState(place ? String(place.pin.lng) : "");
  const pins = useMemo(() => {
    const coords = { lat: Number(lat), lng: Number(lng) };
    return lat.trim() && lng.trim() && Math.abs(coords.lat) <= 90 && Math.abs(coords.lng) <= 180
      ? [{ id: "place", label: "place", number: 1, coords }]
      : [];
  }, [lat, lng]);
  const setPin = useCallback(({ lat, lng }: LatLng) => {
    setLat(lat.toFixed(7));
    setLng(lng.toFixed(7));
  }, []);
  const movePin = useCallback((_: string, coords: LatLng) => setPin(coords), [setPin]);

  return (
    <form action={submit} className="place-form">
      <label className="grid gap-1 text-sm font-medium">
        Place name<input className={field} name="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
      </label>
      <label className="grid gap-1 text-sm font-medium">
        Opening language
        <Select name="openingLanguage" value={language} onChange={(event) => setLanguage(event.target.value as Place["openingLanguage"])}>
          {sarvamLanguages.map((code) => <option value={code} key={code}>{languages.of(code.split("-")[0])}</option>)}
        </Select>
      </label>
      <label className="grid gap-1 text-sm font-medium">
        Delivery notes<textarea className={field} name="deliveryNotes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} rows={3} />
      </label>
      <fieldset className="pin-field grid min-w-0 gap-2">
        <legend className="mb-2 text-sm font-medium">Place pin</legend>
        <RouteMap center={place?.pin ?? defaultCenter} pins={pins} onMove={movePin} onPick={setPin} />
        <p className="text-sm text-muted-foreground">Tap the map, drag the pin, or enter coordinates.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm font-medium">
            Latitude<input className={field} type="number" inputMode="decimal" step="any" min={-90} max={90} name="lat" value={lat} onChange={(event) => setLat(event.target.value)} required />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Longitude<input className={field} type="number" inputMode="decimal" step="any" min={-180} max={180} name="lng" value={lng} onChange={(event) => setLng(event.target.value)} required />
          </label>
        </div>
      </fieldset>
      <div className="form-actions">
        <Button disabled={pending}>{pending ? "Saving…" : "Save place"}</Button>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        {state.message && <p role="status" className="text-sm">{state.message}</p>}
      </div>
    </form>
  );
}
