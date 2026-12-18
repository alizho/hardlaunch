import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { tileWidths } from "../data/content";
import { launches, type Launch, type Media } from "../lib/companies";
import { RowOutline, useRowOutline } from "../lib/rowOutline";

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
  const list = useRef<HTMLUListElement>(null);
  // Only one row is open at a time; opening another closes it.
  const [openId, setOpenId] = useState<string | null>(null);
  const heights = useRef<number[]>(launches.map(() => 0)); // 0 closed, 1 open
  const { outline, trackPointer, enterRow, leaveList, followHovered } = useRowOutline();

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
          <RowOutline outline={outline} />
        </ul>
      </div>
    </section>
  );
}
