import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { tileWidths } from "../data/content";
import { launches, type Launch } from "../lib/companies";
import { playRowHover, playRowHoverOff } from "../lib/sfx";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-11" -> "Nov 2026"
const monthLabel = (date: string) => {
  const [year, month] = date.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
};

// How the hovered row's outline moves between rows. Its top and bottom edges
// are two springs. The edge facing the way the cursor is going is stiffer, so it
// gets there first and the outline stretches, then the other edge catches up.
const OUTLINE = {
  lead: 520, // stiffness of the leading edge; higher gets there faster
  trail: 150, // stiffness of the trailing edge; lower stretches longer
  leadDamping: 0.72, // below 1 overshoots a little before settling, 1 doesn't
  trailDamping: 0.9,
  // The cursor's speed is handed to the leading edge, so a fast flick stretches
  // further than a slow move. `kick` is the share of that speed it gets, and
  // `maxKick` the most it can get, in px per second.
  kick: 0.45,
  maxKick: 2600,
  minHeight: 12, // px; the edges never get closer than this
};

// The directory's entrance. The stagger is in ms; how long each row's fade takes
// is --fade under .launch-row in styles.css.
const ROW_STAGGER = 80; // between rows that scroll into view at the same time
const REVEAL_INSET = 8; // % of the screen's height a row must clear before it shows

const EASE_RATE = 11; // how fast a row's image strip opens and closes; higher settles faster
const TILE_SCALE = 1.5; // tiles in content.ts (tileWidths) are drawn this much larger
// An open row's images loop around endlessly and drift sideways on their own.
const AUTOSCROLL = {
  speed: 22, // px per second
  resumeAfter: 2500, // ms after the reader scrolls it themselves
};
// Images near either edge of the strip stretch outward and blur, as if pulled
// past it. The edge zone's width is --edge in styles.css (.launch-tiles-wrap).
const EDGE_PULL = {
  stretch: 0.45, // extra width of an image all the way into the edge, as a share
  blur: 10, // px of blur at the same point
};
const COPIES = 3; // the tiles are drawn this many times over so the strip can loop

type Edge = { at: number; speed: number; goal: number };

// Drags a strip of images sideways with the mouse. Touch and trackpads scroll it natively.
function dragToScroll(e: PointerEvent<HTMLDivElement>) {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  const el = e.currentTarget;
  let lastX = e.clientX;
  // Moves by the change since the last event, so the loop can wrap mid-drag.
  const move = (ev: globalThis.PointerEvent) => {
    el.scrollLeft -= ev.clientX - lastX;
    lastX = ev.clientX;
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    delete el.dataset.dragging;
  };
  el.dataset.dragging = "";
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  e.preventDefault();
}

