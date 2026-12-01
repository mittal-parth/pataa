"use client";

import { Select } from "@/components/ui/select";
import { useActionState, useState } from "react";
import { Check, Clipboard, ClipboardList, Phone } from "lucide-react";
import { Drawer } from "./drawer";
import { BrowserCall } from "./browser-call";
import { Button } from "@/components/ui/button";
import type { DashboardFormState, Route } from "@/lib/types";

/** Copies a diagnostic identifier on demand and announces the outcome. */
export function CopyId({ value, label, interaction = false }: { value: string; label: string; interaction?: boolean }) {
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
