import { useEffect, useRef, useState } from "react";

type Stage = "waiting" | "shown" | "entering";

type Body = { x: number; y: number; vx: number; vy: number; a: number; va: number; r: number; el: HTMLElement | null };

/** How long the globe stays in full view before the zoom starts, in ms. */
const HOLD = 1500;
/** How long the zoom into the glass takes, in ms. */
const ZOOM = 1500;
/** At this part of the zoom the page behind starts to come in. */
const REVEAL = 0.55;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * The step between the present and the page: a frosted snow globe with the
 * partner logos floating inside. It is part of the reveal: it comes up when
 * the wrapping comes off, the logos float for a moment, then the view zooms
 * into the glass and the page appears. A click or a key starts the zoom early.
 */
export function GlobeIntro({
  logos,
  active,
  clear,
  onEnter,
  onDone,
}: {
  logos: string[];
  active: boolean;
  /** True when the present is gone and the globe is fully in view. */
  clear: boolean;
  onEnter: () => void;
  onDone: () => void;
}) {
  const [stage, setStage] = useState<Stage>("waiting");
  const rootRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const logosRef = useRef<HTMLDivElement>(null);
  const sphereRef = useRef<HTMLDivElement>(null);
  const bodies = useRef<Body[]>([]);
  const handlers = useRef({ onEnter, onDone });
  handlers.current = { onEnter, onDone };

  if (bodies.current.length !== logos.length) {
    bodies.current = logos.map((_, i) => {
      const depth = (i * 7) % logos.length / logos.length;
      return { x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, r: 0.052 + depth * 0.022, el: null };
    });
  }

  // Keep the page still while the globe covers it.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("is-globe");
    return () => root.classList.remove("is-globe");
  }, []);

  useEffect(() => {
    if (active && stage === "waiting") setStage("shown");
  }, [active, stage]);

  /** The time the zoom starts. It is not known until the present is gone. */
  const zoomAt = useRef(Infinity);
  const skip = () => {
    const now = performance.now();
    if (clear && zoomAt.current > now) zoomAt.current = now;
  };

  useEffect(() => {
    if (clear && zoomAt.current === Infinity) zoomAt.current = performance.now() + HOLD;
  }, [clear]);

  // The reveal: hold, then zoom in. Effects set the styles directly each frame.
  useEffect(() => {
    if (stage === "waiting") return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let revealed = false;
    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const u = zoomAt.current === Infinity ? 0 : clamp01((now - zoomAt.current) / (still ? 300 : ZOOM));
      // Slow at the start, fast through the glass, then soft at the end.
      const p = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;

      const zoom = still ? 1 : Math.pow(9, Math.pow(p, 1.7));
      if (zoomRef.current) zoomRef.current.style.transform = `scale(${zoom})`;
      if (logosRef.current) logosRef.current.style.opacity = String(1 - smooth(0.4, 0.75, p));
      if (rootRef.current) rootRef.current.style.opacity = String(1 - smooth(0.72, 1, p));

      if (!revealed && p >= REVEAL) {
        revealed = true;
        setStage("entering");
        handlers.current.onEnter();
      }
      if (u >= 1) {
        cancelAnimationFrame(frame);
        handlers.current.onDone();
      }
    };
    frame = requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " " || e.key === "Escape") skip();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, [stage === "waiting"]);

  // The logos float in the glass. Units are parts of the sphere size, with
  // (0, 0) at its centre. A shake at the start throws them out from the middle.
  useEffect(() => {
    if (stage === "waiting") return;
    const sphere = sphereRef.current;
    if (!sphere) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const list = bodies.current;
    const ROOM = 0.4;

    list.forEach((b, i) => {
      const t = (i / list.length) * Math.PI * 2;
      const ring = 0.08 + ((i * 5) % 7) / 7 * 0.22;
      b.x = Math.cos(t) * ring * (still ? 1 : 0.2);
      b.y = Math.sin(t) * ring * (still ? 1 : 0.2);
      b.vx = still ? 0 : Math.cos(t) * (0.5 + Math.random() * 0.4) - Math.sin(t) * 0.35;
      b.vy = still ? 0 : Math.sin(t) * (0.5 + Math.random() * 0.4) + Math.cos(t) * 0.35;
      b.a = (Math.random() - 0.5) * 50;
      b.va = still ? 0 : (Math.random() - 0.5) * 220;
    });

    const place = () => {
      const size = sphere.clientWidth;
      for (const b of list) {
        if (!b.el) continue;
        b.el.style.transform = `translate(${b.x * size}px, ${b.y * size}px) rotate(${b.a}deg)`;
      }
    };

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      const time = now / 1000;
      const drag = Math.exp(-dt * 1.1);
      list.forEach((b, i) => {
        // A slow drift, so the logos never stop, as in water.
        b.vx += Math.sin(time * 0.5 + i * 1.7) * 0.025 * dt - b.y * 0.04 * dt;
        b.vy += Math.cos(time * 0.43 + i * 2.3) * 0.025 * dt + b.x * 0.04 * dt;
        // A soft pull to the middle, against the push between the logos.
        b.vx -= b.x * 0.22 * dt;
        b.vy -= b.y * 0.22 * dt;
        b.vx *= drag;
        b.vy *= drag;
        b.va *= Math.exp(-dt * 0.8);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.a += (b.va + Math.sin(time * 0.3 + i) * 6) * dt;
        // The glass: push back in and lose some speed.
        const d = Math.hypot(b.x, b.y);
        const max = ROOM - b.r;
        if (d > max) {
          const nx = b.x / d;
          const ny = b.y / d;
          b.x = nx * max;
          b.y = ny * max;
          const out = b.vx * nx + b.vy * ny;
          if (out > 0) {
            b.vx -= 1.6 * out * nx;
            b.vy -= 1.6 * out * ny;
          }
        }
      });
      // The logos keep a little apart, so they spread through the glass, and
      // they bump when they touch.
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const p = list[i];
          const q = list[j];
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const reach = (p.r + q.r) * 1.7;
          if (d < reach) {
            const push = ((reach - d) / reach) * 0.05 * dt;
            p.vx -= (dx / d) * push;
            p.vy -= (dy / d) * push;
            q.vx += (dx / d) * push;
            q.vy += (dy / d) * push;
          }
          const overlap = p.r + q.r - d;
          if (overlap <= 0) continue;
          const nx = dx / d;
          const ny = dy / d;
          p.x -= nx * overlap * 0.5;
          p.y -= ny * overlap * 0.5;
          q.x += nx * overlap * 0.5;
          q.y += ny * overlap * 0.5;
          const rel = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
          if (rel < 0) {
            p.vx += nx * rel * 0.5;
            p.vy += ny * rel * 0.5;
            q.vx -= nx * rel * 0.5;
            q.vy -= ny * rel * 0.5;
          }
        }
      }
      place();
    };

    place();
    if (!still) frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stage === "waiting"]);

  return (
    <div className="globe-intro" data-stage={stage} ref={rootRef} onClick={skip}>
      <svg className="globe-filters" aria-hidden="true" width="0" height="0">
        {/* Sandy edges: noise moves each pixel a little, as in the reference. */}
        <filter id="globe-grain" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="9" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>

      <div className="globe-zoom" ref={zoomRef}>
      <div className="globe-stage">
        <div className="globe-base" aria-hidden="true" />
        <div className="globe-shadow" aria-hidden="true" />
        <div className="globe-ball" ref={sphereRef}>
          <div className="globe-water" />
          <div className="globe-logos" aria-hidden="true" ref={logosRef}>
            {logos.map((src, i) => (
              <img
                key={src}
                src={src}
                alt=""
                draggable={false}
                ref={(el) => {
                  bodies.current[i].el = el;
                }}
                style={{ width: `${bodies.current[i].r * 200}%` }}
              />
            ))}
          </div>
          <div className="globe-frost" />
        </div>
      </div>
      </div>

    </div>
  );
}
