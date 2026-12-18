import { useSyncExternalStore, type MouseEvent } from "react";
import { flushSync } from "react-dom";

// A tiny router: the home page at "/", and the separate pages (blog, about)
// at their own paths. Links go through `navigate` so moving between pages
// doesn't reload the site: the sky, logo, menu and sound setting carry over,
// and only the page's content fades out and the next page's fades in.

export type Route =
  | { page: "home" }
  | { page: "blog" }
  | { page: "post"; slug: string }
  | { page: "about" };

export function parseRoute(path: string): Route {
  const clean = path.replace(/\/+$/, "") || "/";
  if (clean === "/about") return { page: "about" };
  if (clean === "/blog") return { page: "blog" };
  const post = clean.match(/^\/blog\/([\w-]+)$/);
  if (post) return { page: "post", slug: post[1] };
  return { page: "home" };
}

// The page transition, in ms. The old content blurs out while the page
// glides up to the top, so the sky (which never changes) comes down into view
// rather than jumping in; then the page swaps under it and the new content
// sharpens in, gliding on down to an anchor if the link has one. The fades
// themselves are in styles.css, under html[data-route].
const LEAVE = 260;
const ENTER = 700;

// How long a glide over `distance` px takes: longer for further, but never so
// long a page change drags. Nothing to glide over takes no time.
const glideTime = (distance: number) =>
  Math.abs(distance) < 2 ? 0 : Math.round(Math.min(850, 300 + Math.sqrt(Math.abs(distance)) * 9));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// The path on screen, which lags the address bar while the old page fades out.
let shown = location.pathname;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// Where the page is headed: the path (and anchor) being navigated to, until
// the transition is over, then the same as `shown`. The logo goes by this, so
// it goes straight to the size it'll have when the page arrives, instead of
// following the scroll on the way: leaving the home page it doesn't grow as
// the page glides up, and heading down to an anchor it doesn't grow at the top
// of the new page before shrinking again.
let heading = location.pathname;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function usePath() {
  return useSyncExternalStore(subscribe, () => shown);
}

export function useHeading() {
  return useSyncExternalStore(subscribe, () => heading);
}

function setHeading(path: string) {
  if (path === heading) return;
  heading = path;
  notify();
}

// Each navigation takes a number; a step of an older one that fires late (a
// timer or frame from a click the visitor has since changed their mind about)
// sees it's no longer current and does nothing.
let generation = 0;
let leaveTimer = 0;
let enterTimer = 0;
let enterFrame = 0;
let glideFrame = 0;

// Scrolls straight to `y` (kept within the page) and tells the scroll
// listeners now, not next frame, so the sky's and balloons' parallax and the
// logo move in the same frame as the page.
function jumpTo(y: number) {
  const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  window.scrollTo({ top: Math.min(Math.max(y, 0), max), behavior: "instant" });
  window.dispatchEvent(new Event("scroll"));
}

// Eases the page from where it is to `target()` (read every frame, so a target
// that moves as images load is still met). A glide that can't run (a hidden
// tab draws no frames) is finished by whatever step comes next.
// Each frame moves it on by the time since the last one, but no more than
// MAX_STEP: a slow frame (the new page mounting, images decoding) only slows
// the glide for a moment instead of making it jump.
const MAX_STEP = 1000 / 45;
function glide(target: () => number, duration: number, id: number, done?: () => void) {
  cancelAnimationFrame(glideFrame);
  const from = window.scrollY;
  let elapsed = 0;
  let last = 0;
  const step = (now: number) => {
    if (id !== generation) return;
    if (last) elapsed += Math.min(now - last, MAX_STEP);
    last = now;
    const t = Math.min(1, elapsed / duration);
    jumpTo(from + (target() - from) * easeInOut(t));
    if (t < 1) glideFrame = requestAnimationFrame(step);
    else done?.();
  };
  glideFrame = requestAnimationFrame(step);
}

// While the page glides, the visitor's own scrolling would fight it, so the
// wheel, touch and scrolling keys are held off until it's done.
const SCROLL_KEYS = new Set([" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"]);
const holdWheel = (e: Event) => e.preventDefault();
const holdKeys = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  if (el?.closest("input, textarea, select, [contenteditable]")) return;
  if (SCROLL_KEYS.has(e.key)) e.preventDefault();
};
let inputHeld = false;
function holdInput(on: boolean) {
  if (on === inputHeld) return;
  inputHeld = on;
  const method = on ? "addEventListener" : "removeEventListener";
  window[method]("wheel", holdWheel, { passive: false } as AddEventListenerOptions);
  window[method]("touchmove", holdWheel, { passive: false } as AddEventListenerOptions);
  window[method]("keydown", holdKeys as EventListener);
}

function cancelPending() {
  generation++;
  window.clearTimeout(leaveTimer);
  window.clearTimeout(enterTimer);
  cancelAnimationFrame(enterFrame);
  cancelAnimationFrame(glideFrame);
  holdInput(false);
}

