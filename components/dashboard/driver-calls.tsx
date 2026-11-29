"use client";

import { useActionState, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import type { DashboardFormState, Route } from "@/lib/types";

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
    <div className="flex flex-wrap items-start gap-3">
      <Dialog.Root>
        <Dialog.Trigger asChild><Button>Guide a driver</Button></Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-dvh w-full max-w-lg overflow-auto rounded-t-xl border bg-background p-5 shadow-lg sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:rounded-none">
            <div className="flex items-center justify-between gap-3">
              <Dialog.Title className="text-xl font-semibold tracking-tight">Guide a driver</Dialog.Title>
              <Dialog.Close asChild><Button variant="ghost">Close</Button></Dialog.Close>
            </div>
            <Dialog.Description className="mt-2 mb-4 text-sm text-muted-foreground">
              Choose the route the driver should follow and enter their phone number. For now, this saves a call record without dialing.
            </Dialog.Description>
            <form className="grid gap-4" action={submitPhone}>
              <label className="grid gap-1 text-sm font-medium">Route
                <select name="routeId" className="w-full rounded-md border bg-background px-3 py-2">{routeOptions}</select>
              </label>
              <label className="grid gap-1 text-sm font-medium">Driver phone number
                <input name="driverPhone" type="tel" autoComplete="tel" placeholder="+91" maxLength={25} required className="w-full rounded-md border bg-background px-3 py-2" value={driverPhone} onChange={(event) => setDriverPhone(event.target.value)} />
              </label>
              <Button className="justify-self-start" disabled={calling}>{calling ? "Saving…" : "Start call"}</Button>
              {phoneState.error && <p role="alert" className="text-sm text-destructive">{phoneState.error}</p>}
              {phoneState.message && <p role="status" className="text-sm">{phoneState.message}</p>}
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {testAction && (
        <form action={submitTest} className="grid max-w-full gap-2">
          {routes.length === 1 ? <input type="hidden" name="routeId" value={routes[0].id} /> : (
            <label className="grid gap-1 text-sm font-medium">Test route
              <select name="routeId" className="w-full rounded-md border bg-background px-3 py-2">{routeOptions}</select>
            </label>
          )}
          <Button variant="outline" className="justify-self-start" disabled={testing}>{testing ? "Creating…" : "Test call"}</Button>
          {testState.error && <p role="alert" className="text-sm text-destructive">{testState.error}</p>}
          {testState.callId && (
            <div role="status" className="grid gap-1 text-sm">
              <p>Paste this call ID into the Sarvam dashboard.</p>
              <code className="break-all select-all">{testState.callId}</code>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
