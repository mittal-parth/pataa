"use client";

/** An illustrated walkthrough of how Pataa guides a delivery driver. */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, AudioLines, Footprints, MapPin, Phone, Plus } from "lucide-react";
import { Brand } from "@/components/dashboard/navigation";
import { SampleCall } from "@/components/sample-call";
import { Button } from "@/components/ui/button";
import places from "@/docs/assets/places.jpg";
import route from "@/docs/assets/route-editor.jpg";
import "@/app/landing.css";

const steps = [
  {
    label: "Save your place",
    title: "Where should the driver meet you?",
    text: "Pin your home or office on the map. Add the details a pin can’t show, like “Use Gate 2 and meet me by the lift on the fourth floor.”",
    icon: MapPin,
  },
  {
    label: "Record the walk",
    title: "Show Pataa the way.",
    text: "Start at a landmark like the fruit shop. Point your phone’s camera ahead as you walk to your door and explain each turn out loud.",
    detail: "Pataa matches your words to photos and locations from the walk. Review the directions and mark the route ready.",
    icon: Footprints,
  },
  {
    label: "Guide a driver",
    title: "Let Pataa make the call.",
    text: "When your driver is nearby, choose a saved route, enter their phone number and tap Start call.",
    detail: "Pataa guides your driver one turn at a time. They can interrupt, ask questions or switch languages. Pataa speaks 11 Indian languages and English.",
    icon: Phone,
  },
];

const questions = [
  ["Does my driver need the app?", "No. Pataa calls the phone number you enter. Your driver just picks up and describes what they see."],
  ["What if we speak different languages?", "You can record your directions in Hindi and your driver can ask for them in Kannada. Pataa speaks Assamese, Bengali, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and English."],
  ["What if my driver misses a turn?", "Your driver can interrupt and say where they are. Pataa asks about a nearby sign, shop or gate to find their spot on your route. If traffic noise drowns out a direction, they can ask Pataa to repeat it."],
  ["Can I record both the front and back gates?", "Yes. Record a walk from each gate and choose the right one when you start a call. You can save several routes for each place, including your home and office."],
  ["Can I reuse my directions?", "Yes. Record each route once and reuse it for future deliveries. If a landmark changes, you can edit your directions."],
  ["Can I try it before I record a walk?", "Yes. Sign in, open the sample place and choose Guide a driver. Start a browser call and play the driver yourself."],
];

/** Follows the chapter in the middle of the space available for reading. */
function WalkTour() {
  const [step, setStep] = useState(0);
  const chapters = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = chapters.current;
    if (!list?.firstElementChild) return;
    const first = list.firstElementChild;
    let observer: IntersectionObserver;

    /** On phones the sticky preview covers the top part of the viewport. */
    const observeChapters = () => {
      observer?.disconnect();
      const inset = parseFloat(getComputedStyle(first).scrollMarginTop);
      const middle = Math.floor((window.innerHeight + inset) / 2);
      const bottom = window.innerHeight - middle - 1;
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setStep(Number(entry.target.getAttribute("data-step")));
        }
      }, { rootMargin: `-${middle}px 0px -${bottom}px` });
      for (const chapter of list.children) observer.observe(chapter);
    };
    observeChapters();
    window.addEventListener("resize", observeChapters);
    return () => {
      window.removeEventListener("resize", observeChapters);
      observer.disconnect();
    };
  }, []);

  return <section id="how" aria-label="How it works">
    <div className="tour">
      <div className="tour-stage" data-step={step}>
        <div aria-hidden="true" className="tour-backdrop" />
        <figure className="tour-screen" id="walk-example" aria-label={steps[step].label}>
          <img hidden={step !== 0} src={places.src} width={places.width} height={places.height}
            alt="Pataa’s Places screen with a saved place and its map pin" loading="lazy" />
          <div hidden={step !== 1} className="record-scene">
            <img src="/place-covers/shop.webp" alt="The fruit shop at the start of the walk" loading="lazy" />
            <div className="walk-camera-top"><span className="walk-camera-status"><i />Recording</span><span className="walk-time">0:12</span></div>
            <span className="record-caption"><AudioLines />“Turn left at the fruit shop.”</span>
          </div>
          <img hidden={step !== 2} src={route.src} width={route.width} height={route.height}
            alt="A ready route with a map and directions from the crossing to the lift" loading="lazy" />
        </figure>
        <div className="step-controls" role="group" aria-label="Walk preview">
          {steps.map(({ label, icon: Icon }, index) =>
            <button key={label} type="button" aria-label={label} aria-pressed={index === step}
              aria-controls="walk-example" onClick={() => chapters.current?.children[index].scrollIntoView({ block: "center" })}>
              <Icon size={20} />
            </button>)}
        </div>
      </div>
      <ol ref={chapters} className="tour-chapters">
        {steps.map(({ title, text, detail, label }, index) =>
          <li key={label} data-step={index}>
            <div>
              <span className="tour-label"><b>{index + 1}</b>{label}</span>
              <h2>{title}</h2>
              <p>{text}</p>
              {detail && <p>{detail}</p>}
              {index === steps.length - 1 && <a className="tour-link" href="#sample-call">See how the call works <ArrowRight /></a>}
            </div>
          </li>)}
      </ol>
    </div>
  </section>;
}

