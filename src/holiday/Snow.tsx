import { useEffect, useRef } from "react";

type Flake = { x: number; y: number; r: number; speed: number; sway: number; phase: number; alpha: number };

type LogoFlake = {
  img: HTMLCanvasElement | null;
  x: number;
  y: number;
  size: number;
  speed: number;
  sway: number;
  phase: number;
  angle: number;
  spin: number;
  alpha: number;
  /** 0 to 1: the logo fades out near the text. */
  fade: number;
};

/** The logos keep clear of these: they fade out before they get behind them. */
const CLEAR = ".holiday-header img, .holiday-title, .holiday-lede, .claim-card";
/** How far from the text a logo starts to fade, in CSS pixels. */
const CLEAR_GAP = 56;

// The client logos, the same ones on the ribbon. The ".directory" variants are
// flat versions for the list.
const LOGOS = Object.entries(
  import.meta.glob<string>("../assets/logos/*.svg", { query: "?url", import: "default", eager: true }),
)
  .filter(([path]) => !path.endsWith(".directory.svg"))
  .map(([, url]) => url);

/** Load a logo and paint it plain white, at a size that stays sharp. */
function whiteLogo(url: string, size: number): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const ratio = (img.naturalWidth || 1) / (img.naturalHeight || 1);
      const w = ratio >= 1 ? size : size * ratio;
      const h = ratio >= 1 ? size / ratio : size;
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w));
      c.height = Math.max(1, Math.round(h));
      const g = c.getContext("2d");
      if (!g) return reject(new Error("no 2d context"));
      g.drawImage(img, 0, 0, c.width, c.height);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      resolve(c);
    };
    img.onerror = reject;
    img.src = url;
  });
}

/**
 * Soft snow that falls behind the page and loops forever. Flakes that leave
 * the bottom come back in at the top. The client logos fall with the snow,
 * in white and much more slowly, as large flakes. With reduced motion, the snow stays
 * still.
 */
export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let flakes: Flake[] = [];
    let logos: LogoFlake[] = [];
    let alive = true;
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    const flake = (y: number): Flake => {
      // Few big near flakes, many small far ones; near flakes fall faster.
      const depth = Math.random() ** 1.6;
      return {
        x: Math.random() * width,
        y,
        r: 1 + depth * 2.6,
        speed: 18 + depth * 52,
        sway: 6 + depth * 18,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.45 + depth * 0.5,
      };
    };

    // All logos fall at one speed, so a logo never catches up with another.
    const LOGO_SPEED = 10;
    const LOGO_SWAY = 10;

    /** True when a logo at (x, y) has room: it keeps clear of every other logo. */
    const room = (x: number, y: number, size: number, skip: LogoFlake | null) =>
      logos.every((o) => {
        if (o === skip) return true;
        // The sway moves each logo a little to the sides: leave room for both.
        const gap = (size + o.size) * 0.5 * 1.15 + LOGO_SWAY * 2;
        return Math.hypot(o.x - x, o.y - y) >= gap;
      });

    const logoFlake = (img: HTMLCanvasElement | null, y: number): LogoFlake => {
      const depth = Math.random();
      return {
        img,
        x: Math.random() * width,
        y,
        size: 26 + depth * 26,
        speed: LOGO_SPEED,
        sway: LOGO_SWAY,
        phase: Math.random() * Math.PI * 2,
        angle: (Math.random() - 0.5) * 0.6,
        spin: (Math.random() - 0.5) * 0.12,
        alpha: 0.35 + depth * 0.35,
        fade: 0,
      };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(160, (width * height) / 9000));
      flakes = Array.from({ length: count }, () => flake(Math.random() * height));
      // Spread the logos over the full height, each in a free spot.
      const imgs = logos.length ? logos.map((l) => l.img) : LOGOS.map(() => null);
      logos = [];
      imgs.forEach((img, i) => {
        let l = logoFlake(img, ((i + Math.random()) / imgs.length) * height);
        for (let t = 0; t < 40 && !room(l.x, l.y, l.size, null); t++) {
          l = logoFlake(img, Math.random() * height);
        }
        // On a very small screen there may be no free spot: wait above the top.
        if (!room(l.x, l.y, l.size, null)) l.y = -l.size * 2 - i * l.size * 2;
        logos.push(l);
      });
      draw(0, 1);
    };

    /** 1 when a logo at (x, y) is well clear of the text, 0 when it touches it. */
    const clearance = (x: number, y: number, size: number, rects: DOMRect[]) => {
      let fade = 1;
      for (const r of rects) {
        const dx = Math.max(r.left - x, 0, x - r.right);
        const dy = Math.max(r.top - y, 0, y - r.bottom);
        const gap = Math.hypot(dx, dy) - size / 2;
        fade = Math.min(fade, Math.max(0, Math.min(1, gap / CLEAR_GAP)));
      }
      return fade;
    };

    /** Draws a frame. `ease` is how far each logo's fade moves to its target: 1 is all the way. */
    const draw = (time: number, ease: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.shadowColor = "rgba(0, 80, 140, 0.25)";
      const rects = Array.from(document.querySelectorAll(CLEAR), (el) => el.getBoundingClientRect()).filter(
        (r) => r.width > 0 && r.bottom > 0 && r.top < height,
      );
      for (const l of logos) {
        const x = l.x + Math.sin(time * 0.35 + l.phase) * l.sway;
        const target = clearance(x, l.y, l.size, rects);
        l.fade += (target - l.fade) * ease;
        if (!l.img || l.fade < 0.01) continue;
        const scale = l.size / Math.max(l.img.width, l.img.height);
        const w = l.img.width * scale;
        const h = l.img.height * scale;
        ctx.save();
        ctx.globalAlpha = l.alpha * l.fade;
        ctx.shadowBlur = 6;
        ctx.translate(x, l.y);
        ctx.rotate(l.angle + Math.sin(time * 0.5 + l.phase) * 0.15);
        ctx.drawImage(l.img, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      for (const f of flakes) {
        const x = f.x + Math.sin(time * 0.6 + f.phase) * f.sway;
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.shadowColor = "rgba(0, 80, 140, 0.25)";
        ctx.shadowBlur = f.r * 1.5;
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      for (const f of flakes) {
        f.y += f.speed * dt;
        if (f.y - f.r > height) Object.assign(f, flake(-f.r * 2));
      }
      for (const l of logos) {
        l.y += l.speed * dt;
        l.angle += l.spin * dt;
        if (l.y - l.size > height) {
          // Come back in at the top, in a spot that has room. If no spot is
          // free yet, wait above the screen and try again the next frame.
          for (let t = 0; t < 12; t++) {
            const next = logoFlake(l.img, -l.size);
            if (room(next.x, next.y, next.size, l)) {
              Object.assign(l, next);
              break;
            }
          }
        }
      }
      // The page scrolls under the snow, so the fade eases in and out.
      draw(now / 1000, Math.min(1, dt * 5));
    };

    resize();
    window.addEventListener("resize", resize);
    // Paint each logo white once, at twice the largest size for sharp edges.
    LOGOS.forEach((url, i) => {
      whiteLogo(url, 112)
        .then((img) => {
          if (!alive || !logos[i]) return;
          logos[i].img = img;
          if (still) draw(0, 1);
        })
        .catch(() => {});
    });
    // Still snow: draw again on scroll, so the logos still keep clear of the text.
    const redraw = () => draw(0, 1);
    if (still) window.addEventListener("scroll", redraw, { passive: true });
    else frame = requestAnimationFrame(tick);
    return () => {
      alive = false;
      window.removeEventListener("scroll", redraw);
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} className="holiday-snow" aria-hidden="true" />;
}
