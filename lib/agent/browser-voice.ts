/** Runs a single Sarvam browser interaction and owns its microphone and playback resources. */
import type { BrowserVoiceEvents, BrowserVoiceMessage, BrowserVoiceResult, BrowserVoiceSession } from "@/lib/types";

const callEndpoint = "/api/dashboard/browser-call";
const sampleRate = 16_000;

export class BrowserVoiceConnection {
  private context?: AudioContext;
  private microphone?: MediaStream;
  private worklet?: AudioWorkletNode;
  private socket?: WebSocket;
  private session?: BrowserVoiceSession;
  private interactionId?: string;
  private deadline?: ReturnType<typeof setTimeout>;
  private startedAt = 0;
  private stopped = false;
  private nextPlaybackTime = 0;
  private readonly playback = new Set<AudioBufferSourceNode>();
  private level = 0;
  private muted = false;

  constructor(private readonly events: BrowserVoiceEvents) {}

  /** Starts the mic from the click gesture and connects it to one signed interaction. */
  async start(placeId: string, routeId: string) {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      this.end("Browser calls need microphone access over HTTPS.");
      return;
    }
    try {
      const context = this.context = new AudioContext({ sampleRate });
      await context.resume();
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.stopped) {
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }
      this.microphone = microphone;
      await context.audioWorklet.addModule("/browser-voice-input.js");
      if (this.stopped) return;
      this.worklet = new AudioWorkletNode(context, "browser-voice-input");
      this.worklet.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => this.sendMic(data);
      context.createMediaStreamSource(microphone).connect(this.worklet);
      this.worklet.connect(context.destination);

