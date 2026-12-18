import { useSyncExternalStore } from "react";
import { shineLogo } from "./shine";

// The page-load intro. Every beat is in ms from the moment the logo and balloons
// have loaded, so the whole sequence can be retimed from this table.
export const INTRO = {
  // 1. Center
  logoPop: 0,
  logoCenterScale: 1.5, // how large the logo is at center, shrinking to 1 on the way up
  phoneLogoCenterScale: 1.3,
  // Where the balloons start: "ring" spaces them evenly around the logo,
  // "scattered" drops them at random near the logo without touching it.
  balloonStart: "scattered" as "ring" | "scattered",
  balloonPop: 200,
  balloonStagger: 55,
  // 2. The logo settles above the tagline while the balloons fly up off the screen.
  lift: 1250,
  liftDuration: 1600,
  // The white gradient rises from below, a little ahead of the logo.
  white: 1600,
  whiteDuration: 1500,
  // 3. Tagline. Starts just before the logo lands so the page never waits on it.
  tagline: 2450,
  socials: 2300, // just under the logo, so they come in before the tagline
  socialsStagger: 70,
  socialsDuration: 760,
  socialsBounceSwings: 2, // fewer, slower swings than the other pops
  // 4. Light crosses the logo as it lands.
  shine: 2650,
  // 5. Thumbnails and menu, just after the tagline, running down the page together.
  content: 2550,
  contentStagger: 110,

  // The bounce on every intro pop.
  bounceSwings: 3.2, // frequency: half-swings per pop. Lower is fewer, slower swings.
  bounceDecay: 0.9, // how fast swings shrink: 0.3 rings on a long time, 1 dies out quickly
  bounceOvershoot: 0.3, // size of the first swing past full size (0.2 = 20%). Must be above 0.
};

// Sampled into a CSS linear() curve, since a spring can't be written as a bezier.
function buildBounceEasing(bounceSwings: number = INTRO.bounceSwings) {
  if (!CSS.supports("transition-timing-function", "linear(0, 1)")) return "cubic-bezier(0.51, 0.01, 0.17, 0.94)";
  const { bounceDecay, bounceOvershoot } = INTRO;
  const SAMPLES = 60;
  const frequency = bounceSwings * Math.PI;
  const falloff = Math.log(1 / bounceOvershoot) / (Math.PI / frequency) ** bounceDecay;
  // (1 - t^8) lands the last swing exactly on 1.
  const swings = (t: number) =>
    1 - Math.exp(-falloff * t ** bounceDecay) * Math.cos(frequency * t) * (1 - t ** 8);
  // The opening is a cubic ease-out, slowing to a stop at the top of the first swing.
  const firstPeakAt = 1 / bounceSwings;
  const firstPeak = swings(firstPeakAt);
  const at = (t: number) => (t < firstPeakAt ? firstPeak * (1 - (1 - t / firstPeakAt) ** 3) : swings(t));
  const stops = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    return `${at(t).toFixed(3)} ${(t * 100).toFixed(1)}%`;
  });
  return `linear(${stops.join(", ")})`;
}

const BOUNCE_EASING = buildBounceEasing();
const SOCIALS_EASING = buildBounceEasing(INTRO.socialsBounceSwings);
// The logo's lift to its place. Exported so the lead balloons (BalloonField.tsx)
// can rise on the same curve.
export const LIFT_CURVE: [number, number, number, number] = [0.45, 0, 0.2, 1];
const LIFT_EASING = `cubic-bezier(${LIFT_CURVE.join(", ")})`;
// Out-circ: quick off the mark, then a long, soft settle.
const WHITE_EASING = "cubic-bezier(0, 0.55, 0.45, 1)";
const ASSET_TIMEOUT = 1500;
// How blurred things start before they fade in and sharpen.
const FADE_BLUR = "0.8rem";
const SCROLL_LOCK = "intro-lock";
// When the logo and the white have both come to rest.
const SETTLED = Math.max(INTRO.lift + INTRO.liftDuration, INTRO.white + INTRO.whiteDuration);

const root = document.documentElement;

// Runs before the first render so nothing can paint ahead of the intro.
// Reduced-motion visitors get the finished page straight away.
export function prepareIntro() {
  // A reload always starts at the top, where the intro plays, rather than
  // wherever the page was scrolled to before.
  history.scrollRestoration = "manual";
  window.scrollTo(0, 0);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.dataset.intro = "pending";
  // The page can't scroll until the intro has settled (see styles.css), so
  // nothing below the hero shows while things are still moving into place.
  root.classList.add(SCROLL_LOCK);
  window.addEventListener("scroll", holdAtTop);
}

// The lock stops wheel, touch, and key scrolling. This catches what it can't,
// such as tabbing to a link further down the page.
const holdAtTop = () => window.scrollTo(0, 0);

function unlockScroll() {
  root.classList.remove(SCROLL_LOCK);
  window.removeEventListener("scroll", holdAtTop);
}

export const isIntroPending = () => root.dataset.intro === "pending";

// Whether the intro has reached the point where the page comes alive (the
// thumbnails start cycling). Kept here rather than in React state at the top of
// the app, so the reveal only re-renders what reads it: re-rendering the whole
// page at that moment dropped frames while the balloons were rising.
// It has, once data-intro is gone (or was never set, for reduced motion).
const revealListeners = new Set<() => void>();
const isRevealed = () => root.dataset.intro === undefined;
const reveal = () => revealListeners.forEach((listener) => listener());

export function useIntroRevealed() {
  return useSyncExternalStore(
    (listener) => {
      revealListeners.add(listener);
      return () => revealListeners.delete(listener);
    },
    isRevealed,
  );
}

let assets: Promise<unknown> | undefined;

