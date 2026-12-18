import { useEffect, useRef, useState, type RefObject } from "react";
import { useDialKit } from "../lib/dials";
import { BalloonWorld, type Body } from "../lib/balloons";
import { balloons } from "../lib/companies";
import { INTRO, LIFT_CURVE, introAssetsReady, isIntroPending, pop } from "../lib/intro";
import type { Point } from "../data/content";
import { BALLOON_DEFAULT } from "./Logo";
import { onHoverOffSfx, onHoverSfx } from "../lib/sfx";

// What the balloons do once the intro lets go of them. Switch here:
//   "background": every logo floats slowly up behind the page, off the top, and
//                 comes back up from under the clouds, over and over.
//   "top":        a selection of logos (at most TOP_LIMIT) floats straight up
//                 from where it started round the logo and settles in loose
//                 clumps along the top of the hero, where they can be dragged about.
export const BALLOON_MODE = "background" as "background" | "top";
const TOP_LIMIT = 15;
const TOP_FLOAT = 3.2; // seconds for the balloons to float up and settle
// "background": every balloon round the logo at the start rises with the logo
// (its speed and speed-up), then coasts down to the cruise. The ones that come
// back up from under the clouds after that rise at the cruise. Tuned in the
// "Balloons" DialKit panel (see `useDialKit` below): lift.release, lift.settle.
//
// "background": this many more balloons wait in the clouds from the start and
// come up one after another at the cruise, so the sky doesn't empty between
// the first balloons leaving and the rest coming back. The clouds fade in over
// a long way, and at the cruise a balloon takes a while to show through, so
// they're already rising through it, spaced out down through the fade and
// under the solid white. They fade in as the clouds settle over them. Tuned in
// the panel's "waiting" folder.
const WAITING_BALLOONS = 12;
const WAITING_FADE = 1200; // ms

const FIGMA_WIDTH = 1728;
// The intro ring around the logo, as half-width and half-height in design px.
const RING: Point = [420, 250];
const PHONE_RING: Point = [185, 265];
// Space between the content and the oval the balloons circle on, each side, in design px.
const ORBIT_PADDING = { x: 220, y: 150 };
const PHONE_ORBIT_PADDING = { x: 60, y: 130 };
const RING_EDGE = 70; // space the ring keeps from the edges of the screen
const RING_STAGGER = 0.88; // every other balloon sits this much closer to the logo
const RING_LOGO_GAP = 6; // space a balloon keeps from the logo at the start
// How far scattered balloons can start from the logo's center, as the half-width
// and half-height of an oval in design px. Smaller keeps them closer in.
const SCATTER_REACH: Point = [640, 390];
const PHONE_SCATTER_REACH: Point = [200, 330];
const SCATTER_EDGE = 16; // space scattered balloons keep from the edges of the screen
const SCATTER_LOGO_GAP = 110; // space scattered balloons keep from the logo
// Phones: the logo nearly spans the screen, so the desktop gap would leave room
// only above and below it. A smaller gap, and less space kept from the screen
// edges, lets balloons sit beside it too.
const PHONE_SCATTER_LOGO_GAP = 22;
const PHONE_SCATTER_EDGE = 6;
// Phones show at most this many logos, picked evenly from the list.
const PHONE_LIMIT = 12;
const isPhone = () => matchMedia("(max-width: 899px)").matches;
const SCATTER_TRIES = 120;
// Scrolling this far down, as a share of the screen's height, lets the balloons
// go to float up. Scrolling back above it sets them circling again.
const FLOAT_AFTER = 0.04;
// Scroll parallax: the balloons cover this share of the scroll distance less
// than the page does, so they hang back behind the content.
const SCROLL_LAG = 0.3;
// Phones fly the balloons slower still: this share of the desktop speeds.
const PHONE_PACE = 0.6;
const EXIT_MARGIN = 80; // design px past the top edge, so shadows and tilt clear it too
// How far under the solid white of the clouds a balloon goes back to before it
// rises again, in design px. Enough that the clouds' scroll parallax, which
// moves them further than the balloons, never uncovers it.
const RESPAWN_DEPTH = 150;

// Up to `limit` of the logos, picked evenly across the page (the list runs left
// to right), so a short selection still spreads along the whole top.
function pickEvenly<T>(list: T[], limit: number): T[] {
  if (list.length <= limit) return list;
  return Array.from({ length: limit }, (_, i) => list[Math.round((i * (list.length - 1)) / (limit - 1))]);
}

