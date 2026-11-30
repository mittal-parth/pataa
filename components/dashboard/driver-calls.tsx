"use client";

import { Select } from "@/components/ui/select";
import { useActionState, useState } from "react";
import { Check, Clipboard, ClipboardList, Phone } from "lucide-react";
import { Drawer } from "./drawer";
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
export function DriverCalls({ routes, phoneAction, testAction }: {
  routes: Pick<Route, "id" | "name">[];
  phoneAction: (state: DashboardFormState, form: FormData) => Promise<DashboardFormState>;
  testAction?: (state: DashboardFormState, form: FormData) => Promise<DashboardFormState>;
}) {
  const [phoneState, submitPhone, calling] = useActionState(phoneAction, {});
  const [testState, submitTest, testing] = useActionState(testAction ?? phoneAction, {});
  const [driverPhone, setDriverPhone] = useState("");
  const routeOptions = routes.map(({ id, name }) => <option key={id} value={id}>{name}</option>);
  if (!routes.length) return <p className="text-sm text-muted-foreground">Mark a route Ready to guide a driver.</p>;

  return (
    <Drawer title="Guide a driver" description="Choose a route and enter the driver’s number. This saves a test call record without dialing."
        trigger={<Button><Phone />Guide a driver</Button>}>
      <form className="grid gap-4" action={submitPhone}>
        <label className="grid gap-1 text-sm font-medium">Route
          <Select name="routeId">{routeOptions}</Select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Driver phone number
          <input name="driverPhone" type="tel" autoComplete="tel" placeholder="+91" maxLength={25} required className="w-full rounded-md border bg-background px-3 py-2" value={driverPhone} onChange={(event) => setDriverPhone(event.target.value)} />
        </label>
        <Button className="w-full" disabled={calling}>{calling ? "Saving…" : "Start call"}</Button>
        {phoneState.error && <p role="alert" className="text-sm text-destructive">{phoneState.error}</p>}
        {phoneState.message && <p role="status" className="text-sm">{phoneState.message}</p>}
      </form>
      {testAction && (
        <details className="call-history mt-4 border-t border-border pt-2">
          <summary>Development tools</summary>
          <form action={submitTest} className="grid max-w-full gap-2">
            {routes.length === 1 ? <input type="hidden" name="routeId" value={routes[0].id} /> : (
              <label className="grid gap-1 text-sm font-medium">Test route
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