// Fades the current page back in, for a navigation called off mid-fade. It
// stays wherever the glide had got to.
function settle() {
  cancelPending();
  setHeading(shown);
  if (!root.dataset.route) return;
  if (reduced.matches) {
    delete root.dataset.route;
    return;
  }
  const id = generation;
  root.dataset.route = "entered";
  enterTimer = window.setTimeout(() => {
    if (id === generation) delete root.dataset.route;
  }, ENTER);
}

function transition(path: string, update: () => void, hash = "") {
  cancelPending();
  const id = generation;

  // Where the link's anchor is on the new page, if it has one.
  const anchor = () => {
    const el = hash && document.getElementById(decodeURIComponent(hash.slice(1)));
    return el ? el.getBoundingClientRect().top + window.scrollY : 0;
  };

  // The new page renders where the old one left off: at the top, where it has
  // just glided to, or (heading for an anchor) at the same scroll position, so
  // it can glide straight on from there to the anchor. The sky is at the same
  // place on every page, so it doesn't move across the swap either way.
  const swap = () => {
    cancelAnimationFrame(glideFrame);
    const keep = hash ? window.scrollY : 0;
    update();
    shown = location.pathname;
    jumpTo(keep);
    flushSync(notify);
    jumpTo(keep);
  };

  if (reduced.matches) {
    swap();
    if (hash) jumpTo(anchor());
    delete root.dataset.route;
    setHeading(shown);
    return;
  }

  root.dataset.route = "leaving";
  setHeading(path + hash);
  // To an anchor, the page stays put while the old content fades, and glides
  // once the new page is in; otherwise it glides up to the top on the way out.
  const up = hash ? 0 : glideTime(window.scrollY);
  if (hash) holdInput(true);

  // The page swaps once the old content has faded and the glide has reached
  // the top, whichever is later; or, if frames stop (a hidden tab), on a
  // fallback timer well after the glide should have ended.
  let faded = false;
  let arrived = !up;
  const ready = () => {
    if (faded && arrived && id === generation) enter();
  };
  if (up) {
    holdInput(true);
    glide(() => 0, up, id, () => {
      arrived = true;
      ready();
    });
  }
  window.setTimeout(() => {
    faded = true;
    ready();
  }, LEAVE);
  leaveTimer = window.setTimeout(() => {
    faded = arrived = true;
    ready();
  }, Math.max(LEAVE, up) + 900);

  let entered = false;
  function enter() {
    if (entered) return;
    entered = true;
    window.clearTimeout(leaveTimer);
    swap();
    // Hidden without a transition, then let go two frames on (once the hidden
    // state has been drawn) so it fades in.
    root.dataset.route = "entering";
    const down = hash ? glideTime(anchor() - window.scrollY) : 0;
    let landed = !down;
    if (down) {
      glide(anchor, down, id, () => {
        landed = true;
        holdInput(false);
      });
    } else holdInput(false);
    enterFrame = requestAnimationFrame(() => {
      enterFrame = requestAnimationFrame(() => {
        // Not if the cleanup below already ran (frames came late).
        if (id !== generation || root.dataset.route !== "entering") return;
        root.dataset.route = "entered";
      });
    });
    // Finishes up even if no frames were drawn meanwhile (a hidden tab),
    // giving a glide slowed by long frames plenty of time to land first.
    enterTimer = window.setTimeout(() => {
      if (id !== generation) return;
      if (!landed) {
        cancelAnimationFrame(glideFrame);
        jumpTo(anchor());
      }
      holdInput(false);
      delete root.dataset.route;
      setHeading(shown);
    }, Math.max(ENTER, down ? down + 900 : 0) + 120);
  }
}

export function navigate(href: string) {
  const url = new URL(href, location.href);
  if (url.pathname === shown) {
    // Already showing it: call off any fade toward another page, and the
    // address bar never left, so just scroll to the anchor if there is one.
    settle();
    if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
    return;
  }
  transition(url.pathname, () => history.pushState(null, "", url.pathname + url.hash), url.hash);
}

// Back and forward: the address bar has already changed, so only the content
// moves (or, back to the page still showing, the fade is called off).
history.scrollRestoration = "manual";
const onPopState = () => {
  if (location.pathname === shown) settle();
  else transition(location.pathname, () => {}, location.hash);
};
window.addEventListener("popstate", onPopState);

// In development, an edit to this file loads a fresh copy of it: the old one
// lets go of Back and Forward and of anything it had in flight, so only one
// copy ever runs the transitions.
import.meta.hot?.dispose(() => {
  window.removeEventListener("popstate", onPopState);
  cancelPending();
});

// For an <a href>'s onClick: plain left clicks stay in the app, while
// modified clicks (new tab, etc.) fall through to the browser.
export function onLinkClick(e: MouseEvent<HTMLAnchorElement>) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(e.currentTarget.href);
}
