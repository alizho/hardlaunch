import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { BalloonField } from "./BalloonField";
import { Clouds } from "./Clouds";

// The sky at the top of every page: the blue, the logo balloons, the cloud
// shader and the riso grain. It's rendered once (<Sky /> in App.tsx) and stays alive across page
// changes, so the clouds never restart or jump; each page only says where it
// goes, with a <SkySlot /> (the home page's hero, the blog and about headers).
// The slot and this layer are `display: contents`, so the layers stack inside
// the page's own section exactly as if they'd been written there: on the home
// page the balloons still float between the blue and the clouds.

const host = document.createElement("div");
host.className = "sky";

// The clouds cover this fraction of the scroll distance less than the content
// does, so the blue lingers while the content moves past it.
const BACKGROUND_LAG = 0.4;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

function applyParallax() {
  const layer = host.querySelector<HTMLElement>(":scope > .hero-white");
  // The section the slot sits in.
  const section = host.parentElement?.parentElement;
  if (!layer || !section) return;
  if (reduced.matches) {
    layer.style.transform = "";
    return;
  }
  // Stops drifting at the same depth on every page, the balloons' field (twice
  // the clouds' depth), so the clouds and balloons keep together everywhere.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const solid = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--clouds-solid")) || 58.9;
  const scrolled = Math.min(Math.max(window.scrollY, 0), solid * 2 * rem);
  layer.style.transform = `translate3d(0, ${(scrolled * BACKGROUND_LAG).toFixed(1)}px, 0)`;
}

// How high the clouds are lifted, in rem: 0 on the home page, --sky-lift on
// the blog and about pages. A change glides there on an ease-in-out curve,
// gently off and gently to rest, kept here rather than in CSS so that moving
// the layer into the new page partway through doesn't cut it short.
const LIFT_TIME = 1000;
const MAX_STEP = 1000 / 45;
let lift = 0;
let liftFrame = 0;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function drawLift() {
  const layer = host.querySelector<HTMLElement>(":scope > .hero-white");
  if (layer) layer.style.translate = lift ? `0 ${(-lift).toFixed(3)}rem` : "";
}

// Brings the clouds to the lift the page now asks for (--sky-lift, read from
// the page's CSS); with `animate`, as a glide from wherever they are.
export function syncSkyLift(animate: boolean) {
  const target = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sky-lift")) || 0;
  cancelAnimationFrame(liftFrame);
  liftFrame = 0;
  if (!animate || reduced.matches || Math.abs(target - lift) < 0.01) {
    lift = target;
    drawLift();
    return;
  }
  const from = lift;
  // Each frame moves it on by the time since the last, but no more than
  // MAX_STEP, so a slow frame (the new page mounting) slows it for a moment
  // instead of making it jump.
  let elapsed = 0;
  let last = 0;
  const step = (now: number) => {
    if (last) elapsed += Math.min(now - last, MAX_STEP);
    last = now;
    const t = Math.min(1, elapsed / LIFT_TIME);
    lift = from + (target - from) * easeInOut(t);
    drawLift();
    liftFrame = t < 1 ? requestAnimationFrame(step) : 0;
  };
  liftFrame = requestAnimationFrame(step);
}

export function Sky({ logoRef }: { logoRef: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    let frame = 0;
    const request = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        applyParallax();
        // Phones lift the clouds less; a resize across that line moves them
        // straight to the new height (unless a glide is under way).
        if (!liftFrame) syncSkyLift(false);
      });
    };
    applyParallax();
    // Straight away on scroll, not a frame later, so a page change's scripted
    // glide (lib/route.ts) moves the clouds in step with everything else.
    window.addEventListener("scroll", applyParallax, { passive: true });
    window.addEventListener("resize", request);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", applyParallax);
      window.removeEventListener("resize", request);
    };
  }, []);

  return createPortal(
    <>
      <div className="hero-bg" aria-hidden="true" />
      <BalloonField logoRef={logoRef} />
      <Clouds />
      <div className="riso-grain" aria-hidden="true" />
    </>,
    host,
  );
}

// Where the sky goes on this page. Moving the layer here (rather than
// rendering a new one) keeps the cloud canvas and its WebGL context alive.
export function SkySlot() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    slot.appendChild(host);
    applyParallax();
    drawLift();
    return () => {
      if (host.parentNode === slot) slot.removeChild(host);
    };
  }, []);
  return <div className="sky-slot" ref={ref} />;
}
