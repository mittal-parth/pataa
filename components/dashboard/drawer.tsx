"use client";

/** Presents one task in a mobile bottom sheet or a desktop dialog. */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Keeps close, focus restoration and keyboard behavior consistent for dashboard tasks. */
export function Drawer({ title, description, trigger, children }: {
  title: string; description: string; trigger: ReactElement; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const dragStart = useRef<number | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="drawer-overlay" />
      <Dialog.Content className="task-drawer" ref={sheet}>
        <button type="button" className="drawer-grip" aria-label="Dismiss sheet" onClick={() => setOpen(false)}
          onPointerDown={(event) => {
            dragStart.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (dragStart.current !== null) sheet.current?.style.setProperty("--pull", `${Math.max(0, event.clientY - dragStart.current)}px`);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            sheet.current?.style.removeProperty("--pull");
          }}
          onPointerUp={(event) => {
            if (dragStart.current !== null && event.clientY - dragStart.current > 48) setOpen(false);
            dragStart.current = null;
            sheet.current?.style.removeProperty("--pull");
          }}><span /></button>
        <header className="drawer-heading">
          <Dialog.Title className="section-title">{title}</Dialog.Title>
          <Dialog.Close asChild><Button size="icon" variant="secondary" aria-label="Close"><X /></Button></Dialog.Close>
        </header>
        <Dialog.Description className="mb-5 text-sm text-muted-foreground">{description}</Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
