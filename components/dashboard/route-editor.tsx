"use client";

/** A map and an ordered walk-through for editing saved directions. */
import { PageHeader } from "./navigation";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, MapPin, Pencil, Plus, Route as RouteIcon, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { waypointPhotoUrl } from "@/lib/capture-media";
import type { DashboardFormState, LatLng, Place, Route, RouteEdit, Waypoint } from "@/lib/types";
import { RouteMap } from "./route-map";

/** Keeps the whole walk visible while the owner edits one waypoint at a time. */
export function RouteEditor({ route, place, save }: {
  route: Route;
  place: Pick<Place, "id" | "name" | "pin">;
  save: (edit: RouteEdit) => Promise<DashboardFormState>;
}) {
  const [name, setName] = useState(route.name);
  const [status, setStatus] = useState(route.status);
  const [waypoints, setWaypoints] = useState(() => [...route.waypoints].sort((a, b) => a.position - b.position));
  const [activeId, setActiveId] = useState<string>();
  const [feedback, setFeedback] = useState<DashboardFormState>({});
  const [pending, startTransition] = useTransition();
  const manualDraft = route.waypoints.some(({ source, photoPath }) => source === "capture" && photoPath)
    && route.waypoints.every(({ visualDescription }) => !visualDescription);
  const list = useRef<HTMLOListElement>(null);
  const pins = useMemo(() => waypoints.flatMap(({ id, label, coords }, index) =>
    coords ? [{ id, label, coords, number: index + 1 }] : []), [waypoints]);

  /** Edits one stop while keeping its place in the walk. */
  const update = useCallback((id: string, fields: Partial<Waypoint>) => {
    setWaypoints((current) => current.map((stop) => stop.id === id ? { ...stop, ...fields } : stop));
    setFeedback({});
  }, []);
  const movePin = useCallback((id: string, coords: LatLng) => update(id, { coords }), [update]);

  /** Moves the open stop along with its directions and photo. */
  function reorder(index: number, offset: number) {
    const next = [...waypoints];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setWaypoints(next);
    setFeedback({});
  }

  /** Opens the new stop and takes the owner directly to its name. */
  function addWaypoint() {
    const id = crypto.randomUUID();
    setWaypoints([...waypoints, { id, routeId: route.id, position: waypoints.length,
      label: "", instruction: "", visualDescription: "", indoor: true, source: "manual" }]);
    setActiveId(id);
    setFeedback({});
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>("[data-waypoint-label]")?.focus());
  }

  return <form className="walk-editor" onSubmit={(event) => {
    event.preventDefault();
    setFeedback({});
    startTransition(async () => {
      try {
        setFeedback(await save({ name, status, waypoints: waypoints.map(({ id, label, instruction, coords }) => ({ id, label, instruction, coords })) }));
      } catch {
        setFeedback({ error: "Couldn’t save this route. Your changes are here to try again." });
      }
    });
  }}>
    <PageHeader href={`/places/${place.id}`} parent={place.name}
      action={<Button disabled={pending}><Check />{pending ? "Saving…" : "Save route"}</Button>}
      feedback={<>
        {manualDraft && status === "draft" && <p className="text-sm" role="status">Automatic drafting was unavailable. Your photos are saved. Review them and add any missing directions.</p>}
        {feedback.error && <p role="alert" className="text-sm text-destructive">{feedback.error}</p>}
        {feedback.message && <p role="status" className="text-sm">{feedback.message}</p>}
      </>}>Edit route</PageHeader>
    <fieldset className="editor-layout" disabled={pending}>
      <div className="walk-atlas">
        <RouteMap center={place.pin} pins={pins} onMove={pending ? undefined : movePin} line />
        <div className="atlas-caption">
          <span className="route-state"><RouteIcon size={15} />{status === "ready" ? "Ready" : "Draft"}</span>
          <h2>{name || "Untitled route"}</h2>
          {pins.length > 0 && <p>Drag a pin to move it, or use its arrow keys.</p>}
          <details className="route-settings">
            <summary><Pencil size={15} />Route settings<ChevronDown size={15} /></summary>
            <div className="grid gap-3"><label className="entry-field">Route name<input required maxLength={120} value={name} onChange={(e) => { setName(e.target.value); setFeedback({}); }} /></label>
              <label className="entry-field">Route status<Select value={status} onChange={(e) => { setStatus(e.target.value as Route["status"]); setFeedback({}); }}>
                <option value="draft">Draft</option><option value="ready">Ready</option>
              </Select></label></div>
          </details>
        </div>
      </div>
      <section className="walk-stops" aria-labelledby="waypoints-heading">
        <header className="stops-heading"><h2 id="waypoints-heading" className="section-title">Waypoints <span>{waypoints.length}</span></h2>
          <Button type="button" variant="secondary" size="sm" disabled={waypoints.length >= 150} onClick={addWaypoint}><Plus />Add waypoint</Button></header>
        {waypoints.length === 0 && <p className="muted-line">Add the first waypoint to start your walk.</p>}
        <ol ref={list}>{waypoints.map((stop, i) => {
          const open = activeId === stop.id;
          const photo = waypointPhotoUrl(stop.photoPath);
          return <li key={stop.id} className={open ? "walk-stop is-open" : "walk-stop"}>
            <button type="button" className="stop-toggle" aria-expanded={open} aria-label={`Edit waypoint ${i + 1}: ${stop.label || "Untitled waypoint"}`}
              onClick={(event) => {
                const row = event.currentTarget.closest("li");
                setActiveId(open ? undefined : stop.id);
                if (!open) requestAnimationFrame(() => {
                  if (row && row.getBoundingClientRect().bottom > window.innerHeight) row.scrollIntoView({ block: "start" });
                });
              }}>
              <span className="stop-number">{i + 1}</span>
              <span className="stop-preview"><strong>{stop.label || "Untitled waypoint"}</strong><small>{stop.instruction || "Add directions for your driver"}</small></span>
              {photo && <img src={photo} loading="lazy" alt="" width="48" height="48" />}
              <ChevronDown size={16} />
            </button>
            {open && <div className="stop-fields">
              {photo && <img className="stop-photo" src={photo} alt={stop.visualDescription || `View at waypoint ${i + 1}`} />}
              <div className="waypoint-notebook">
                <label>Label<input data-waypoint-label placeholder="Name this waypoint" value={stop.label} maxLength={120} onChange={(e) => update(stop.id, { label: e.target.value })} /></label>
                <label><span id={`instruction-label-${stop.id}`}>Instruction</span><textarea aria-labelledby={`instruction-label-${stop.id}`} placeholder="What should the driver do here?" value={stop.instruction} rows={2} maxLength={2000} onChange={(e) => update(stop.id, { instruction: e.target.value })} /></label>
              </div>
              {stop.coords && <details className="pin-details"><summary><MapPin size={15} />Coordinates<ChevronDown size={14} /></summary>
                <div className="coordinate-pair">{(["lat", "lng"] as const).map((axis) => {
                  const limit = axis === "lat" ? 90 : 180;
                  return <label className="entry-field" key={axis}>{axis === "lat" ? "Latitude" : "Longitude"}<input type="number" step="any" min={-limit} max={limit} required value={stop.coords![axis]}
                    onChange={(e) => { if (e.target.value !== "") update(stop.id, { coords: { ...stop.coords!, [axis]: e.target.valueAsNumber } }); }} /></label>;
                })}</div></details>}
              <div className="stop-actions">
                <Button type="button" size="icon" variant="ghost" disabled={i === 0} aria-label={`Move waypoint ${i + 1} up`} title="Move earlier" onClick={() => reorder(i, -1)}><ArrowUp /></Button>
                <Button type="button" size="icon" variant="ghost" disabled={i === waypoints.length - 1} aria-label={`Move waypoint ${i + 1} down`} title="Move later" onClick={() => reorder(i, 1)}><ArrowDown /></Button>
                <Button type="button" size="icon" variant="ghost" aria-label={`Delete waypoint ${i + 1}`} title="Delete waypoint" onClick={() => {
                  setWaypoints(waypoints.filter(({ id }) => id !== stop.id)); setActiveId(undefined); setFeedback({});
                }}><Trash2 /></Button>
              </div>
            </div>}
          </li>;
        })}</ol>
      </section>
    </fieldset>
  </form>;
}