// The image strip: an endless loop that drifts slowly while the row is open.
// The tiles are drawn COPIES times; the strip is kept scrolled within the middle
// copy, jumping a copy's width when it gets too close to either end, which looks
// the same. Images entering the edges stretch and blur (EDGE_PULL).
function useCarousel(open: boolean) {
  const tiles = useRef<HTMLDivElement>(null);
  const loop = useRef(0); // px width of one copy, gaps included

  const measure = () => {
    const el = tiles.current;
    if (!el) return;
    const items = el.children;
    const per = items.length / COPIES;
    loop.current = (items[per] as HTMLElement).offsetLeft - (items[0] as HTMLElement).offsetLeft;
  };

  // Keeps the strip within the middle copy.
  const wrap = () => {
    const el = tiles.current;
    const width = loop.current;
    if (!el || !width) return;
    if (el.scrollLeft < width * 0.5) el.scrollLeft += width;
    else if (el.scrollLeft > width * 1.5) el.scrollLeft -= width;
  };

  const pull = () => {
    const el = tiles.current;
    if (!el) return;
    const zone = parseFloat(getComputedStyle(el).scrollPaddingRight) || 0;
    const view = el.clientWidth;
    for (const node of el.children) {
      const tile = node as HTMLElement;
      const w = tile.offsetWidth;
      const left = tile.offsetLeft - el.scrollLeft;
      const right = left + w;
      // 0 while clear of the edge zone, 1 once wholly past its inner line.
      const inLeft = Math.min(1, Math.max(0, (zone - left) / w));
      const inRight = Math.min(1, Math.max(0, (right - (view - zone)) / w));
      const t = Math.max(inLeft, inRight);
      const eased = t * t * (3 - 2 * t);
      if (eased < 0.001) {
        if (tile.style.transform) {
          tile.style.transform = "";
          tile.style.filter = "";
        }
        continue;
      }
      // Stretches out toward the edge it's going into.
      tile.style.transformOrigin = inLeft > inRight ? "right center" : "left center";
      tile.style.transform = `scaleX(${(1 + EDGE_PULL.stretch * eased).toFixed(4)})`;
      tile.style.filter = `blur(${(EDGE_PULL.blur * eased).toFixed(2)}px)`;
    }
  };

  const onScroll = () => {
    wrap();
    pull();
  };

  // Starts with the middle copy's first image where the row's name begins.
  useLayoutEffect(() => {
    const el = tiles.current;
    if (!el) return;
    const start = () => {
      measure();
      const offset = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0;
      el.scrollLeft = loop.current - offset;
      pull();
    };
    start();
    const onResize = () => {
      measure();
      wrap();
      pull();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The drift. It stops while the pointer is over the strip, and for a moment
  // after the reader scrolls or drags it.
  useEffect(() => {
    const el = tiles.current;
    if (!open || !el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let pos = el.scrollLeft;
    let written = el.scrollLeft;
    let holdUntil = 0;
    let hovering = false;
    let frame = 0;
    let last = performance.now();
    const enter = () => (hovering = true);
    const leave = () => (hovering = false);
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      // Moved by something other than this loop: the reader scrolled it.
      if (Math.abs(el.scrollLeft - written) > 1) {
        pos = el.scrollLeft;
        holdUntil = now + AUTOSCROLL.resumeAfter;
      }
      if (!hovering && !("dragging" in el.dataset) && now >= holdUntil && loop.current) {
        pos += AUTOSCROLL.speed * dt;
        if (pos > loop.current * 1.5) pos -= loop.current;
        el.scrollLeft = pos;
      }
      written = el.scrollLeft;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
    };
  }, [open]);

  return { tiles, onScroll };
}

// Each row opens to a strip of images from the launch, with a short write-up under it.
function Row({
  launch,
  open,
  onToggle,
  onEnter,
}: {
  launch: Launch;
  open: boolean;
  onToggle: (id: string) => void;
  onEnter: (e: PointerEvent<HTMLLIElement>) => void;
}) {
  const carousel = useCarousel(open);
  // At least as many tiles as tileWidths, so the loop is always wider than the
  // screen. A company with fewer files repeats them; one with none shows gray.
  const count = Math.max(launch.media.length, tileWidths.length);

  // Videos only play while their row is open.
  useEffect(() => {
    const videos = carousel.tiles.current?.querySelectorAll("video") ?? [];
    videos.forEach((video) => {
      if (open) video.play().catch(() => {});
      else video.pause();
    });
  }, [open, carousel.tiles]);

  return (
    <li className="launch-row" data-open={open} onPointerEnter={onEnter}>
      <button
        type="button"
        className="launch-head"
        style={{ minHeight: `calc(${launch.h / 10}rem + 3.5248rem)` }}
        aria-expanded={open}
        onClick={() => onToggle(launch.id)}
      >
        <span className="launch-logo" style={{ width: `${launch.w / 10}rem`, height: `${launch.h / 10}rem` }}>
          <img src={launch.logo} alt="" draggable={false} />
        </span>
        <span className="launch-name" style={{ color: open ? undefined : launch.color }}>{launch.name}</span>
        <span className="launch-type">{launch.type}</span>
        <span className="launch-founder">{launch.founder}</span>
        <span className="launch-date">{monthLabel(launch.date)}</span>
      </button>
      <div className="launch-strip">
        <div className="launch-strip-clip">
          <div className="launch-tiles-wrap">
            <div className="launch-tiles" ref={carousel.tiles} onPointerDown={dragToScroll} onScroll={carousel.onScroll}>
              {Array.from({ length: COPIES }, (_, copy) =>
                Array.from({ length: count }, (_, i) => {
                  const item = launch.media.length ? launch.media[i % launch.media.length] : undefined;
                  const width = tileWidths[i % tileWidths.length];
                  return (
                    <div
                      key={`${copy}-${i}`}
                      className="launch-tile"
                      style={{ width: `${(width * TILE_SCALE) / 10}rem` }}
                      aria-hidden={copy !== 1 || undefined}
                    >
                      {item?.kind === "image" && <img src={item.src} alt={item.alt} draggable={false} />}
                      {item?.kind === "video" && (
                        <video src={item.src} muted loop playsInline preload="metadata" draggable={false} />
                      )}
                    </div>
                  );
                }),
              )}
            </div>
            <span className="launch-edge" data-side="left" aria-hidden="true" />
            <span className="launch-edge" data-side="right" aria-hidden="true" />
          </div>
          <div className="launch-about">
            <p className="launch-blurb">{launch.blurb}</p>
            {launch.backers.length > 0 && (
              <p className="launch-backers">
                <span className="launch-backers-label">Backed by</span> {launch.backers.join(", ")}
              </p>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

export function Launches() {
  const section = useRef<HTMLElement>(null);
  const outline = useRef<HTMLLIElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Only one row is open at a time; opening another closes it.
  const [openId, setOpenId] = useState<string | null>(null);
  const heights = useRef<number[]>(launches.map(() => 0)); // 0 closed, 1 open
  const hovered = useRef<HTMLLIElement | null>(null);

  const toggle = (id: string) => setOpenId((current) => (current === id ? null : id));

  // Eases each row's image strip toward open or closed.
  useEffect(() => {
    const strips = [...(list.current?.querySelectorAll<HTMLElement>(".launch-strip") ?? [])];
    const targets = launches.map((launch) => (launch.id === openId ? 1 : 0));
    const current = heights.current;
    const write = () => {
      strips.forEach((strip, i) => {
        const full = strip.firstElementChild instanceof HTMLElement ? strip.firstElementChild.offsetHeight : 0;
        strip.style.height = `${(current[i] * full).toFixed(2)}px`;
      });
      followHovered();
    };

    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      targets.forEach((target, i) => (current[i] = target));
      write();
      return;
    }

    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const blend = 1 - Math.exp(((now - last) / 1000) * -EASE_RATE);
      last = now;
      let settled = true;
      current.forEach((height, i) => {
        current[i] = height + (targets[i] - height) * blend;
        if (Math.abs(targets[i] - current[i]) > 0.0005) settled = false;
      });
      if (settled) targets.forEach((target, i) => (current[i] = target));
      write();
      if (settled) fitDots();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [openId]);

  // One dotted outline for the whole list. It fades in around the first row the
  // mouse reaches, springs to each row after that, and fades out when the mouse
  // leaves the list.
  const motion = useRef({
    top: { at: 0, speed: 0, goal: 0 } as Edge,
    bottom: { at: 0, speed: 0, goal: 0 } as Edge,
    direction: 0, // 1 while heading down the list, -1 heading up
    raf: 0,
    last: 0,
    // The cursor's vertical speed, in px per second, and when it was measured.
    pointer: { y: 0, t: 0, speed: 0 },
  });

  const draw = () => {
    const el = outline.current;
    const { top, bottom } = motion.current;
    if (!el) return;
    el.style.setProperty("--y", `${top.at.toFixed(2)}px`);
    el.style.setProperty("--h", `${(bottom.at - top.at).toFixed(2)}px`);
  };

  // Fits a whole number of dots around the outline. The dots are spaced along
  // the rectangle's edge, which starts and ends at the top-left corner; if the
  // distance around isn't a whole number of gaps, the leftover makes a seam
  // there, where a dot vanishes and another pops in a little way off. Telling
  // the rectangle its edge is exactly that many gaps long spreads the leftover
  // evenly, and the dots stretch with the outline as it springs between rows.
  const fitDots = () => {
    const rect = outline.current?.querySelector("rect");
    if (!rect) return;
    // The gap as styles.css sets it (--dot-gap), in px: "0px, 5.5px" -> 5.5
    const gap = parseFloat(getComputedStyle(rect).strokeDasharray.split(/[\s,]+/).pop() ?? "");
    rect.removeAttribute("pathLength");
    const around = rect.getTotalLength();
    if (!(gap > 0) || !(around > gap)) return;
    rect.setAttribute("pathLength", (Math.round(around / gap) * gap).toFixed(3));
  };

  const tick = (now: number) => {
    const m = motion.current;
    // Small fixed steps keep the springs stable when a frame runs long.
    let remaining = Math.min((now - m.last) / 1000, 0.05);
    m.last = now;
    while (remaining > 0) {
      const dt = Math.min(remaining, 1 / 240);
      remaining -= dt;
      for (const edge of [m.top, m.bottom]) {
        const leading = edge === (m.direction > 0 ? m.bottom : m.top);
        const stiffness = leading ? OUTLINE.lead : OUTLINE.trail;
        const damping = 2 * Math.sqrt(stiffness) * (leading ? OUTLINE.leadDamping : OUTLINE.trailDamping);
        edge.speed += (stiffness * (edge.goal - edge.at) - damping * edge.speed) * dt;
        edge.at += edge.speed * dt;
      }
      // The edges can't cross or pinch shut.
      if (m.bottom.at - m.top.at < OUTLINE.minHeight) {
        if (m.direction > 0) m.top.at = m.bottom.at - OUTLINE.minHeight;
        else m.bottom.at = m.top.at + OUTLINE.minHeight;
      }
    }
    const settled = [m.top, m.bottom].every(
      (edge) => Math.abs(edge.goal - edge.at) < 0.1 && Math.abs(edge.speed) < 2,
    );
    if (settled) {
      for (const edge of [m.top, m.bottom]) {
        edge.at = edge.goal;
        edge.speed = 0;
      }
    }
    draw();
    m.raf = settled ? 0 : requestAnimationFrame(tick);
  };

  const trackPointer = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const { pointer } = motion.current;
    const now = performance.now();
    const dt = (now - pointer.t) / 1000;
    // Averaged with the last reading, so one jittery event doesn't decide it.
    if (dt > 0 && dt < 0.1) pointer.speed = (pointer.speed + (e.clientY - pointer.y) / dt) / 2;
    else pointer.speed = 0;
    pointer.y = e.clientY;
    pointer.t = now;
  };

  const enterRow = (e: PointerEvent<HTMLLIElement>) => {
    const el = outline.current;
    if (e.pointerType !== "mouse" || !el) return;
    const m = motion.current;
    // The outline wraps the whole row, image strip included when it's open.
    const row = e.currentTarget;
    hovered.current = row;
    const top = row.offsetTop;
    const arriving = !("active" in el.dataset);
    m.direction = Math.sign(top - m.top.goal);
    m.top.goal = top;
    m.bottom.goal = top + row.offsetHeight;
    if (arriving || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Arriving from outside the list: jump to the row rather than slide from the last one.
      for (const edge of [m.top, m.bottom]) {
        edge.at = edge.goal;
        edge.speed = 0;
      }
      draw();
      fitDots();
    } else {
      // A cursor that has paused isn't moving, whatever its last reading said.
      const speed = performance.now() - m.pointer.t < 80 ? m.pointer.speed : 0;
      const kick = Math.max(-OUTLINE.maxKick, Math.min(OUTLINE.maxKick, speed * OUTLINE.kick));
      if (Math.sign(kick) === m.direction) (m.direction > 0 ? m.bottom : m.top).speed += kick;
      if (!m.raf) {
        m.last = performance.now();
        m.raf = requestAnimationFrame(tick);
      }
    }
    el.dataset.active = "";
    playRowHover();
  };

  // While a strip opens or closes, the hovered row's outline grows and shrinks
  // with it, and follows it if a row above it changes height.
  const followHovered = () => {
    const row = hovered.current;
    const el = outline.current;
    if (!row || !el || !("active" in el.dataset)) return;
    const m = motion.current;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top === m.top.goal && bottom === m.bottom.goal) return;
    m.top.goal = top;
    m.bottom.goal = bottom;
    if (!m.raf) {
      m.top.at = top;
      m.bottom.at = bottom;
      draw();
    }
  };

  const leaveList = (e: PointerEvent) => {
    const el = outline.current;
    if (e.pointerType !== "mouse" || !el || !("active" in el.dataset)) return;
    hovered.current = null;
    delete el.dataset.active;
    playRowHoverOff();
  };

  useEffect(() => () => cancelAnimationFrame(motion.current.raf), []);

  // The entrance. Each row fades in as it scrolls into view (that part is in
  // styles.css). Rows that come into view together are staggered from the top down.
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const root = document.documentElement;
    // A row shows once it's a little way up from the bottom of the screen.
    const rows: IntersectionObserver = new IntersectionObserver(
      (entries) => {
        let arrived = 0;
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || !(target instanceof HTMLElement)) continue;
          rows.unobserve(target);
          target.style.setProperty("--delay", `${arrived++ * ROW_STAGGER}ms`);
          target.dataset.shown = "";
        }
      },
      { rootMargin: `0px 0px -${REVEAL_INSET}% 0px` },
    );
    const watch = () => el.querySelectorAll(".launch-row").forEach((item) => rows.observe(item));
    // Nothing comes in while the intro is still playing over it.
    const unlocked = new MutationObserver(() => {
      if (root.classList.contains("intro-lock")) return;
      unlocked.disconnect();
      watch();
    });
    if (root.classList.contains("intro-lock")) unlocked.observe(root, { attributes: true, attributeFilter: ["class"] });
    else watch();
    return () => {
      unlocked.disconnect();
      rows.disconnect();
    };
  }, []);

  return (
    <section id="launches" className="launches" ref={section}>
      <div className="launches-table">
        <ul className="launch-list" ref={list} onPointerMove={trackPointer} onPointerLeave={leaveList}>
          {launches.map((launch) => (
            <Row key={launch.id} launch={launch} open={openId === launch.id} onToggle={toggle} onEnter={enterRow} />
          ))}
          <li className="launch-outline" ref={outline} aria-hidden="true">
            <svg>
              <rect />
            </svg>
          </li>
        </ul>
      </div>
    </section>
  );
}
