import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { playRowHover, playRowHoverOff } from "./sfx";

// The dotted outline that follows the hovered row in a list: the launches
// directory (Launches.tsx) and the blog (pages/Blog.tsx). Put <RowOutline />
// last in the list (a positioned <ul className="launch-list">), give the list
// trackPointer and leaveList, and each row enterRow on pointer enter. Its look
// is .launch-outline in styles.css.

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

// How fast dots grow in or shrink away as the outline grows and shrinks;
// higher keeps up more closely.
const DOT_RATE = 16;

type Edge = { at: number; speed: number; goal: number };

export function RowOutline({ outline }: { outline: RefObject<HTMLLIElement | null> }) {
  return (
    <li className="launch-outline" ref={outline} aria-hidden="true">
      <svg>
        <rect />
        <path />
      </svg>
    </li>
  );
}

export function useRowOutline() {
  const outline = useRef<HTMLLIElement>(null);
  const hovered = useRef<HTMLElement | null>(null);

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

  const enterRow = (e: PointerEvent<HTMLElement>) => {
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

  return { outline, trackPointer, enterRow, leaveList, followHovered };
}
