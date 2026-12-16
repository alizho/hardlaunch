import { useEffect, useRef } from "react";

type Flake = { x: number; y: number; r: number; speed: number; sway: number; phase: number; alpha: number };

/**
 * Soft snow that falls behind the page and loops forever. Flakes that leave
 * the bottom come back in at the top. With reduced motion, the snow stays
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

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(160, (width * height) / 9000));
      flakes = Array.from({ length: count }, () => flake(Math.random() * height));
      draw(0);
    };

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height);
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
      draw(now / 1000);
    };

    resize();
    window.addEventListener("resize", resize);
    if (!still) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} className="holiday-snow" aria-hidden="true" />;
}