const allShown = BALLOON_MODE === "top" ? pickEvenly(balloons, TOP_LIMIT) : balloons;

// Points spaced evenly by distance around an ellipse, starting half a step past
// its right edge so the top and bottom halves get the same number.
function ringSpots(count: number, rx: number, ry: number): Point[] {
  const SAMPLES = 720;
  const at = (i: number): Point => {
    const angle = (i / SAMPLES) * 2 * Math.PI;
    return [Math.cos(angle) * rx, Math.sin(angle) * ry];
  };
  const lengths = [0];
  for (let i = 1; i <= SAMPLES; i++) {
    const [ax, ay] = at(i - 1);
    const [bx, by] = at(i);
    lengths[i] = lengths[i - 1] + Math.hypot(bx - ax, by - ay);
  }
  return Array.from({ length: count }, (_, k) => {
    const distance = ((k + 0.5) / count) * lengths[SAMPLES];
    const [x, y] = at(lengths.findIndex((length) => length >= distance));
    const depth = k % 2 ? RING_STAGGER : 1;
    return [x * depth, y * depth];
  });
}

// Random spots in an oval around the logo. Each balloon tries several and keeps
// the one farthest from the balloons already placed, so they don't clump.
function scatterAroundLogo(
  bodies: Body[],
  width: number,
  height: number,
  logo: Point,
  logoSize: Point,
  [reachX, reachY]: Point,
  logoGap: number,
  edge: number,
) {
  const placed: Body[] = [];
  for (const b of bodies) {
    // The balloon's whole box (a little more, for its tilt) stays `logoGap`
    // clear of the logo's box, so none touch it.
    const clearX = logoSize[0] / 2 + Math.max(b.r, b.w * 0.55) + logoGap;
    const clearY = logoSize[1] / 2 + Math.max(b.r, b.h * 0.55) + logoGap;
    const inset = b.r + edge;
    let bestGap = -Infinity;
    let found = 0;
    for (let attempt = 0; found < SCATTER_TRIES && attempt < SCATTER_TRIES * 50; attempt++) {
      const dx = (Math.random() * 2 - 1) * reachX;
      const dy = (Math.random() * 2 - 1) * reachY;
      const x = logo[0] + dx;
      const y = logo[1] + dy;
      if ((dx / reachX) ** 2 + (dy / reachY) ** 2 > 1) continue;
      if (x < inset || x > width - inset || y < inset || y > height - inset) continue;
      if (Math.abs(dx) < clearX && Math.abs(dy) < clearY) continue;
      found++;
      const gap = Math.min(Infinity, ...placed.map((p) => Math.hypot(x - p.x, y - p.y) - p.r - b.r));
      if (gap > bestGap) {
        bestGap = gap;
        b.x = x;
        b.y = y;
      }
    }
    placed.push(b);
  }
}

type Props = {
  logoRef: RefObject<HTMLElement | null>;
};

