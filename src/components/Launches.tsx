import { useEffect, useRef, useState, type PointerEvent } from "react";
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

type Edge = { at: number; speed: number; goal: number };

// Each row opens to a strip of images from the launch.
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
        <span className="launch-name" style={{ color: launch.color }}>{launch.name}</span>
        <span className="launch-date">{monthLabel(launch.date)}</span>
      </button>
      <div className="launch-strip">
        <div className="launch-strip-clip">
          <div className="launch-tiles">
            {tileWidths.map((width, i) => {
              const tile = launch.tiles?.[i];
              return (
                <div key={i} className="launch-tile" style={{ width: `${width / 10}rem` }}>
                  {tile?.src && <img src={tile.src} alt={tile.alt ?? ""} />}
                </div>
              );
            })}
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
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  const heights = useRef<number[]>(launches.map(() => 0)); // 0 closed, 1 open

  const toggle = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // Eases each row's image strip toward open or closed.
  useEffect(() => {
    const strips = [...(list.current?.querySelectorAll<HTMLElement>(".launch-strip") ?? [])];
    const targets = launches.map((launch) => (openIds.has(launch.id) ? 1 : 0));
    const current = heights.current;
    const write = () => strips.forEach((strip, i) => strip.style.setProperty("--open", current[i].toFixed(5)));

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
      if (!settled) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [openIds]);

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
    // The outline wraps the row's heading, not its image strip.
    const row = e.currentTarget.querySelector<HTMLElement>(".launch-head") ?? e.currentTarget;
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

  const leaveList = (e: PointerEvent) => {
    const el = outline.current;
    if (e.pointerType !== "mouse" || !el || !("active" in el.dataset)) return;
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
        <div className="launches-header">
          <div className="launches-header-left">
            <span className="header-tag">Logo</span>
            <span className="header-tag">Company</span>
          </div>
          <span className="header-tag">Launched</span>
        </div>
        <ul className="launch-list" ref={list} onPointerMove={trackPointer} onPointerLeave={leaveList}>
          {launches.map((launch) => (
            <Row key={launch.id} launch={launch} open={openIds.has(launch.id)} onToggle={toggle} onEnter={enterRow} />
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