      const response = await fetch(callEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placeId, routeId }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        this.end(response.status === 401 ? "Sign in again to start a browser call." : "Couldn’t connect the browser call.");
        return;
      }
      const session: BrowserVoiceSession = this.session = payload;
      if (this.stopped) {
        this.saveResult();
        return;
      }

      const url = new URL(session.url);
      url.searchParams.set("interaction_type", "call");
      url.searchParams.set("user_identifier", session.callId);
      url.searchParams.set("user_identifier_type", "custom");
      url.searchParams.set("input_sample_rate", String(sampleRate));
      url.searchParams.set("output_sample_rate", String(sampleRate));
      this.openSocket(url, session);
    } catch (error) {
      if (this.stopped) return;
      const permissionDenied = error instanceof DOMException
        && ["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(error.name);
      const noMic = error instanceof DOMException && ["NotFoundError", "NotReadableError"].includes(error.name);
      this.end(permissionDenied ? "Allow microphone access to make a browser call."
        : noMic ? "Check that your microphone is connected and available." : "Couldn’t connect the browser call.");
    }
  }

  /** Mutes the local capture track while keeping the provider's input clock running. */
  setMuted(muted: boolean) {
    this.muted = muted;
    this.level = 0;
    this.microphone?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    this.events.inputLevel(0);
  }

  /** Stops capture, playback and the provider session immediately. */
  end(error?: string) {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.deadline);
    if (this.socket?.readyState === WebSocket.OPEN) this.send("client.action.interaction_end");
    if (this.socket && this.socket.readyState < WebSocket.CLOSING) this.socket.close(1000);
    this.microphone?.getTracks().forEach((track) => track.stop());
    if (this.worklet) {
      this.worklet.port.onmessage = null;
      this.worklet.disconnect();
      this.worklet.port.close();
    }
    this.clearPlayback();
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
    this.events.inputLevel(0);
    this.saveResult();
    this.events.ended(error);
  }

  /** Negotiates the voice interaction and handles only transport events needed by the call. */
  private openSocket(url: URL, session: BrowserVoiceSession) {
    const socket = this.socket = new WebSocket(url);
    this.deadline = setTimeout(() => this.end("The browser call took too long to connect."), 12_000);
    socket.onopen = () => this.send("client.action.interaction_start", {
      agent_variables: { call_id: session.callId },
      initial_language_name: session.openingLanguage,
    });
    socket.onerror = () => this.end("The browser call couldn’t stay connected.");
    socket.onclose = () => this.end("The browser call disconnected.");
    socket.onmessage = ({ data }) => {
      if (this.stopped || typeof data !== "string") return;
      try {
        const message: BrowserVoiceMessage = JSON.parse(data);
        if (typeof message.interaction_id === "string") this.interactionId ??= message.interaction_id;
        switch (message.type) {
          case "server.action.interaction_connected":
            this.markConnected();
            break;
          case "server.media.audio_chunk":
          case "server.media.audio":
            if (typeof message.audio_base64 === "string" && message.audio_base64) {
              this.play(message.audio_base64, message.sample_rate);
              this.markConnected();
            }
            break;
          case "server.event.user_interrupt":
            this.clearPlayback();
            break;
          case "server.system.ping":
            this.send("client.system.pong", { event_id: message.event_id });
            break;
          case "server.action.interaction_end":
            clearTimeout(this.deadline);
            this.deadline = setTimeout(() => this.end(),
              Math.max(0, this.nextPlaybackTime - (this.context?.currentTime ?? 0)) * 1000);
            socket.onclose = null;
            socket.onerror = null;
            socket.onmessage = null;
            break;
        }
      } catch {
        // A malformed or unknown provider message does not interrupt the call.
      }
    };
  }

  /** Treats the first agent audio as readiness when the provider skips its acknowledgement. */
  private markConnected() {
    if (this.startedAt) return;
    clearTimeout(this.deadline);
    this.startedAt = Date.now();
    this.events.connected();
  }

  /** Streams PCM and derives a smoothed orb level from the same mic frames. */
  private sendMic(data: ArrayBuffer) {
    if (this.stopped || this.socket?.readyState !== WebSocket.OPEN) return;
    if (this.socket.bufferedAmount > 64_000) return;
    const samples = new Int16Array(data);
    const bytes = new Uint8Array(data);
    if (this.muted) bytes.fill(0);
    const squared = samples.reduce((sum, value) => sum + (value / 32768) ** 2, 0);
    const level = Math.min(1, Math.sqrt(squared / samples.length) * 5);
    this.level += (level - this.level) * (level > this.level ? 0.45 : 0.16);
    this.events.inputLevel(this.muted ? 0 : this.level);
    this.send("client.media.audio_chunk", {
      audio_base64: btoa(String.fromCharCode(...bytes)), format: "audio/wav", sample_rate: sampleRate,
    });
  }

  /** Schedules decoded audio on one clock so consecutive agent packets play continuously. */
  private play(encoded: string, rate = sampleRate) {
    const context = this.context;
    if (!context || (rate !== 16_000 && rate !== 22_050)) return;
    const bytes = Uint8Array.from(atob(encoded), (value) => value.charCodeAt(0));
    const samples = new Int16Array(bytes.buffer);
    if (!samples.length) return;
    const buffer = context.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(Float32Array.from(samples, (value) => value / 32768), 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.playback.add(source);
    source.onended = () => {
      source.disconnect();
      this.playback.delete(source);
    };
    const startAt = Math.max(this.nextPlaybackTime, context.currentTime + 0.035);
    source.start(startAt);
    this.nextPlaybackTime = startAt + buffer.duration;
  }

  /** Clears queued agent speech when the Driver interrupts or leaves the call. */
  private clearPlayback() {
    for (const source of this.playback) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.playback.clear();
    this.nextPlaybackTime = 0;
  }

  /** Sends a message while the provider connection is open. */
  private send(type: string, fields?: Record<string, unknown>) {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type, origin: "client", timestamp: Date.now() / 1000, ...fields }));
  }

  /** Records the outcome without holding up microphone and socket cleanup. */
  private saveResult() {
    if (!this.session) return;
    const result: BrowserVoiceResult = {
      callId: this.session.callId,
      interactionId: this.interactionId,
      durationS: this.startedAt ? Math.min(3600, Math.round((Date.now() - this.startedAt) / 1000)) : undefined,
    };
    this.session = undefined;
    void fetch(callEndpoint, {
      method: "PATCH", keepalive: true,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(result),
    }).then((response) => {
      if (response.ok) this.events.saved();
    }).catch(() => {});
  }
}