// Lives in the shared sky (Sky.tsx), so the same balloons carry on across page
// changes. They're laid out on their own field (.balloons): the top of the
// page, the full width, and the same height on every page.
export function BalloonField({ logoRef }: Props) {
  const elements = useRef<(HTMLDivElement | null)[]>([]);
  const fieldRef = useRef<HTMLDivElement>(null);
  // Live controls (DialKit; the editor only shows in development). These
  // defaults are the values the page uses. They're read when the intro plays,
  // so "Replay intro" reloads the page to see a change; edits are kept in the
  // browser meanwhile, and the panel's Save writes them back here.
  const dial = useDialKit(
    "Balloons",
    {
      lift: {
        // How far through the logo's speed-up the intro balloons keep with it
        // before they start slowing: 1 is its top speed, lower lets go sooner
        // (and slower).
        release: [0.4, 0.1, 1, 0.05],
        // Seconds to lose half their speed over the cruise. Higher is a
        // longer, softer coast.
        settle: [2.4, 0.5, 6, 0.1],
      },
      waiting: {
        // The highest waiting balloon starts this far down through the clouds'
        // fade (0 its clear top, 1 solid white).
        top: [0.65, 0, 1, 0.05],
        // Each next one this many design px deeper,
        step: [75, 20, 120, 5],
        // give or take this share of a step.
        jitter: [0.35, 0, 1, 0.05],
        // They show from this far through the clouds' rise in the intro.
        show: [0.85, 0, 1, 0.05],
      },
      sky: {
        // How many balloons keep coming back round after the intro; the rest
        // leave for good as they float off the top. Live.
        count: [10, 4, 29, 1],
        // How far they swing side to side as they rise, relative to their
        // size. Live.
        sway: [0.12, 0, 0.4, 0.01],
      },
      replay: { type: "action", label: "Replay intro" },
    },
    {
      id: "balloons",
      // Keeps edits across "Replay intro" while tuning; never in production.
      persist: import.meta.env.DEV,
      onAction: (action) => {
        if (action === "replay") location.reload();
      },
    },
  );
  // Read by the intro when it runs, which is outside React's render.
  const tuning = useRef(dial);
  tuning.current = dial;
  // The balloons come with the intro: they let go of the logo, float up off the
  // screen, and keep coming back up from under the clouds after it. Arriving
  // from another page (no intro), they're already partway through that. With
  // reduced motion there are none, and phones keep none once the intro is over.
  const [gone] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches || (!isIntroPending() && isPhone()),
  );
  // Fewer logos on phones, so the small screen isn't crowded.
  const [shown] = useState(() => (isPhone() ? pickEvenly(allShown, PHONE_LIMIT) : allShown));
  // The ones waiting under the clouds: more of the same logos, spread through
  // the list so neighbours differ.
  // Phones keep only the intro's balloons: none wait, and none come back round
  // after they've floated off (see `afloat` below).
  const [waiting] = useState(() =>
    BALLOON_MODE === "background" && !isPhone()
      ? Array.from({ length: WAITING_BALLOONS }, (_, i) => shown[(i * 5 + 2) % shown.length])
      : [],
  );
  const all = [...shown, ...waiting];

  useEffect(() => {
    if (gone) return;
    const hero = fieldRef.current;
    const logo = logoRef.current;
    if (!hero || !logo) return;

    const world = new BalloonWorld();
    const root = document.documentElement;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const unitSize = () => parseFloat(getComputedStyle(root).fontSize) / 10;
    const balloonScale = () =>
      parseFloat(getComputedStyle(hero).getPropertyValue("--balloon-scale")) || 1;

    // The logo is fixed and shrinks on scroll, so the collider has to follow it.
    const syncLogo = () => {
      const unit = world.unit;
      const heroRect = hero.getBoundingClientRect();
      const logoRect = logo.getBoundingClientRect();
      const h = logoRect.height / unit;
      world.logo = {
        x: (logoRect.left - heroRect.left) / unit,
        y: (logoRect.top - heroRect.top - world.shiftY) / unit,
        w: logoRect.width / unit,
        h,
        r: h * 0.3,
      };
      // The orbit circles the logo, buttons, and tagline as one block (only on
      // the home page; elsewhere, just the logo).
      const content = document.querySelector<HTMLElement>(".hero-content");
      const contentRect = content?.getBoundingClientRect();
      const top = logoRect.top;
      const bottom = Math.max(logoRect.bottom, contentRect?.bottom ?? 0);
      const left = Math.min(logoRect.left, contentRect?.left ?? Infinity);
      const right = Math.max(logoRect.right, contentRect?.right ?? -Infinity);
      world.content = {
        x: (left - heroRect.left) / unit,
        y: (top - heroRect.top - world.shiftY) / unit,
        w: (right - left) / unit,
        h: (bottom - top) / unit,
      };
    };

    const measure = () => {
      const unit = unitSize();
      const heroRect = hero.getBoundingClientRect();
      const nextWidth = heroRect.width / unit;
      const ratio = nextWidth / world.width;
      if (world.bodies.length && Number.isFinite(ratio)) {
        for (const b of world.bodies) b.x *= ratio;
      }
      world.unit = unit;
      world.width = nextWidth;
      world.height = heroRect.height / unit;
      syncLogo();
    };

    measure();
    // Where a balloon that has flown off the top goes back to: under the clouds.
    // --clouds-solid is in rem (10 design px), so this never changes with the size.
    const cloudsSolid = (parseFloat(getComputedStyle(hero).getPropertyValue("--clouds-solid")) || 58.9) * 10;
    const spawnY = cloudsSolid + RESPAWN_DEPTH;
    // Where the clouds start to fade in, from clear.
    const cloudsTop = (parseFloat(getComputedStyle(hero).getPropertyValue("--clouds-top")) || 20) * 10;
    const scale = balloonScale();
    const phone = scale < 1;
    world.orbitPadding = phone ? PHONE_ORBIT_PADDING : ORBIT_PADDING;
    world.pace = phone ? PHONE_PACE : 1;
    const yScale = phone ? 0.6 : 1;
    all.forEach((def, i) => {
      const el = elements.current[i];
      if (!el) return;
      const w = def.w * scale;
      const h = def.h * scale;
      const r = ((w + h) / 2) * 0.5;
      const body: Body = {
        x: ((def.x + def.w / 2) / FIGMA_WIDTH) * world.width,
        y: (def.y + def.h / 2) * yScale,
        vx: 0,
        vy: 0,
        r,
        w,
        h,
        rot: 0,
        phase: (i + 1) * 1.73,
        rest: r + ((i * 37) % 5) * 7 * scale,
        el,
      };
      world.add(body);
    });

    // Intro: space the balloons evenly around the centered logo, keeping each
    // company's `scatter` as its place in the order around the ring.
    // The intro places and lets go of only the ones round the logo; the
    // waiting ones stay out of sight until they're sent up from under the clouds.
    const aroundLogo = world.bodies.slice(0, shown.length);
    const waitingBodies = world.bodies.slice(shown.length);
    for (const b of waitingBodies) {
      b.y = world.height + 400;
      b.hidden = true;
      b.el.style.visibility = "hidden";
    }

    const intro = isIntroPending();
    if (intro) {
      const { w, x } = world.logo;
      const offsets = shown.map((def) => (phone ? def.scatterPhone : def.scatter));
      const centerY = (window.innerHeight / 2 - hero.getBoundingClientRect().top) / world.unit;
      const [ringX, ringY] = phone ? PHONE_RING : RING;
      const spots = ringSpots(
        aroundLogo.length,
        Math.min(ringX, world.width / 2 - RING_EDGE),
        Math.min(ringY, centerY - RING_EDGE),
      );
      const clockwise = (i: number) => (Math.atan2(offsets[i][1], offsets[i][0]) + 2 * Math.PI) % (2 * Math.PI);
      const order = aroundLogo.map((_, i) => i).sort((a, c) => clockwise(a) - clockwise(c));
      order.forEach((bodyIndex, slot) => {
        const b = world.bodies[bodyIndex];
        let [dx, dy] = spots[slot];
        // Phones have a narrower ring than the logo, so anything behind it moves to its side.
        const clearX = w / 2 + b.r + RING_LOGO_GAP;
        if (Math.abs(dx) < clearX && Math.abs(dy) < world.logo.h / 2 + b.r + RING_LOGO_GAP) {
          dx = Math.sign(dx) * clearX;
        }
        b.x = x + w / 2 + dx;
        b.y = centerY + dy;
        b.rot = Math.sin(b.phase * 3) * 14;
      });
      if (INTRO.balloonStart === "scattered") {
        const reach = phone ? PHONE_SCATTER_REACH : SCATTER_REACH;
        const gap = phone ? PHONE_SCATTER_LOGO_GAP : SCATTER_LOGO_GAP;
        const edge = phone ? PHONE_SCATTER_EDGE : SCATTER_EDGE;
        const logoCenter: Point = [x + w / 2, centerY];
        // The logo is measured at its resting size, but the intro starts it
        // scaled up at the center (lib/intro.ts), so clear that size instead.
        const grow = phone ? INTRO.phoneLogoCenterScale : INTRO.logoCenterScale;
        const logoSize: Point = [w * grow, world.logo.h * grow];
        scatterAroundLogo(aroundLogo, world.width, centerY * 2, logoCenter, logoSize, reach, gap, edge);
      }
    }

    world.render();
    hero.dataset.ready = "";

    if (reduced) {
      const onResize = () => {
        measure();
        world.render();
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }

    // Pointer tracking: page-wide so a fast sweep into the hero still registers.
    let lastMove = performance.now();
    const toWorld = (e: PointerEvent) => {
      const rect = hero.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) / world.unit,
        y: (e.clientY - rect.top - world.shiftY) / world.unit,
        inside: e.clientY >= rect.top && e.clientY <= rect.bottom,
      };
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && !world.grabbed) return;
      const now = performance.now();
      const p = toWorld(e);
      world.movePointer(p.x, p.y, (now - lastMove) / 1000, p.inside);
      lastMove = now;
    };
    const onDown = (e: PointerEvent) => {
      const index = elements.current.indexOf(e.currentTarget as HTMLDivElement);
      const body = world.bodies[index];
      if (!body) return;
      e.preventDefault();
      const p = toWorld(e);
      world.movePointer(p.x, p.y, 0, true);
      world.pointer.vx = 0;
      world.pointer.vy = 0;
      world.grab(body);
      body.el.setPointerCapture(e.pointerId);
      root.classList.add("is-grabbing");
    };
    const onUp = () => {
      const body = world.grabbed;
      if (!body) return;
      world.release();
      // Let go after the intro, it carries on floating up with the rest.
      if (escaping) world.escape(body, 0, 0);
      root.classList.remove("is-grabbing");
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    elements.current.forEach((el) => el?.addEventListener("pointerdown", onDown));

    const resizeObserver = new ResizeObserver(() => {
      measure();
      world.render();
    });
    resizeObserver.observe(hero);

    // Only simulate while the hero is on screen.
    let raf = 0;
    let holding = intro; // Stay pinned around the logo until the intro lets go.
    // Frame times are only ever compared with each other: the clock behind
    // them isn't guaranteed to agree with performance.now().
    let last = 0; // 0 until the first frame after starting
    let escaping = false;
    const frame = (now: number) => {
      syncLogo();
      world.swayReach = tuning.current.sky.sway;
      if (last) world.step((now - last) / 1000);
      last = now;
      world.render();
      if (escaping) {
        world.afloat = phone ? 0 : tuning.current.sky.count;
        world.recycle(EXIT_MARGIN, cloudsSolid, spawnY);
      }
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (raf || holding) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) start();
      else stop();
    });
    visibility.observe(hero);

    // The balloons circle while the page is at the top. Scrolling down lets
    // them go, to float up as the hero leaves, and scrolling back to the top
    // gathers them into the ring again.
    const syncToScroll = () => {
      if (holding || BALLOON_DEFAULT !== "orbit") return;
      const away = window.scrollY > window.innerHeight * FLOAT_AFTER;
      if (away && world.orbiting) world.stopOrbit();
      else if (!away && !world.orbiting) world.startOrbit();
    };
    window.addEventListener("scroll", syncToScroll, { passive: true });

    // The parallax, drawn as soon as the page scrolls.
    const shift = () => {
      if (reduced) return;
      world.shiftY = Math.min(Math.max(window.scrollY, 0), hero.offsetHeight) * SCROLL_LAG;
      // Drawn now rather than on the simulation's next frame, so the balloons
      // keep step with the clouds through a page change's scripted glide.
      world.render();
    };
    shift();
    window.addEventListener("scroll", shift, { passive: true });

    // No intro to wait for (it only plays once per load), so start now.
    syncToScroll();

    let cancelled = false;
    let releaseTimer = 0;
    let showTimer = 0;
    const pops: Animation[] = [];
    if (intro) {
      introAssetsReady().then(() => {
        if (cancelled) return;
        elements.current.slice(0, shown.length).forEach((el, i) => {
          const img = el?.querySelector("img");
          if (img) pops.push(pop(img, INTRO.balloonPop + i * INTRO.balloonStagger, 0.5, 640, undefined, false));
        });
        // When the waiting balloons show and start to peek out of the clouds.
        const { lift, waiting: wait } = tuning.current;
        const showAt = INTRO.white + INTRO.whiteDuration * wait.show;
        releaseTimer = window.setTimeout(() => {
          holding = false;
          if (BALLOON_MODE === "top") {
            // They all let go together and float straight up from where they
            // are. Any that would land on one already up there settle just
            // under it, so they gather in clumps rather than a line.
            const spots = world.settleStraightUp();
            for (const b of world.bodies) {
              const spot = spots.get(b)!;
              world.launch(b, spot.x, spot.y, TOP_FLOAT / world.pace);
            }
            start();
            return;
          }
          // They all let go with the logo and rise with it, covering the same
          // distance on its curve as it lifts from the middle of the screen to
          // its place, then carry on up past the top, bumping each other aside.
          // (The same measure as in playIntro: the middle of the screen to the
          // middle of the logo's frame, which the lift doesn't move.)
          const screenMiddle = (window.innerHeight / 2 - hero.getBoundingClientRect().top) / world.unit;
          const lead = {
            distance: Math.max(0, screenMiddle - (world.logo.y + world.logo.h / 2)),
            duration: INTRO.liftDuration / 1000,
            curve: LIFT_CURVE,
            release: lift.release,
            settle: lift.settle,
          };
          for (const b of aroundLogo) world.escape(b, 0, undefined, lead);
          // The waiting ones, spread across the width, rise
          // at the cruise from the start. Any under the solid white pass
          // through the others until they're out (`hidden`), so none is
          // knocked into view early.
          // Each one a long jump across from the one just above it: lanes taken
          // by a stride with no common factor with the count, so every lane is
          // used once, from a random lane and in a random direction.
          const n = waitingBodies.length;
          const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
          let stride = Math.max(1, Math.round(n * 0.4));
          while (gcd(stride, n) !== 1) stride++;
          const from = Math.floor(Math.random() * n);
          const way = Math.random() < 0.5 ? 1 : -1;
          const slots = waitingBodies.map((_, k) => (((from + way * k * stride) % n) + n) % n);
          waitingBodies.forEach((b, k) => {
            const lane = world.width / waitingBodies.length;
            b.x = Math.min(Math.max(lane * (slots[k] + 0.25 + Math.random() * 0.5), b.r), world.width - b.r);
            const jitter = k > 0 ? (Math.random() * 2 - 1) * wait.jitter : 0;
            b.y = cloudsTop + (cloudsSolid - cloudsTop) * wait.top + (k + jitter) * wait.step;
            // Untouchable while out of sight: those under the solid white until
            // they come out of it, the rest until they fade in.
            b.hidden = true;
            b.surface = b.y - Math.max(b.w, b.h) / 2 > cloudsSolid ? cloudsSolid : undefined;
            world.escape(b, 0, undefined, undefined, true);
          });
          escaping = true;
          start();
        }, INTRO.lift);
        // Hidden until the clouds are there to hide them.
        showTimer = window.setTimeout(() => {
          for (const b of waitingBodies) {
            if (b.surface === undefined) b.hidden = false;
            b.el.style.visibility = "";
            b.el.animate({ opacity: [0, 1] }, { duration: WAITING_FADE, easing: "ease-out" });
          }
        }, showAt);
      });
    } else {
      // Back from the blog or about page: skip to where the intro leaves the
      // sky, a few balloons spread up through it, rising, and more coming up
      // from under the clouds. Only as many as stay afloat after the intro;
      // the rest wait out of sight to be sent up as those leave.
      const count = Math.min(tuning.current.sky.count, world.bodies.length);
      const afloat = Array.from({ length: count }, (_, k) =>
        world.bodies[Math.floor((k * world.bodies.length) / count)],
      );
      for (const b of world.bodies) {
        if (afloat.includes(b)) continue;
        b.parked = true;
        b.el.style.visibility = "hidden";
      }
      // Spread across the width in shuffled lanes, and from high in the blue
      // down to just under the clouds' solid white.
      const lanes = afloat.map((_, k) => k).sort(() => Math.random() - 0.5);
      const highest = cloudsTop * 0.25;
      const lowest = cloudsSolid + RESPAWN_DEPTH;
      afloat.forEach((b, k) => {
        const lane = world.width / count;
        b.x = Math.min(Math.max(lane * (lanes[k] + 0.25 + Math.random() * 0.5), b.r), world.width - b.r);
        b.y = highest + ((lowest - highest) * (k + Math.random() * 0.6)) / count;
        b.rot = Math.sin(b.phase * 3) * 14;
        const under = b.y - Math.max(b.w, b.h) / 2 > cloudsSolid;
        b.hidden = under;
        b.surface = under ? cloudsSolid : undefined;
        b.el.style.visibility = "";
        b.el.animate({ opacity: [0, 1] }, { duration: WAITING_FADE, easing: "ease-out" });
        world.escape(b, 0, undefined, undefined, true);
      });
      escaping = true;
      start();
    }

    return () => {
      cancelled = true;
      clearTimeout(releaseTimer);
      clearTimeout(showTimer);
      pops.forEach((animation) => animation.cancel());
      stop();
      visibility.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("scroll", syncToScroll);
      window.removeEventListener("scroll", shift);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      elements.current.forEach((el) => el?.removeEventListener("pointerdown", onDown));
      root.classList.remove("is-grabbing");
    };
    // `all` is built from `shown` and `waiting`, which never change.
  }, [logoRef, gone, shown, waiting]);

  if (gone) return null;

  return (
    <div className="balloons" ref={fieldRef} aria-hidden="true">
      {all.map((def, i) => (
        <div
          key={i < shown.length ? def.id : `${def.id}-waiting-${i}`}
          ref={(el) => {
            elements.current[i] = el;
          }}
          className="balloon"
          onPointerEnter={onHoverSfx}
          onPointerLeave={onHoverOffSfx}
          style={{
            width: `calc(${def.w / 10}rem * var(--balloon-scale))`,
            height: `calc(${def.h / 10}rem * var(--balloon-scale))`,
          }}
        >
          <img src={def.src} alt="" draggable={false} />
        </div>
      ))}
    </div>
  );
}
