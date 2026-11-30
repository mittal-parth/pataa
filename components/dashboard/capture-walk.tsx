"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Circle, Clock3, LoaderCircle, LocateFixed, Pause, Play, Square } from "lucide-react";
import { BackLink } from "@/components/dashboard/navigation";
import { Button } from "@/components/ui/button";
import { captureLimits } from "@/lib/capture-limits";
import type { LatLng, WalkRecording } from "@/lib/types";

const frameIntervalMs = 2000;
const degrees = Math.PI / 180;

const guide = [
  {
    title: "Start at a familiar spot",
    instruction: "Start recording somewhere your driver can find, like a corner shop or the main gate.",
    image: "/place-covers/shop.webp",
    alt: "A corner shop with a green striped awning",
  },
  {
    title: "Show the way",
    instruction: "Point your camera ahead. Say where to turn and what to look for.",
    image: "/neighborhood.webp",
    alt: "A dotted path winds past shops and trees to a home",
  },
  {
    title: "Stop at your door",
    instruction: "Show the entrance and tap Stop recording. You can then check the directions for your driver.",
    image: "/place-covers/bungalow.webp",
    alt: "A purple gate leads to the front door of a house",
  },
];

/** Sends one capture request and retries transport and server failures once. */
async function captureRequest(url: string, options: RequestInit) {
  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, options);
    } catch {
      if (attempt === 0 && options.method !== "POST") continue;
      throw new Error("The upload connection was interrupted.");
    }
    if (response.ok) return response;
    if (attempt === 0 && response.status >= 500 && options.method !== "POST") continue;
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? "The capture request failed.");
  }
}

/** Measures approximate walking distance between GPS fixes in meters. */
function distanceBetween(first: LatLng, second: LatLng) {
  const x = (second.lng - first.lng) * Math.cos((first.lat + second.lat) * degrees / 2);
  return Math.hypot(x, second.lat - first.lat) * degrees * 6_371_000;
}

