import { useEffect, useRef } from "react";

// Drag with a soft edge: past the container's bounds the card resists (rubber
// band), and when let go it keeps its momentum and springs back inside with a
// little overshoot. Works on `el` with the CSS `translate` property, measured
// against `container`, whose padding (`inset`, px) keeps the cards off the edges.

// How much past an edge the rubber band lets a card go, at most (px).
const STRETCH = 220;
// Glide after letting go: how fast the speed dies away (per second).
const FRICTION = 3.2;
// The spring that pulls a card back in from past an edge.
const STIFFNESS = 210;
const DAMPING = 0.72; // share of critical damping: under 1 bounces a little

export type Inset = { top: number; right: number; bottom: number; left: number };

// How far a card is past the top and bottom edges (0 to 1, linear), for the
// clouds that swallow it there, and its sideways offset (px), so they can follow it.
export type OvershootListener = (top: number, bottom: number, x: number) => void;

// The overshoot (px, as drawn) at which a card is fully in the clouds. About as
// far as a firm pull gets against the rubber band.
const SWALLOW = 110;

const rubber = (past: number) => STRETCH * (1 - 1 / ((past * 0.55) / STRETCH + 1));

export function useDrag<T extends HTMLElement>({
  container,
  inset,
  enabled,
  handle,
  onGrab,
  onOvershoot,
}: {
  container: () => HTMLElement | null;
  inset: () => Inset;
  enabled: boolean;
  // Whether a press on `target` starts a drag; every press does when left out.
  handle?: (target: Element) => boolean;
  onGrab?: () => void;
  onOvershoot?: OvershootListener;
}) {
  const ref = useRef<T>(null);
  const callbacks = useRef({ container, inset, handle, onGrab, onOvershoot });
  callbacks.current = { container, inset, handle, onGrab, onOvershoot };

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    const root = document.documentElement;
    // Where the card is drawn, as an offset from its home.
    const pos = { x: 0, y: 0 };
    const vel = { x: 0, y: 0 };
    let bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    let raf = 0;
    let last = 0;
    let drag: { id: number; startX: number; startY: number; fromX: number; fromY: number } | null = null;
    const samples: { t: number; x: number; y: number }[] = [];

    // Allowed offsets from home, from where the card and container are now.
    const measure = () => {
      const box = callbacks.current.container();
      if (!box) return;
      const pad = callbacks.current.inset();
      const c = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const homeLeft = r.left - pos.x;
      const homeTop = r.top - pos.y;
      bounds = {
        minX: c.left + pad.left - homeLeft,
        maxX: c.right - pad.right - r.width - homeLeft,
        minY: c.top + pad.top - homeTop,
        maxY: c.bottom - pad.bottom - r.height - homeTop,
      };
    };

    // How far past an edge `v` is (negative below `min`).
    const past = (v: number, min: number, max: number) => (v < min ? v - min : v > max ? v - max : 0);

    const draw = (x: number, y: number) => {
      el.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
      const above = Math.max(0, bounds.minY - y);
      const below = Math.max(0, y - bounds.maxY);
      callbacks.current.onOvershoot?.(Math.min(1, above / SWALLOW), Math.min(1, below / SWALLOW), x);
    };

    // While held: follow the pointer, but rubber-band past the edges.
    const shownFrom = (x: number, y: number) => {
      const px = past(x, bounds.minX, bounds.maxX);
      const py = past(y, bounds.minY, bounds.maxY);
      return {
        x: px ? x - px + Math.sign(px) * rubber(Math.abs(px)) : x,
        y: py ? y - py + Math.sign(py) * rubber(Math.abs(py)) : y,
      };
    };

    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;
      let moving = false;
      for (const axis of ["x", "y"] as const) {
        const [min, max] = axis === "x" ? [bounds.minX, bounds.maxX] : [bounds.minY, bounds.maxY];
        const over = past(pos[axis], min, max);
        if (over) {
          const damping = 2 * Math.sqrt(STIFFNESS) * DAMPING;
          vel[axis] += (-STIFFNESS * over - damping * vel[axis]) * dt;
        } else {
          vel[axis] *= Math.exp(-FRICTION * dt);
        }
        pos[axis] += vel[axis] * dt;
        if (Math.abs(vel[axis]) > 4 || Math.abs(past(pos[axis], min, max)) > 0.5) moving = true;
      }
      draw(pos.x, pos.y);
      raf = moving ? requestAnimationFrame(step) : 0;
      if (!moving) {
        // Snap the last half pixel back inside.
        pos.x = Math.min(Math.max(pos.x, bounds.minX), bounds.maxX);
        pos.y = Math.min(Math.max(pos.y, bounds.minY), bounds.maxY);
        vel.x = vel.y = 0;
        draw(pos.x, pos.y);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const { handle } = callbacks.current;
      if (handle && !(e.target instanceof Element && handle(e.target))) return;
      e.preventDefault();
      cancelAnimationFrame(raf);
      raf = 0;
      measure();
      // Grab it where it's drawn, even mid-bounce.
      const shown = el.style.translate.split(" ").map(parseFloat);
      pos.x = shown[0] || 0;
      pos.y = shown[1] || 0;
      vel.x = vel.y = 0;
      drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, fromX: pos.x, fromY: pos.y };
      samples.length = 0;
      samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone; the drag ends on its pointerup/cancel.
      }
      el.dataset.dragging = "";
      root.classList.add("is-grabbing");
      callbacks.current.onGrab?.();
    };

    const onMove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      // The raw spot, before rubber-banding; what's drawn is held back past the edges.
      const raw = { x: drag.fromX + e.clientX - drag.startX, y: drag.fromY + e.clientY - drag.startY };
      const shown = shownFrom(raw.x, raw.y);
      pos.x = shown.x;
      pos.y = shown.y;
      draw(pos.x, pos.y);
      samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      while (samples.length > 2 && e.timeStamp - samples[0].t > 80) samples.shift();
    };

    const onUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      delete el.dataset.dragging;
      root.classList.remove("is-grabbing");
      // Throw speed from the last ~80ms of movement.
      const first = samples[0];
      const lastSample = samples[samples.length - 1];
      const span = (lastSample.t - first.t) / 1000;
      if (span > 0.005) {
        vel.x = (lastSample.x - first.x) / span;
        vel.y = (lastSample.y - first.y) / span;
      }
      // Past an edge the hand was being held back, so is the throw.
      if (past(pos.x, bounds.minX, bounds.maxX)) vel.x *= 0.3;
      if (past(pos.y, bounds.minY, bounds.maxY)) vel.y *= 0.3;
      last = performance.now();
      raf = requestAnimationFrame(step);
    };

    // A resize moves the edges: settle back inside them.
    const onResize = () => {
      measure();
      if (!raf && !drag) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      window.removeEventListener("resize", onResize);
      root.classList.remove("is-grabbing");
      el.style.translate = "";
      callbacks.current.onOvershoot?.(0, 0, 0);
    };
  }, [enabled]);

  return ref;
}