export function introAssetsReady() {
  assets ??= Promise.race([
    Promise.all(
      // The thumbnails too: they first paint mid-intro, and decoding them then
      // stalls the frame the balloons are rising in.
      [...document.querySelectorAll<HTMLImageElement>(".site-logo img, .balloon img, .hero-grid img")].map((img) =>
        img.decode().catch(() => {}),
      ),
    ),
    new Promise((resolve) => setTimeout(resolve, ASSET_TIMEOUT)),
  ]);
  return assets;
}

// Uses the individual `scale` property so it never fights a `transform` that
// layout, scroll, or physics already owns on the same element. Opacity finishes
// halfway along the curve so the bounce's dips below 1 never make it flicker.
// It also starts blurred and sharpens as it fades in. Pass `blur: false` for an
// element that has a CSS filter of its own, which the blur would replace.
//
// Each element gets a layer of its own for as long as it pops (from the start of
// its delay). Without one, the blur on a large element such as the main
// thumbnail is repainted every frame, which halved the frame rate while the
// balloons were rising.
export function pop(el: Element, delay: number, from: number, duration = 640, easing = BOUNCE_EASING, blur = true) {
  const filter = (amount: string) => (blur ? { filter: `blur(${amount})` } : {});
  const animation = el.animate(
    [
      { opacity: 0, scale: from, ...filter(FADE_BLUR) },
      { opacity: 1, scale: (from + 1) / 2, offset: 0.5, ...filter("0") },
      { opacity: 1, scale: 1, ...filter("0") },
    ],
    { delay, duration, easing, fill: "backwards" },
  );
  if (el instanceof HTMLElement) {
    el.style.willChange = blur ? "opacity, scale, filter" : "opacity, scale";
    const release = () => el.style.removeProperty("will-change");
    animation.finished.then(release, release);
  }
  return animation;
}

// The pop the hero's social buttons come in with, for anything else that
// should match them (the directory's header pills).
export const popButton = (el: Element, delay: number) =>
  pop(el, delay, 0.6, INTRO.socialsDuration, SOCIALS_EASING);

// Plays everything except the balloons, which BalloonField drives because their
// positions belong to the physics world. Returns a cleanup function.
export function playIntro() {
  let cancelled = false;
  let revealTimer = 0;
  let unlockTimer = 0;
  const running: Animation[] = [];

  introAssetsReady().then(() => {
    if (cancelled) return;
    const find = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)];

    const [frame] = find<HTMLElement>(".site-logo");
    const [logo] = find<HTMLElement>(".site-logo a");
    const [logoImage] = find<HTMLElement>(".site-logo img");
    const { top, height } = frame.getBoundingClientRect();
    const toCenter = window.innerHeight / 2 - (top + height / 2);
    const centerScale = matchMedia("(max-width: 899px)").matches
      ? INTRO.phoneLogoCenterScale
      : INTRO.logoCenterScale;
    const contentAt = (step: number) => INTRO.content + step * INTRO.contentStagger;
    running.push(
      // The pop is on the image so its scale multiplies with the link's center scale.
      pop(logoImage, INTRO.logoPop, 0.72, 860),
      logo.animate(
        { translate: [`0 ${toCenter}px`, "0 0"], scale: [centerScale, 1] },
        { delay: INTRO.lift, duration: INTRO.liftDuration, easing: LIFT_EASING, fill: "backwards" },
      ),
    );

    // The white rises from below the fold over the blue. The cloud bank along
    // the hero's bottom (.front-clouds) comes with it: on a short hero it would
    // otherwise sit in the opening blue.
    for (const white of find(".hero-white, .front-clouds")) {
      running.push(
        white.animate(
          { translate: [`0 ${window.innerHeight}px`, "0 0"] },
          { delay: INTRO.white, duration: INTRO.whiteDuration, easing: WHITE_EASING, fill: "backwards" },
        ),
      );
    }

    // The tagline under the cards (.tagline-below) has its own reveal on scroll.
    for (const tagline of find(".tagline:not(.tagline-below)")) {
      running.push(
        tagline.animate(
          { opacity: [0, 1], filter: [`blur(${FADE_BLUR})`, "blur(0)"] },
          { delay: INTRO.tagline, duration: 500, easing: "ease-out", fill: "backwards" },
        ),
      );
    }

    // The social buttons pop in under the logo, ahead of the tagline.
    // The scroll arrow pops in the same way, once the page can scroll.
    for (const arrow of find(".scroll-arrow")) running.push(popButton(arrow, SETTLED));

    find(".social").forEach((button, i) => {
      running.push(popButton(button, INTRO.socials + i * INTRO.socialsStagger));
    });

    running.push(...shineLogo(INTRO.shine));

    // Thumbnails and menu share the same steps, so they run down the page together.
    find(".main-thumb, .side-thumb, .media-card").forEach((el, step) =>
      running.push(pop(el, contentAt(step), step === 0 ? 0.94 : 0.88)),
    );
    find(".nav-icons").forEach((el, step) => running.push(pop(el, contentAt(step), 0.6, 580)));
    for (const sidebar of find(".sidebar")) {
      running.push(
        sidebar.animate(
          { opacity: [0, 1] },
          { delay: contentAt(0), duration: 200, easing: "ease-out", fill: "backwards" },
        ),
      );
    }

    root.dataset.intro = "playing";
    revealTimer = window.setTimeout(() => {
      delete root.dataset.intro;
      reveal();
    }, INTRO.tagline);
    unlockTimer = window.setTimeout(unlockScroll, SETTLED);
  });

  return () => {
    cancelled = true;
    clearTimeout(revealTimer);
    clearTimeout(unlockTimer);
    // If it was cut short after starting, it won't run again to unlock the page.
    if (!isIntroPending()) unlockScroll();
    running.forEach((animation) => animation.cancel());
  };
}
