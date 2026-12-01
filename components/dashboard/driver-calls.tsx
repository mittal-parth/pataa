"use client";

import { Select } from "@/components/ui/select";
import { useActionState, useEffect, useState } from "react";
import { Check, Clipboard, ClipboardList, ExternalLink, FlaskConical, History, Mic, Phone } from "lucide-react";
import { Drawer } from "./drawer";
import { BrowserCall } from "./browser-call";
import { Button } from "@/components/ui/button";
import type { DashboardFormState, GuidanceCall, Route } from "@/lib/types";

/** Copies a diagnostic identifier on demand and announces the outcome. */
function CopyId({ value, label, interaction = false }: { value: string; label: string; interaction?: boolean }) {
  const [result, setResult] = useState("");
  const Icon = result === "Copied" ? Check : interaction ? ClipboardList : Clipboard;
  return <span className="copy-id"><button type="button" className="call-tool" aria-label={label} title={label}
    onBlur={() => setResult("")} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setResult("Copied");
      } catch {
        setResult("Copy failed");
      }
    }}><Icon size={16} /></button><span role="status" className={result ? "copy-notice" : "sr-only"}>{result}</span></span>;
}

/** Opens a driver call sheet and exposes the development test call form. */
export function DriverCalls({ placeId, placeName, routes, phoneAction, testAction }: {
  placeId: string;
  placeName: string;
  routes: Pick<Route, "id" | "name">[];
  phoneAction: (state: DashboardFormState, form: FormData) => Promise<DashboardFormState>;
  testAction?: (state: DashboardFormState, form: FormData) => Promise<DashboardFormState>;
}) {
  const [phoneState, submitPhone, calling] = useActionState(phoneAction, {});
  const [testState, submitTest, testing] = useActionState(testAction ?? phoneAction, {});
  const [driverPhone, setDriverPhone] = useState("");
  const [mode, setMode] = useState<"browser" | "phone">("browser");
  const [routeId, setRouteId] = useState(routes[0]?.id);
  const routeOptions = routes.map(({ id, name }) => <option key={id} value={id}>{name}</option>);
  if (!routes.length) return <p className="text-sm text-muted-foreground">Mark a route Ready to guide a driver.</p>;
  const selectedRoute = routes.find(({ id }) => id === routeId) ?? routes[0];

  return (
    <Drawer title="Guide a driver" description="Choose a route and how to connect to the guidance agent."
        trigger={<Button><Phone />Guide a driver</Button>}>
      <form className="grid gap-4" action={submitPhone}>
        <fieldset className="call-method">
          <legend className="sr-only">Call method</legend>
          <label><input type="radio" name="callMethod" checked={mode === "browser"} onChange={() => setMode("browser")} />In browser</label>
          <label><input type="radio" name="callMethod" checked={mode === "phone"} onChange={() => setMode("phone")} />By phone</label>
        </fieldset>
        <label className="entry-field">Route
          <Select name="routeId" value={selectedRoute.id} onChange={(event) => setRouteId(event.target.value)}>{routeOptions}</Select>
        </label>
        {mode === "browser"
          ? <BrowserCall placeId={placeId} placeName={placeName} routeId={selectedRoute.id} routeName={selectedRoute.name} />
          : <>
            <label className="entry-field">Driver phone number
              <input name="driverPhone" type="tel" autoComplete="tel" placeholder="+91" maxLength={25} required value={driverPhone} onChange={(event) => setDriverPhone(event.target.value)} />
            </label>
            <Button className="w-full" disabled={calling}>{calling ? "Requesting call…" : "Start call"}</Button>
            {phoneState.error && <p role="alert" className="text-sm text-destructive">{phoneState.error}</p>}
            {phoneState.message && <p role="status" className="text-sm">{phoneState.message}</p>}
          </>}
      </form>
      {testAction && (
        <details className="call-history mt-4 border-t border-border pt-2">
          <summary>Development tools</summary>
          <form action={submitTest} className="grid max-w-full gap-2">
            {routes.length === 1 ? <input type="hidden" name="routeId" value={routes[0].id} /> : (
              <label className="entry-field">Test route
                <Select name="routeId">{routeOptions}</Select>
              </label>
            )}
            <Button variant="outline" className="justify-self-start" disabled={testing}>{testing ? "Creating…" : "Test call"}</Button>
            {testState.error && <p role="alert" className="text-sm text-destructive">{testState.error}</p>}
            {testState.callId && (
              <div className="flex items-center justify-between rounded-xl bg-secondary px-3 text-sm">
                <span role="status">Test call created</span><CopyId value={testState.callId} label="Copy call ID" />
              </div>
            )}
          </form>
        </details>
      )}
    </Drawer>
  );
}