/** Captures and uploads frames, GPS, compass heading, and audio narration for a walk. */
export function CaptureWalk({ placeId, placeName }: { placeId: string; placeName: string }) {
  const router = useRouter();
  const preview = useRef<HTMLVideoElement>(null);
  const active = useRef<WalkRecording | null>(null);
  const mounted = useRef(false);
  const gpsWatch = useRef<number | undefined>(undefined);
  const location = useRef<LatLng | undefined>(undefined);
  const compass = useRef<number | undefined>(undefined);
  const orientationListener = useRef<((event: DeviceOrientationEvent) => void) | undefined>(undefined);
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "uploading" | "drafting">("idle");
  const [step, setStep] = useState(0);
  const lastStep = step === guide.length - 1;
  const [guidePaused, setGuidePaused] = useState(false);
  const [guideVisible, setGuideVisible] = useState(false);
  const swipeOrigin = useRef<{ x: number; y: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const startButton = useRef<HTMLButtonElement>(null);
  const cameraTitle = useRef<HTMLHeadingElement>(null);
  const [gps, setGps] = useState("Waiting for GPS");
  const [progress, setProgress] = useState({ queued: 0, uploaded: 0 });
  const [error, setError] = useState("");

  useEffect(() => {
    if (phase === "starting") cameraTitle.current?.focus();
    if (phase === "idle" && error) startButton.current?.focus();
  }, [phase, error]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyPreference = () => setGuidePaused(preference.matches);
    applyPreference();
    preference.addEventListener("change", applyPreference);
    return () => preference.removeEventListener("change", applyPreference);
  }, []);

  useEffect(() => {
    const updateVisibility = () => setGuideVisible(!document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  /** Releases browser sensors when the walk stops or the Owner leaves the page. */
  function stopSensors() {
    if (gpsWatch.current !== undefined) navigator.geolocation.clearWatch(gpsWatch.current);
    gpsWatch.current = undefined;
    if (orientationListener.current) {
      window.removeEventListener("deviceorientation", orientationListener.current);
      window.removeEventListener("deviceorientationabsolute", orientationListener.current);
      orientationListener.current = undefined;
    }
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopSensors();
      const recording = active.current;
      active.current = null;
      if (recording) {
        window.clearInterval(recording.timer);
        if (recording.recorder.state !== "inactive") recording.recorder.stop();
        recording.stream.getTracks().forEach((track) => track.stop());
        void fetch(recording.uploadUrl, { method: "DELETE", keepalive: true }).catch(() => {});
      }
    };
  }, []);

  /** Samples a still image and queues it for upload alongside ongoing recording. */
  function takeFrame(recording: WalkRecording, force = false) {
    const video = preview.current;
    if (!video?.videoWidth || video.readyState < 2 || recording.frames >= captureLimits.frameCount || recording.error) return;

    const tMs = performance.now() - recording.startedAt;
    const coords = location.current;
    const sinceLast = tMs - recording.lastFrameAt;
    const moved = coords && recording.lastCoords && distanceBetween(recording.lastCoords, coords) >= 5;
    if (recording.frames > 0 && sinceLast < frameIntervalMs && !force && (!moved || sinceLast < 500)) return;
    if (force && recording.frames > 0 && sinceLast < 500) return;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(640, video.videoWidth);
    canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = recording.frames++;
    recording.lastCoords = coords;
    recording.lastFrameAt = tMs;
    const metadata = JSON.stringify({ tMs, coords, headingDeg: compass.current });
    const image = new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));

    setProgress((value) => ({ ...value, queued: value.queued + 1 }));
    recording.queue = recording.queue.then(async () => {
      if (recording.error || active.current !== recording) return;
      const blob = await image;
      if (!blob) throw new Error("A camera frame couldn’t be saved.");
      await captureRequest(`${recording.uploadUrl}?file=${frame}`, {
        method: "PUT", body: blob, headers: { "x-frame-metadata": metadata },
      });
      if (mounted.current) setProgress((value) => ({ ...value, uploaded: value.uploaded + 1 }));
    }).catch((failure: unknown) => {
      recording.error = failure instanceof Error ? failure.message : "A camera frame couldn’t be uploaded.";
      if (mounted.current) setError(recording.error);
    });
  }

  /** Stops recording, sends remaining media, and opens the resulting Route draft. */
  async function finish(recording: WalkRecording) {
    if (active.current !== recording || recording.finishing) return;
    recording.finishing = true;
    window.clearInterval(recording.timer);
    takeFrame(recording, true);
    stopSensors();
    if (recording.recorder.state !== "inactive") recording.recorder.stop();
    recording.stream.getTracks().forEach((track) => track.stop());
    setPhase("uploading");

    try {
      const [narration] = await Promise.all([recording.narration, recording.queue]);
      if (active.current !== recording) return;
      if (recording.error) throw new Error(recording.error);
      if (!recording.frames || !narration.size) throw new Error("The camera or microphone did not capture a walk. Record again.");
      await captureRequest(`${recording.uploadUrl}?file=narration`, { method: "PUT", body: narration });
      if (active.current !== recording) return;
      setPhase("drafting");
      const result = await captureRequest(recording.uploadUrl, { method: "PATCH" });
      const { editorPath } = await result.json();
      if (active.current !== recording) return;
      active.current = null;
      router.push(editorPath);
    } catch (failure) {
      if (active.current !== recording) return;
      active.current = null;
      void fetch(recording.uploadUrl, { method: "DELETE", keepalive: true }).catch(() => {});
      setError(failure instanceof Error ? failure.message : "The walk couldn’t be saved. Record again.");
      setPhase("idle");
    }
  }

  /** Obtains device permission and starts a new private capture. */
  async function start() {
    setElapsed(0);
    setError("");
    setGps("Waiting for GPS");
    setProgress({ queued: 0, uploaded: 0 });
    setPhase("starting");
    location.current = undefined;
    compass.current = undefined;
    let stream: MediaStream | undefined;
    let uploadUrl: string | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error("Use a browser with camera and microphone access over HTTPS.");
      }
      const orientation = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<"granted" | "denied">;
      };
      const orientationPermission = orientation?.requestPermission?.().catch(() => "denied");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: true });
      if (!mounted.current) return;
      const response = await captureRequest("/api/dashboard/capture", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ placeId }),
      });
      const { captureId } = await response.json();
      uploadUrl = `/api/dashboard/capture/${captureId}`;
      if (!mounted.current || !preview.current) return;

      const audio = new MediaStream(stream.getAudioTracks());
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(audio, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 });
      const chunks: Blob[] = [];
      recorder.addEventListener("dataavailable", ({ data }) => { if (data.size) chunks.push(data); });
      let rejectNarration: (reason?: unknown) => void;
      const narration = new Promise<Blob>((resolve, reject) => {
        rejectNarration = reject;
        recorder.addEventListener("stop", () => resolve(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type })), { once: true });
      });
      void narration.catch(() => {});
      recorder.start(1000);
      const recording: WalkRecording = {
        uploadUrl, stream, recorder, narration, startedAt: performance.now(),
        frames: 0, lastFrameAt: -Infinity, queue: Promise.resolve(),
      };
      active.current = recording;
      recorder.addEventListener("error", () => {
        const failure = new Error("The microphone stopped recording.");
        recording.error = failure.message;
        rejectNarration(failure);
        void finish(recording);
      }, { once: true });
      recorder.addEventListener("stop", () => void finish(recording), { once: true });
      for (const track of stream.getVideoTracks()) {
        track.addEventListener("ended", () => void finish(recording), { once: true });
      }

      preview.current.srcObject = stream;
      void preview.current.play().catch(() => {});
      if (navigator.geolocation) {
        gpsWatch.current = navigator.geolocation.watchPosition(({ coords }) => {
          location.current = { lat: coords.latitude, lng: coords.longitude, accuracyM: coords.accuracy };
          setGps(`GPS accuracy ±${Math.round(coords.accuracy)} m`);
          if (active.current === recording && !recording.finishing) takeFrame(recording);
        }, () => {
          location.current = undefined;
          setGps("GPS unavailable");
        }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 });
      } else {
        setGps("GPS unavailable");
      }

      void Promise.resolve(orientationPermission).then((permission) => {
        if (active.current !== recording || recorder.state !== "recording" || permission === "denied") return;
        orientationListener.current = (event) => {
          const iosHeading = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
          const heading = iosHeading ?? (event.absolute && event.alpha !== null ? 360 - event.alpha : undefined);
          if (heading !== undefined && Number.isFinite(heading)) compass.current = (heading + 360) % 360;
        };
        window.addEventListener("deviceorientation", orientationListener.current);
        window.addEventListener("deviceorientationabsolute", orientationListener.current);
      });
      recording.timer = window.setInterval(() => {
        setElapsed(Math.floor((performance.now() - recording.startedAt) / 1000));
        takeFrame(recording);
        if (recording.frames >= captureLimits.frameCount || performance.now() - recording.startedAt >= captureLimits.durationMs) {
          void finish(recording);
        }
      }, 250);
      setPhase("recording");
    } catch (failure) {
      if (!mounted.current) return;
      const message = failure instanceof DOMException
        ? "Allow access to the camera and microphone, then try again."
        : failure instanceof Error ? failure.message : "The camera couldn’t start.";
      if (active.current) {
        active.current.error = message;
        void finish(active.current);
      } else {
        setError(message);
        setPhase("idle");
      }
    } finally {
      if (!active.current) {
        stream?.getTracks().forEach((track) => track.stop());
        if (uploadUrl) void fetch(uploadUrl, { method: "DELETE", keepalive: true }).catch(() => {});
      }
    }
  }

  if (phase === "idle") return (
    <section className="walk-guide" aria-label="How to record a walk" aria-roledescription="carousel"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || (event.target as HTMLElement).closest("a, button")) return;
          swipeOrigin.current = { x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { swipeOrigin.current = null; }}
        onPointerUp={(event) => {
          const origin = swipeOrigin.current;
          swipeOrigin.current = null;
          if (!origin) return;
          const distance = event.clientX - origin.x;
          if (Math.abs(distance) > 45 && Math.abs(distance) > Math.abs(event.clientY - origin.y)) {
            setStep(Math.max(0, Math.min(guide.length - 1, step + (distance < 0 ? 1 : -1))));
          }
        }}>
      <div className="walk-scene">
        {guide.map((item, index) => (
          <img key={item.image} src={item.image} alt={item.alt} aria-hidden={index !== step} draggable={false} />
        ))}
        <header className="walk-guide-header">
          <BackLink href={`/places/${placeId}`} parent={placeName} />
          <div className="walk-context"><small>{placeName}</small><h1>Record a walk</h1></div>
        </header>
      </div>
      <div className="walk-guide-sheet">
        <div className="walk-guide-content">
          <div className="walk-guide-nav">
            <div className="walk-step-pills" role="group" aria-label="Guide steps">
              {guide.map((item, index) => (
                <button key={item.title} type="button" aria-label={`Step ${index + 1} of ${guide.length}: ${item.title}`}
                  aria-current={step === index ? "step" : undefined} onClick={() => setStep(index)}>
                  <span className="walk-step-track" aria-hidden="true">
                    <span className="walk-step-fill" data-filled={index < step || (lastStep && index === step)}
                      data-countdown={index === step && !lastStep}
                      style={{ animationPlayState: guidePaused || !guideVisible ? "paused" : "running" }}
                      onAnimationEnd={() => { if (index === step && !lastStep) setStep(index + 1); }} />
                  </span>
                </button>
              ))}
            </div>
            {!lastStep && <Button size="icon" variant="ghost" aria-label={guidePaused ? "Resume slideshow" : "Pause slideshow"}
              onClick={() => setGuidePaused(!guidePaused)}>{guidePaused ? <Play /> : <Pause />}</Button>}
          </div>
          <div aria-live={guidePaused || lastStep ? "polite" : "off"} aria-atomic="true" className="walk-guide-copy">
            {guide.map((item, index) => (
              <div key={item.title} aria-hidden={index !== step}>
                <h2>{item.title}</h2>
                <p>{item.instruction}</p>
              </div>
            ))}
          </div>
          <div className="walk-guide-actions">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {lastStep
              ? <Button ref={startButton} size="lg" onClick={() => void start()}><Circle fill="currentColor" />Start recording</Button>
              : <span><Clock3 size={15} />Record up to {captureLimits.durationMs / 60000} minutes</span>}
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <section className="walk-camera" aria-label="Walk recorder">
      <video ref={preview} autoPlay playsInline muted aria-label="Camera preview" />
      <div className="walk-camera-top">
        {phase === "starting" && <BackLink href={`/places/${placeId}`} parent={placeName} />}
        <h1 ref={cameraTitle} tabIndex={-1} className="walk-camera-status" aria-live="polite">
          {phase === "recording" ? <><i aria-hidden="true" />Recording</> :
            <><LoaderCircle className="animate-spin" size={16} />{phase === "starting" ? "Opening camera…" : phase === "uploading" ? "Saving walk…" : "Drafting directions…"}</>}
        </h1>
        {phase === "recording" && <span className="walk-time" role="timer" aria-label="Recording time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>}
      </div>
      <div className="walk-camera-bottom">
        {phase === "recording" && <span className="walk-camera-gps"><LocateFixed size={16} />{gps}</span>}
        {(phase === "recording" || phase === "uploading") && (
          <label className="walk-upload">
            {phase === "uploading" && progress.uploaded === progress.queued ? "Uploading narration…" : `Frames uploaded ${progress.uploaded} of ${progress.queued}`}
            {phase === "uploading" && <progress max={Math.max(1, progress.queued)} value={progress.uploaded} />}
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        {phase === "recording" && <Button size="lg" className="walk-stop-recording" onClick={() => { if (active.current) void finish(active.current); }}><Square fill="currentColor" />Stop recording</Button>}
      </div>
    </section>
  );
}