/** A curved edge joins adjacent illustrations without interrupting the walk. */
function StreetEdge() {
  return <svg className="street-edge" aria-hidden="true" viewBox="0 0 1440 100" preserveAspectRatio="none">
    <path fill="currentColor" d="M0 55Q170 -16 348 37T744 44T1133 40T1440 24V100H0Z" />
  </svg>;
}

/** Introduces Pataa without accessing any private Places or placing a live call. */
export function LandingPage() {
  const sample = useRef<{ play: () => void }>(null);
  const [ride, setRide] = useState(0);
  const [cat, setCat] = useState(0);

  return <div className="landing" id="top">
    <a className="sr-only focus:not-sr-only" href="#intro">Skip to content</a>
    <header className="street-brand">
      <a href="#top" aria-label="Pataa home"><Brand /></a>
    </header>

    <main id="intro">
      <section className="delivery-hero">
        <picture>
          <source media="(max-aspect-ratio: 2/3)" srcSet="/landing/rain-tree-mobile.webp" />
          <source media="(max-aspect-ratio: 5/4)" srcSet="/landing/rain-tree-tablet.webp" />
          <img className="delivery-scene" src="/landing/rain-tree.webp" fetchPriority="high" alt="" />
        </picture>
        <div className="hero-copy">
          <h1>Stop explaining<br />your <span>address.
            <svg aria-hidden="true" viewBox="0 0 300 30" preserveAspectRatio="none">
              <path d="M3 21C45 1 192 -7 294 14Q300 16 292 22C175 13 89 14 8 29Z" />
            </svg>
          </span></h1>
          <p>Pataa’s AI voice assistant gives your delivery driver <span className="whitespace-nowrap">context-aware</span> directions over the phone, so you don’t have to.</p>
          <div className="hero-actions">
            <Button asChild size="lg"><Link href="/sign-in">Get started <ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="outline">
              <a href="#sample-call" onClick={() => sample.current?.play()}><AudioLines />Hear a call</a>
            </Button>
          </div>
        </div>
        <button className="scooter" type="button" aria-label="Give the scooter a nudge" onClick={() => setRide(ride + 1)}>
          <img src="/landing/scooter.webp" width={520} height={520} alt="" key={ride} />
          {ride > 0 && <span className="surprise" key={-ride}>{ride % 3 === 0 ? "Special delivery!" : "Beep beep!"}</span>}
        </button>
      </section>

      <section id="why">
        <h2>“I’m outside.<br />Which gate?”</h2>
        <p>Google Maps can get a driver to your street. Finding your house in a narrow lane or the right gate in an apartment complex can still take a few calls.</p>
        <p>Record the walk to your door once. Pataa’s AI voice assistant uses the landmarks in your video and your spoken directions to guide each driver in their own language.</p>
      </section>

      <div className="tour-scene"><StreetEdge /><WalkTour /></div>
      <div className="call-scene"><StreetEdge /><SampleCall ref={sample} /></div>

      <section id="faq">
        <StreetEdge />
        <div className="faq-inner">
          <div>
            <h2>Common<br />questions</h2>
            <button type="button" className="neighbor cat" aria-label="Pet the delivery cat" onClick={() => setCat(cat + 1)}>
              {cat > 0 && <span key={cat} className="surprise">{["Purr…", "Five more minutes.", "Signed for by Meow."][(cat - 1) % 3]}</span>}
            </button>
          </div>
          <div>
            {questions.map(([question, answer]) => <details key={question}>
              <summary>{question}<Plus size={24} /></summary>
              <p>{answer}</p>
            </details>)}
          </div>
        </div>
      </section>
    </main>

    <footer className="street-footer">
      <StreetEdge />
      <div>
        <h2>Save your first walk.</h2>
        <Button asChild size="lg"><Link href="/sign-in">Sign in to Pataa <ArrowRight /></Link></Button>
      </div>
      <div className="neighbor house" aria-hidden="true" />
      <div className="landing-end">
        <Brand />
        <Button asChild variant="outline">
          <a href="https://github.com/mittal-parth/pataa" target="_blank" rel="noopener noreferrer">GitHub <ArrowUpRight /></a>
        </Button>
        <a href="#top" aria-label="Back to top"><span>Back to top</span><ArrowUp size={18} /></a>
      </div>
    </footer>
  </div>;
}