/** Keeps the Place's call history current while open and when the app returns to the foreground. */
export function CallHistory({ placeId, initialCalls, sarvamLogUrl }: {
  placeId: string;
  initialCalls: GuidanceCall[];
  sarvamLogUrl?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [updated, setUpdated] = useState<{ base: GuidanceCall[]; calls: GuidanceCall[] }>();
  const calls = updated?.base === initialCalls ? updated.calls : initialCalls;

  useEffect(() => {
    let request: AbortController | undefined;
    let timer: number | undefined;

    function pause() {
      window.clearTimeout(timer);
      request?.abort();
      request = undefined;
    }

    async function refresh() {
      if (document.hidden || request) return;
      window.clearTimeout(timer);
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch(`/api/dashboard/places/${encodeURIComponent(placeId)}/calls`, { signal: current.signal });
        if (!response.ok) return;
        const calls: GuidanceCall[] = await response.json();
        if (!current.signal.aborted) setUpdated({ base: initialCalls, calls });
      } catch {
        // Keep the last available history during an interrupted connection.
      } finally {
        if (request === current) {
          request = undefined;
          if (expanded && !document.hidden) timer = window.setTimeout(refresh, 5_000);
        }
      }
    }

    function onVisibilityChange() {
      if (document.hidden) pause();
      else void refresh();
    }

    if (expanded) void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", refresh);
    return () => {
      pause();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", refresh);
    };
  }, [placeId, expanded, initialCalls]);

  return <section aria-label="Driver activity">
    <details className="call-history activity-log" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary><History size={19} /><span>Call history</span><small>{calls.length}</small></summary>
      {calls.length ? <ul aria-label="Call history">
        {calls.map((call) => <li key={call.id} className="call-row">
          <span className="call-icon">{call.mode === "dashboard_test" ? <FlaskConical size={17} /> : call.mode === "browser" ? <Mic size={17} /> : <Phone size={17} />}</span>
          <div className="call-info"><strong>{call.mode === "dashboard_test" ? "Test call" : call.mode === "browser" ? "Browser call" : call.driverPhone || "Driver call"}</strong>
            <small><span aria-live="polite" className="capitalize">{call.status.replaceAll("_", " ")}</span> · <time dateTime={call.createdAt}>{new Date(call.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</time></small></div>
          <div className="call-tools">
            <CopyId value={call.id} label="Copy call ID" />
            {call.sarvamInteractionId && <>
              <CopyId value={call.sarvamInteractionId} label="Copy interaction ID" interaction />
              <a className="call-tool" aria-label={sarvamLogUrl ? "Open Sarvam call log" : "Open Sarvam dashboard"} title="View in Sarvam"
                href={sarvamLogUrl?.replace("{interaction_id}", encodeURIComponent(call.sarvamInteractionId)) || "https://apps.sarvam.ai/"} target="_blank" rel="noreferrer"><ExternalLink size={16} /></a>
            </>}
          </div>
        </li>)}
      </ul> : <p className="empty-calls"><ClipboardList size={16} />No calls yet.</p>}
    </details>
  </section>;
}
