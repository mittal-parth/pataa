"use client";

import { Select } from "@/components/ui/select";
import { useCallback, useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { waypointPhotoUrl } from "@/lib/capture-media";
import type { DashboardFormState, LatLng, Route, RouteEdit, Waypoint } from "@/lib/types";
import { RouteMap } from "./route-map";

const field = "w-full rounded-md border bg-background px-3 py-2 text-base";

/** Edits a saved Route's ordered Waypoints, map positions, and readiness. */
export function RouteEditor({ route, center, save }: {
  route: Route;
  center: LatLng;
  save: (edit: RouteEdit) => Promise<DashboardFormState>;
}) {
  const [name, setName] = useState(route.name);
  const [status, setStatus] = useState(route.status);
  const [waypoints, setWaypoints] = useState(() => [...route.waypoints].sort((first, second) => first.position - second.position));
  const [feedback, setFeedback] = useState<DashboardFormState>({});
  const [pending, startTransition] = useTransition();
  const pins = useMemo(() => waypoints.flatMap(({ id, label, coords }, index) =>
    coords ? [{ id, label, coords, number: index + 1 }] : []), [waypoints]);

  /** Updates one Waypoint without altering its position in the list. */
  const update = useCallback((id: string, fields: Partial<Waypoint>) => {
    setWaypoints((current) => current.map((waypoint) => waypoint.id === id ? { ...waypoint, ...fields } : waypoint));
    setFeedback({});
  }, []);
  const movePin = useCallback((id: string, coords: LatLng) => update(id, { coords }), [update]);

  /** Moves a Waypoint one position while preserving the order of the other Waypoints. */
  function reorder(index: number, offset: number) {
    setWaypoints((current) => {
      const next = [...current];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
    setFeedback({});
  }

  return (
    <form className="grid gap-5" onSubmit={(event) => {
      event.preventDefault();
      setFeedback({});
      startTransition(async () => {
        const result = await save({ name, status, waypoints: waypoints.map(({ id, label, instruction, coords }) => ({ id, label, instruction, coords })) });
        setFeedback(result);
      });
    }}>
      <fieldset disabled={pending} className="editor-layout">
        <div className="editor-map-panel">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <label className="grid gap-1 text-sm font-medium">Route name
            <input className={field} required maxLength={120} value={name} onChange={(event) => { setName(event.target.value); setFeedback({}); }} />
          </label>
          <label className="grid gap-1 text-sm font-medium">Route status
            <Select value={status} onChange={(event) => { setStatus(event.target.value as Route["status"]); setFeedback({}); }}>
              <option value="draft">Draft</option><option value="ready">Ready</option>
            </Select>
          </label>
        </div>
        <RouteMap center={center} pins={pins} onMove={movePin} line />
        {pins.length > 0 && <p className="text-sm text-muted-foreground">Drag a pin to move it, or focus it and use the arrow keys.</p>}
        </div>
        <div className="waypoint-panel">
        <div className="section-row"><h2 className="section-title">Waypoints</h2><span className="count">{waypoints.length}</span></div>
        {waypoints.length === 0 && <p className="text-sm text-muted-foreground">Add a waypoint to begin this route.</p>}
        <ol className="grid gap-3">
          {waypoints.map((waypoint, index) => {
            const photo = waypointPhotoUrl(waypoint.photoPath);
            return (
              <li key={waypoint.id} className="waypoint-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold"><span className="waypoint-number">{index + 1}</span> {index === 0 ? "Start" : "Waypoint"}</h3>
                  <div className="flex flex-wrap gap-1">
                    <Button type="button" size="icon" variant="ghost" disabled={index === 0} aria-label={`Move waypoint ${index + 1} up`} onClick={() => reorder(index, -1)}><ArrowUp /></Button>
                    <Button type="button" size="icon" variant="ghost" disabled={index === waypoints.length - 1} aria-label={`Move waypoint ${index + 1} down`} onClick={() => reorder(index, 1)}><ArrowDown /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Delete waypoint ${index + 1}`} onClick={() => {
                      setWaypoints((current) => current.filter(({ id }) => id !== waypoint.id));
                      setFeedback({});
                    }}><Trash2 /></Button>
                  </div>
                </div>
                <div className={photo ? "grid gap-3 md:grid-cols-[7rem_minmax(0,1fr)]" : "grid gap-3"}>
                  {photo && <img src={photo} loading="lazy" width={320} height={200} alt={waypoint.visualDescription || `View at waypoint ${index + 1}`} className="aspect-video w-full rounded-md bg-muted object-cover" />}
                  <div className="grid gap-2">
                    <label className="grid gap-1 text-sm font-medium">Label
                      <input className={field} value={waypoint.label} maxLength={120} onChange={(event) => update(waypoint.id, { label: event.target.value })} />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">Instruction
                      <textarea className={field} value={waypoint.instruction} maxLength={2000} rows={2} onChange={(event) => update(waypoint.id, { instruction: event.target.value })} />
                    </label>
                  </div>
                </div>
                {waypoint.coords ? (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-sm font-medium">Latitude
                      <input className={field} type="number" step="any" min={-90} max={90} required value={waypoint.coords.lat} onChange={(event) => {
                        if (event.target.value !== "") update(waypoint.id, { coords: { ...waypoint.coords!, lat: event.target.valueAsNumber } });
                      }} />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">Longitude
                      <input className={field} type="number" step="any" min={-180} max={180} required value={waypoint.coords.lng} onChange={(event) => {
                        if (event.target.value !== "") update(waypoint.id, { coords: { ...waypoint.coords!, lng: event.target.valueAsNumber } });
                      }} />
                    </label>
                  </div>
                ) : <p className="text-sm text-muted-foreground">{photo ? "No GPS position" : "Text-only waypoint"}</p>}
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="outline" className="justify-self-start" disabled={waypoints.length >= 150} onClick={() => {
          const id = crypto.randomUUID();
          setWaypoints((current) => [...current, {
            id, routeId: route.id, position: current.length,
            label: "", instruction: "", visualDescription: "", indoor: true, source: "manual",
          }]);
          setFeedback({});
        }}>Add text-only waypoint</Button>
        </div>
      </fieldset>
      <div className="editor-save form-actions">
        <Button disabled={pending}>{pending ? "Saving…" : "Save route"}</Button>
        {feedback.error && <p role="alert" className="text-sm text-destructive">{feedback.error}</p>}
        {feedback.message && <p role="status" className="text-sm">{feedback.message}</p>}
      </div>
    </form>
  );
}
