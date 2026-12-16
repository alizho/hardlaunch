import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

// The ribbons are printed with the client logos, the same ones that float on
// the main site. The ".directory" variants are flat versions for the list.
const LOGOS = Object.entries(
  import.meta.glob<string>("../assets/logos/*.svg", { query: "?url", import: "default", eager: true }),
)
  .filter(([path]) => !path.endsWith(".directory.svg"))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

// What spills out of the present: brand 3D icons mixed with a few logos.
const BURST = ["star", "heart", "sparkle", "globe", "chat", "star", "heart", "sparkle"]
  .map((icon) => `/holiday/icons/${icon}.svg`)
  .flatMap((icon, i) => (LOGOS[i * 2] ? [icon, LOGOS[i * 2]] : [icon]));

// Past this pull distance (px) the bow comes undone when you let go.
const OPEN_DISTANCE = 120;
// Each pixel of pull moves the bow less, so it feels tied down.
const RESISTANCE = 0.82;

type Phase = "wrapped" | "untying" | "unwrapping";

function resist(value: number) {
  return Math.sign(value) * Math.pow(Math.abs(value), RESISTANCE);
}

function Bow() {
  return (
    <svg className="bow-svg" viewBox="-330 -280 700 620" aria-hidden="true">
      <defs>
        <linearGradient id="bow-silver" x1="-320" y1="0" x2="340" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fdf6f9" />
          <stop offset="0.55" stopColor="#dedadb" />
          <stop offset="1" stopColor="#bcbcbc" />
        </linearGradient>
        <linearGradient id="bow-knot" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fbf3f7" />
          <stop offset="0.45" stopColor="#e9e5e7" />
          <stop offset="1" stopColor="#a9a9a9" />
        </linearGradient>
        <filter id="bow-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#004a7a" floodOpacity="0.22" />
        </filter>
      </defs>
      <g filter="url(#bow-shadow)" fill="none" stroke="url(#bow-silver)" strokeWidth="74">
        <path d="M-6 26 C-30 150 -80 230 -150 292" />
        <path d="M14 24 C110 92 220 160 326 196" />
        <path d="M0 0 C-110 -52 -296 -96 -296 6 C-296 98 -150 88 0 0 Z" strokeLinejoin="round" />
        <path d="M0 0 C18 -150 120 -250 206 -232 C290 -200 262 -78 0 0 Z" strokeLinejoin="round" />
      </g>
      <rect x="-42" y="-64" width="84" height="126" rx="10" transform="rotate(-24)" fill="url(#bow-knot)" />
    </svg>
  );
}

function RibbonIcons({ count, offset = 0 }: { count: number; offset?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <img key={i} src={LOGOS[(i + offset) % LOGOS.length]} alt="" draggable={false} />
      ))}
    </>
  );
}

export function Present({ onOpen, onDone }: { onOpen: () => void; onDone: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const pull = useRef({ x: 0, y: 0 });
  const [phase, setPhase] = useState<Phase>("wrapped");

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("is-wrapped");
    return () => root.classList.remove("is-wrapped");
  }, []);

  const setPull = (x: number, y: number) => {
    pull.current = { x, y };
    rootRef.current?.style.setProperty("--dx", `${x.toFixed(1)}px`);
    rootRef.current?.style.setProperty("--dy", `${y.toFixed(1)}px`);
  };

  const open = (direction = { x: -0.35, y: -1 }) => {
    if (phase !== "wrapped") return;
    const length = Math.hypot(direction.x, direction.y) || 1;
    const el = rootRef.current;
    el?.style.setProperty("--fx", (direction.x / length).toFixed(3));
    el?.style.setProperty("--fy", (direction.y / length).toFixed(3));

    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase("untying");
    window.setTimeout(
      () => {
        setPhase("unwrapping");
        onOpen();
      },
      reduced ? 0 : 420,
    );
    window.setTimeout(onDone, reduced ? 350 : 1700);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (phase !== "wrapped" || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    document.documentElement.classList.add("is-grabbing");
    rootRef.current?.setAttribute("data-dragging", "true");
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 6) d.moved = true;
    setPull(resist(dx), resist(dy));
  };

  const endDrag = (e: ReactPointerEvent<HTMLButtonElement>, cancelled = false) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    document.documentElement.classList.remove("is-grabbing");
    rootRef.current?.removeAttribute("data-dragging");

    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!cancelled && Math.hypot(dx, dy) >= OPEN_DISTANCE) {
      open({ x: dx, y: dy });
    } else if (!cancelled && !d.moved) {
      open();
    } else {
      setPull(0, 0); // springs back through the CSS transition
    }
  };

  return (
    <div
      ref={rootRef}
      className="present"
      data-phase={phase}
      style={{ "--dx": "0px", "--dy": "0px" } as CSSProperties}
    >
      {(["tl", "tr", "bl", "br"] as const).map((corner) => (
        <div key={corner} className={`wrap-paper flap flap-${corner}`} aria-hidden="true" />
      ))}

      <div className="ribbon ribbon-h" aria-hidden="true">
        <div className="ribbon-track">
          <RibbonIcons count={14} />
        </div>
      </div>
      <div className="ribbon ribbon-v" aria-hidden="true">
        <div className="ribbon-track">
          <RibbonIcons count={10} offset={7} />
        </div>
      </div>

      <div className="burst" aria-hidden="true">
        {BURST.map((src, i) => {
          const angle = (i / BURST.length) * Math.PI * 2 + 0.4;
          const distance = 34 + (i % 3) * 12;
          return (
            <img
              key={i}
              src={src}
              alt=""
              style={
                {
                  "--bx": `${(Math.cos(angle) * distance).toFixed(1)}vmax`,
                  "--by": `${(Math.sin(angle) * distance).toFixed(1)}vmax`,
                  "--br": `${((i % 2 ? 1 : -1) * (40 + i * 9)).toFixed(0)}deg`,
                  "--bd": `${(i % 4) * 40}ms`,
                } as CSSProperties
              }
            />
          );
        })}
      </div>

      <button
        type="button"
        className="present-bow"
        aria-label="Pull the bow to open your present"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e)}
        onPointerCancel={(e) => endDrag(e, true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        }}
        onClick={(e) => {
          // Pointer clicks open from pointerup; this covers assistive tech.
          if (e.detail === 0) open();
        }}
      >
        <Bow />
      </button>

      <div className="present-hint">
        <button type="button" className="hl-button hl-button-white" onClick={() => open()} tabIndex={-1}>
          Pull the bow
        </button>
      </div>
    </div>
  );
}
