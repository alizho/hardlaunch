import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { tileWidths } from "../data/content";
import { launches, type Launch, type Media } from "../lib/companies";
import { playRowHover, playRowHoverOff } from "../lib/sfx";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "https://www.acme.com/en-US" -> "acme.com"
const siteLabel = (url: string) => new URL(url).hostname.replace(/^www\./, "");

// Where a launch was posted: "https://x.com/..." -> "View on X"
const postLabel = (url: string) => {
  const host = siteLabel(url);
  if (host === "x.com" || host === "twitter.com") return "View on X";
  if (host === "linkedin.com" || host === "lnkd.in") return "View on LinkedIn";
  return host;
};

// A pill, then a link out with an arrow, in the open row's side columns.
function LinkColumn({ label, href, children }: { label: string; href: string; children: string }) {
  return (
    <div className="launch-backers">
      <span className="launch-backers-label">{label}</span>
      <a className="launch-website" href={href} target="_blank" rel="noreferrer">
        {children}
        <svg className="launch-website-arrow" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 7.5 7.5 2.5M3.5 2.5h4v4" />
        </svg>
      </a>
    </div>
  );
}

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
const TILE_HEIGHT = 19.6092; // rem; .launch-tile's height in styles.css, for a gray tile's shape
const COPIES = 3; // the tiles are drawn this many times over so the strip can loop

// How fast dots grow in or shrink away as the outline grows and shrinks;
// higher keeps up more closely.
const DOT_RATE = 16;

type Edge = { at: number; speed: number; goal: number };

