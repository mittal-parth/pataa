"use client";

/** A scripted Hinglish call through Diamond District, voiced by Sarvam. */
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { Captions, ChevronDown, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

const transcript = [
  { start: 0, speaker: "Driver", hi: "हेलो मैडम, डायमंड डिस्ट्रिक्ट की डिलीवरी है। ये बंद दुकानों के पास से राइट ले लूँ?",
    en: "Hi, I’ve got a delivery for Diamond District. Should I turn right at the closed shops?" },
  { start: 4, speaker: "Pataa", hi: "नहीं भैया, थोड़ा और सीधा जाइए। आगे दाईं तरफ़ गेट नंबर दो दिखेगा।",
    en: "Not yet. Keep going straight a little further. You’ll see Gate 2 on your right." },
  { start: 9.4, speaker: "Driver", hi: "अच्छा, वो काला गेट? हाँ, दो लिखा है।",
    en: "Oh, that black gate? Yes, it says 2." },
  { start: 12.22, speaker: "Pataa", hi: "हाँ, वही। पहले सिक्योरिटी से एंट्री करवा लीजिए।",
    en: "That’s the one. Please check in with security first." },
  { start: 16.5, speaker: "Driver", hi: "हाँ जी, एंट्री हो गई। अंदर आ गया हूँ।",
    en: "All checked in. I’m inside now." },
  { start: 18.78, speaker: "Pataa", hi: "अब सामने रिसेप्शन पे बता दीजिए कि डिलीवरी है।",
    en: "Let the reception desk straight ahead know you’re here for a delivery." },
  { start: 22.63, speaker: "Driver", hi: "बता दिया। लिफ्ट से थर्ड फ्लोर पे जाना है ना?",
    en: "Done. I take the lift to the third floor, right?" },
  { start: 25.13, speaker: "Pataa", hi: "थर्ड नहीं, फोर्थ फ्लोर। लिफ्ट में चार दबाइए।",
    en: "It’s the fourth floor, not the third. Press 4 in the lift." },
  { start: 29.98, speaker: "Driver", hi: "हाँ जी, चौथी मंज़िल पे पहुँच गया। अब किधर?",
    en: "I’m on the fourth floor. Which way now?" },
  { start: 33.08, speaker: "Pataa", hi: "जी, आप लिफ्ट के पास ही रुकिए। वो आपसे वहीं मिलेंगे।",
    en: "Just wait by the lift. They’ll meet you right there." },
];
const duration = 37.5;
const stops = [
  { label: "Shops", line: 0, view: "Closed shops beside a tree-lined pavement on Airport Road" },
  { label: "Gate 2", line: 2, view: "The open black gate marked Gate 2, with a security guard on the right" },
  { label: "Lobby", line: 4, view: "A reception desk straight ahead and the lift to the right" },
  { label: "Floor 4", line: 8, view: "The lift landing with a large 4 on the wall" },
];

/** Keeps the street view, captions and route controls in sync with the audio. */
export function SampleCall({ ref }: { ref: Ref<{ play: () => void }> }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hindi, setHindi] = useState(false);
  const finished = time >= duration;
  const current = transcript.findLastIndex((line) => line.start <= time);
  const line = transcript[current];
  const stop = stops.findLastIndex((place) => place.line <= current);
  // Travel during the last part of the instruction, arriving as the driver answers.
  const arrival = stop < stops.length - 1 ? transcript[stops[stop + 1].line].start : undefined;
  const progress = arrival ? Math.max(0, 1 - (arrival - time) / 1.8) : 0;
  const seconds = finished ? Math.round(duration) : Math.floor(time);
  const language = hindi ? "hi" : "en";

  /** Starts or resumes only after the visitor requests the example. */
  function play() {
    setFailed(false);
    if (audio.current?.error) audio.current.load();
    audio.current?.play().catch((error) => {
      if (error.name !== "AbortError") setFailed(true);
    });
  }
  useImperativeHandle(ref, () => ({ play }), []);

  /** Lets listeners explore the route even with playback paused. */
  function seek(seconds: number) {
    if (audio.current) audio.current.currentTime = seconds;
    setTime(seconds);
  }

  return <section id="sample-call" aria-labelledby="call-title">
    <div className="call-story">
      <header>
        <h2 id="call-title">Hear a call in Hinglish.</h2>
        <p>The driver describes what they see. Pataa finds that spot on your recorded walk and tells them where to go next.</p>
      </header>
      <figure className="driver-view">
        <div className="street-frames" role="img" aria-label={stops[stop].view}>
          {stops.map(({ label }, index) =>
            <div key={label} data-current={index === stop} />)}
        </div>
        <figcaption aria-label="Jump to a stop">
          {stops.map(({ label, line }, index) =>
            <button key={label} type="button" aria-current={index === stop ? "step" : undefined}
              onClick={() => seek(transcript[line].start)}>{label}</button>)}
          <span aria-hidden="true" style={{ left: (stop + progress + .5) * 100 / stops.length + "%" }} />
        </figcaption>
      </figure>
      <div className="call-controls">
        <div className="call-speaker">
          <span aria-hidden="true" className="neighbor" data-speaker={line.speaker} />
          <strong>{line.speaker}</strong>
          {playing && <span aria-hidden="true" className="speaking"><i /><i /><i /><i /><i /></span>}
          <label>
            <Captions size={17} />
            <select aria-label="Caption language" value={language} onChange={(event) => setHindi(event.target.value === "hi")}>
              <option value="en">English</option>
              <option value="hi" lang="hi">हिन्दी</option>
            </select>
            <ChevronDown size={15} />
          </label>
        </div>
        <p className="call-caption" lang={language}>{line[language]}</p>
        <audio ref={audio} src="/sample-call.mp3" preload="none"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onEnded={() => setTime(duration)} onError={() => { setFailed(true); setPlaying(false); }} />
        <div className="sample-player">
          <Button size="icon" aria-label={playing ? "Pause sample call" : finished ? "Replay sample call" : "Play sample call"}
            onClick={() => playing ? audio.current?.pause() : play()}>
            {playing ? <Pause /> : finished ? <RotateCcw /> : <Play fill="currentColor" />}
          </Button>
          <input type="range" min="0" max={duration} step=".1" value={time} aria-label="Call position"
            style={{ backgroundSize: time / duration * 100 + "% 4px, 100% 4px" }}
            aria-valuetext={seconds + " seconds of " + Math.round(duration)} onChange={(event) => seek(event.target.valueAsNumber)} />
          <span>0:{String(seconds).padStart(2, "0")} / 0:{Math.round(duration)}</span>
        </div>
        <div className="call-credit">
          <small role="status">{failed ? "Audio unavailable. Try the transcript." : "Sample call · Sarvam voices"}</small>
          <details>
            <summary>Transcript <ChevronDown size={14} /></summary>
            <ol aria-label="Sample call transcript">
              {transcript.map(({ speaker, start, ...captions }, index) =>
                <li key={start} aria-current={index === current ? "true" : undefined}>
                  <button onClick={() => seek(start)}><strong>{speaker}</strong><span lang={language}>{captions[language]}</span></button>
                </li>)}
            </ol>
          </details>
        </div>
      </div>
    </div>
  </section>;
}
