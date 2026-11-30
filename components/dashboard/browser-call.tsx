"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { BrowserVoiceConnection } from "@/lib/agent/browser-voice";

/** Opens the focused browser call and returns focus to its trigger when it closes. */
export function BrowserCall({ placeId, placeName, routeId, routeName }: {
  placeId: string; placeName: string; routeId: string; routeName: string;
}) {
  const router = useRouter();
  const session = useRef<BrowserVoiceConnection | null>(null);
  const orb = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const stopOnLeave = () => {
      const current = session.current;
      session.current = null;
      current?.end();
    };
    window.addEventListener("pagehide", stopOnLeave);
    return () => {
      window.removeEventListener("pagehide", stopOnLeave);
      stopOnLeave();
    };
  }, []);

  useEffect(() => {
    if (startedAt === null) return;
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  /** Opens and connects the call from the same gesture that requests microphone access. */
  function handleOpen(next: boolean) {
    if (!next) {
      const current = session.current;
      session.current = null;
      current?.end();
      setOpen(false);
      return;
    }
    if (session.current) return;
    setMuted(false);
    setError("");
    setStartedAt(null);
    setElapsed(0);
    setOpen(true);
    const connection = new BrowserVoiceConnection({
      connected: () => {
        if (session.current === connection) setStartedAt(Date.now());
      },
      inputLevel: (level) => orb.current?.style.setProperty("--mic-level", level.toFixed(3)),
      saved: () => router.refresh(),
      ended: (reason) => {
        if (session.current !== connection) return;
        session.current = null;
        setStartedAt(null);
        if (reason) setError(reason);
        else setOpen(false);
      },
    });
    session.current = connection;
    void connection.start(placeId, routeId);
  }

  const connected = startedAt !== null;
  const duration = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const MicIcon = muted ? MicOff : Mic;
  return <Dialog.Root open={open} onOpenChange={handleOpen}>
    <Dialog.Trigger asChild><Button type="button" className="w-full"><Mic />Start browser call</Button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="drawer-overlay browser-call-overlay" />
      <Dialog.Content className="browser-call" data-connected={connected} data-muted={muted}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}>
        <header className="browser-call-heading">
          <Dialog.Title>{placeName}</Dialog.Title>
          <Dialog.Description>{routeName}</Dialog.Description>
        </header>
        <div className="browser-call-center">
          <div ref={orb} aria-hidden="true" className="browser-call-orb">
            <div className="browser-call-orb-field" />
            <div className="browser-call-orb-dots" />
          </div>
          <div className="browser-call-status">
            {error
              ? <p role="alert">{error}</p>
              : <>
                <p role="status">{connected ? muted ? "Microphone muted" : "In call" : "Connecting…"}</p>
                {connected && <span aria-label="Call duration">{duration}</span>}
              </>}
          </div>
        </div>
        <div className="browser-call-controls">
          <Button type="button" variant="secondary" aria-pressed={muted} disabled={!connected} onClick={() => {
            const current = session.current;
            if (!current) return;
            current.setMuted(!muted);
            setMuted(!muted);
          }}><MicIcon />Mute</Button>
          <Dialog.Close asChild><Button type="button" variant="destructive"><PhoneOff />End call</Button></Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