// Drags a strip of images sideways with the mouse. Touch and trackpads scroll it natively.
function dragToScroll(e: PointerEvent<HTMLDivElement>) {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  const el = e.currentTarget;
  const startX = e.clientX;
  let lastX = e.clientX;
  delete el.dataset.dragged;
  // Moves by the change since the last event, so the loop can wrap mid-drag.
  const move = (ev: globalThis.PointerEvent) => {
    el.scrollLeft -= ev.clientX - lastX;
    lastX = ev.clientX;
    // Past a few px it's a drag, and the click it ends with doesn't open an image.
    if (Math.abs(ev.clientX - startX) > 4) el.dataset.dragged = "";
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
        // Restyled now, in the same frame as the move. The scroll event that
        // would do it fires a frame later, so the frame between would draw the
        // edges with the last position's blur: when the loop wraps, a sharp
        // image flashes in the blurred edge for a frame.
        pull();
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

// A clicked image, opened in the strip's place. On desktop a column to its right
// holds a back button with the caption under it; on phones they sit under the
// image. The back button, any other click, or Escape closes it again.
// A gray tile (a company with no files yet) opens too, as a gray panel of the
// tile's shape, so the layout reads the same before the media arrives.
type Zoomed = Media | { kind: "placeholder"; key: string; aspect: number; caption: string };
const zoomKey = (item: Zoomed) => (item.kind === "placeholder" ? item.key : item.src);

function Zoom({ item, onClose }: { item: Zoomed; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    const onClick = () => close.current();
    // Listens from the next task on, so the click that opened it doesn't close it.
    const timer = window.setTimeout(() => document.addEventListener("click", onClick), 0);
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <figure className="launch-zoom">
      {item.kind === "image" && (
        <img className="launch-zoom-media" src={item.src} alt={item.alt} draggable={false} />
      )}
      {item.kind === "video" && (
        <video className="launch-zoom-media" src={item.src} muted loop playsInline autoPlay aria-label={item.alt} />
      )}
      {item.kind === "placeholder" && (
        <div className="launch-zoom-media launch-zoom-placeholder" style={{ aspectRatio: item.aspect }} />
      )}
      <div className="launch-zoom-side">
        <button type="button" className="launch-zoom-back launch-backers-label" onClick={() => close.current()}>
          <svg className="launch-zoom-back-arrow" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M8 5H2M4.5 2.5 2 5l2.5 2.5" />
          </svg>
          Back
        </button>
        {item.caption && (
          <figcaption className="launch-zoom-caption">
            <span key={zoomKey(item)} className="caption-text">{item.caption}</span>
          </figcaption>
        )}
      </div>
    </figure>
  );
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
  // The image clicked open, if any; closing the row closes it too.
  const [zoomed, setZoomed] = useState<Zoomed | null>(null);
  const carousel = useCarousel(open && !zoomed);
  useEffect(() => {
    if (!open) setZoomed(null);
  }, [open]);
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
          <div className="launch-tiles-wrap" data-zoomed={zoomed ? "true" : undefined}>
            <div className="launch-tiles" ref={carousel.tiles} onPointerDown={dragToScroll} onScroll={carousel.onScroll}>
              {Array.from({ length: COPIES }, (_, copy) =>
                Array.from({ length: count }, (_, i) => {
                  const item = launch.media.length ? launch.media[i % launch.media.length] : undefined;
                  const width = tileWidths[i % tileWidths.length];
                  return (
                    <div
                      key={`${copy}-${i}`}
                      className="launch-tile"
                      data-zoomable="true"
                      style={{ width: `${(width * TILE_SCALE) / 10}rem` }}
                      aria-hidden={copy !== 1 || undefined}
                      onClick={() => {
                        if (carousel.tiles.current?.dataset.dragged !== undefined) return;
                        setZoomed(
                          item ?? {
                            kind: "placeholder",
                            key: `placeholder-${i}`,
                            aspect: (width * TILE_SCALE) / 10 / TILE_HEIGHT,
                            caption: `Image ${i + 1} coming soon`,
                          },
                        );
                      }}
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
            {zoomed && <Zoom key={zoomKey(zoomed)} item={zoomed} onClose={() => setZoomed(null)} />}
          </div>
          <div className="launch-about">
            <p className="launch-blurb">{launch.blurb}</p>
            {launch.backers.length > 0 && (
              <div className="launch-backers">
                <span className="launch-backers-label">Backed by</span>
                <ul className="launch-backers-list">
                  {launch.backers.map((backer) => (
                    <li key={backer}>{backer}</li>
                  ))}
                </ul>
              </div>
            )}
            {(launch.link || launch.website) && (
              <div className="launch-links">
                {launch.link && (
                  <LinkColumn label="Launch" href={launch.link}>
                    {postLabel(launch.link)}
                  </LinkColumn>
                )}
                {launch.website && (
                  <LinkColumn label="Website" href={launch.website}>
                    {siteLabel(launch.website)}
                  </LinkColumn>
                )}
              </div>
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
        // Fully open: CSS eases any later change in height, like an image
        // clicked open or closed (see the ResizeObserver below).
        strip.toggleAttribute("data-settled", current[i] === 1);
      });
      followHovered();
    };
    // An open row's content changes height when an image is clicked open or closed.
    const resize = new ResizeObserver(() => {
      if (current.every((height, i) => height === targets[i])) write();
    });
    strips.forEach((strip) => strip.firstElementChild && resize.observe(strip.firstElementChild));
    // The hover outline follows along while CSS eases that height.
    let following = 0;
    const follow = () => {
      followHovered();
      following = requestAnimationFrame(follow);
    };
    const onRun = (e: TransitionEvent) => {
      if (e.target !== e.currentTarget || e.propertyName !== "height") return;
      cancelAnimationFrame(following);
      following = requestAnimationFrame(follow);
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target !== e.currentTarget || e.propertyName !== "height") return;
      cancelAnimationFrame(following);
      followHovered();
    };
    strips.forEach((strip) => {
      strip.addEventListener("transitionrun", onRun);
      strip.addEventListener("transitionend", onEnd);
      strip.addEventListener("transitioncancel", onEnd);
    });
    const stopFollowing = () => {
      cancelAnimationFrame(following);
      strips.forEach((strip) => {
        strip.removeEventListener("transitionrun", onRun);
        strip.removeEventListener("transitionend", onEnd);
        strip.removeEventListener("transitioncancel", onEnd);
      });
    };

    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      targets.forEach((target, i) => (current[i] = target));
      write();
      return () => {
        resize.disconnect();
        stopFollowing();
      };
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
      if (!settled) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      stopFollowing();
    };
  }, [openId]);

  // One dotted outline for the whole list. It fades in around the first row the
  // mouse reaches, springs to each row after that, and fades out when the mouse
  // leaves the list.
  const motion = useRef({
    top: { at: 0, speed: 0, goal: 0 } as Edge,
    bottom: { at: 0, speed: 0, goal: 0 } as Edge,
    direction: 0, // 1 while heading down the list, -1 heading up
    springing: false, // the edges are still springing toward their goals
    raf: 0,
    last: 0,
    // The cursor's vertical speed, in px per second, and when it was measured.
    pointer: { y: 0, t: 0, speed: 0 },
    // How many dots are around the outline. Between whole numbers the last dot
    // is only partly grown, so dots are added and taken away a little at a time
    // as the outline grows and shrinks instead of all at once.
    count: 0,
    // How far the dots have marched clockwise, in dots.
    march: 0,
  });

  // The dots are drawn each frame. Their size, spacing, corner rounding and
  // speed are set in styles.css on the (undrawn) rect.
  const dotStyle = () => {
    const rect = outline.current?.querySelector("rect");
    if (!rect) return null;
    const style = getComputedStyle(rect);
    return {
      size: parseFloat(style.strokeWidth) || 0,
      gap: parseFloat(style.strokeDasharray.split(/[\s,]+/).pop() ?? "") || 0,
      radius: parseFloat(style.rx) || 0,
      step: parseFloat(style.animationDuration) * (style.animationDuration.endsWith("ms") ? 1 : 1000) || 600,
    };
  };
  const dots = useRef<ReturnType<typeof dotStyle>>(null);

  // The outline's rounded rectangle: how far around it is, and the point a given
  // distance around it, starting at the top-left corner and going clockwise.
  const shape = () => {
    const el = outline.current;
    const style = dots.current;
    const { top, bottom } = motion.current;
    if (!el || !style) return null;
    const inset = style.size / 2;
    const w = Math.max(el.offsetWidth - style.size, 0);
    const h = Math.max(bottom.at - top.at - style.size, 0);
    const r = Math.min(style.radius, w / 2, h / 2);
    const across = w - 2 * r;
    const down = h - 2 * r;
    const corner = (Math.PI / 2) * r;
    const around = 2 * across + 2 * down + 4 * corner;
    // Each side, then the corner after it: where it starts, which way it runs,
    // and the center the corner turns around.
    const sides = [
      { x: inset + r, y: inset, dx: 1, dy: 0, cx: inset + w - r, cy: inset + r, len: across, turn: -Math.PI / 2 },
      { x: inset + w, y: inset + r, dx: 0, dy: 1, cx: inset + w - r, cy: inset + h - r, len: down, turn: 0 },
      { x: inset + w - r, y: inset + h, dx: -1, dy: 0, cx: inset + r, cy: inset + h - r, len: across, turn: Math.PI / 2 },
      { x: inset, y: inset + h - r, dx: 0, dy: -1, cx: inset + r, cy: inset + r, len: down, turn: Math.PI },
    ];
    const at = (distance: number): [number, number] => {
      let d = ((distance % around) + around) % around;
      for (const side of sides) {
        if (d <= side.len) return [side.x + side.dx * d, side.y + side.dy * d];
        d -= side.len;
        if (d <= corner) {
          const angle = side.turn + (r > 0 ? d / r : 0);
          return [side.cx + r * Math.cos(angle), side.cy + r * Math.sin(angle)];
        }
        d -= corner;
      }
      return [sides[0].x, sides[0].y];
    };
    return { around, at };
  };

  const draw = () => {
    const el = outline.current;
    const { top, bottom, count, march } = motion.current;
    if (!el) return;
    el.style.setProperty("--y", `${top.at.toFixed(2)}px`);
    el.style.setProperty("--h", `${(bottom.at - top.at).toFixed(2)}px`);
    const path = el.querySelector("path");
    const geometry = shape();
    const style = dots.current;
    if (!path || !geometry || !style || !(count > 0)) return;
    const spacing = geometry.around / count;
    const whole = Math.floor(count);
    const parts: string[] = [];
    for (let i = 0; i <= whole; i++) {
      const radius = (style.size / 2) * (i < whole ? 1 : count - whole);
      if (radius < 0.01) continue;
      const [x, y] = geometry.at((i + march) * spacing);
      parts.push(
        `M${(x - radius).toFixed(2)} ${y.toFixed(2)}a${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 0 ${(radius * 2).toFixed(2)} 0a${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 0 ${(-radius * 2).toFixed(2)} 0`,
      );
    }
    path.setAttribute("d", parts.join(""));
  };

  // A whole number of dots fits around the outline once it settles, so the
  // ring has no seam.
  const dotsWanted = () => {
    const geometry = shape();
    const gap = dots.current?.gap ?? 0;
    if (!geometry || !(gap > 0)) return 0;
    return Math.max(1, Math.round(geometry.around / gap));
  };

  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const tick = (now: number) => {
    const m = motion.current;
    const el = outline.current;
    const elapsed = Math.min((now - m.last) / 1000, 0.05);
    m.last = now;
    // Small fixed steps keep the springs stable when a frame runs long.
    let remaining = m.springing ? elapsed : 0;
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
    if (m.springing) {
      const settled = [m.top, m.bottom].every(
        (edge) => Math.abs(edge.goal - edge.at) < 0.1 && Math.abs(edge.speed) < 2,
      );
      if (settled) {
        for (const edge of [m.top, m.bottom]) {
          edge.at = edge.goal;
          edge.speed = 0;
        }
        m.springing = false;
      }
    }

    // Dots grow in or shrink away toward the number that fits.
    const wanted = dotsWanted();
    if (reducedMotion() || !(m.count > 0)) m.count = wanted;
    else m.count += (wanted - m.count) * (1 - Math.exp(-elapsed * DOT_RATE));
    if (Math.abs(wanted - m.count) < 0.002) m.count = wanted;

    const active = !!el && "active" in el.dataset;
    if (active && !reducedMotion()) m.march += (elapsed * 1000) / (dots.current?.step ?? 600);
    // With a whole number of dots the ring looks the same one dot further on,
    // so the count can be kept small. Never mid-change: that would move the
    // partly grown dot.
    if (m.count === wanted && m.march >= 1) m.march %= 1;

    draw();
    m.raf = active || m.springing || m.count !== wanted ? requestAnimationFrame(tick) : 0;
  };

  const run = () => {
    const m = motion.current;
    if (m.raf) return;
    m.last = performance.now();
    m.raf = requestAnimationFrame(tick);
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
    dots.current = dotStyle();
    if (arriving || reducedMotion()) {
      // Arriving from outside the list: jump to the row rather than slide from the last one.
      for (const edge of [m.top, m.bottom]) {
        edge.at = edge.goal;
        edge.speed = 0;
      }
      m.springing = false;
      m.count = dotsWanted();
      draw();
    } else {
      // A cursor that has paused isn't moving, whatever its last reading said.
      const speed = performance.now() - m.pointer.t < 80 ? m.pointer.speed : 0;
      const kick = Math.max(-OUTLINE.maxKick, Math.min(OUTLINE.maxKick, speed * OUTLINE.kick));
      if (Math.sign(kick) === m.direction) (m.direction > 0 ? m.bottom : m.top).speed += kick;
      m.springing = true;
    }
    el.dataset.active = "";
    run();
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
    if (!m.springing) {
      m.top.at = top;
      m.bottom.at = bottom;
    }
    run();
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
              <path />
            </svg>
          </li>
        </ul>
      </div>
    </section>
  );
}
