import { useEffect, useRef } from "react";

// The cap SVG box, in wordmark units: the wordmark is 264 x 112.54, and the
// cap adds 4 units at the sides and 8 at the top.
const WM_W = 264;
const WM_H = 112.54;
const CAP = { x: -4, y: -8, w: 272, h: 120.54 };
// Size of one cell of the snow grid, in CSS px.
const CELL = 2;
const MAX_FLAKES = 700;
// Snow comes back after the pointer stays away for this time (s)...
const REGROW_DELAY = 2.5;
// ...and takes this time (s) to fill in fully.
const REGROW_TIME = 6;

type Flake = { x: number; y: number; vx: number; vy: number; r: number; life: number; age: number };

/**
 * The snow on the wordmark edges. The pointer blows it away where it moves
 * over the cap; the flakes fly off and fall, and the snow slowly comes back.
 */
export function SnowCap() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const img = new Image();
    img.src = "/holiday/wordmark-snow.svg";

    // Layout, in CSS px, relative to the host (the wordmark link).
    let capX = 0, capY = 0, capW = 0, capH = 0, padX = 0, padY = 0, dpr = 1;
    let cols = 0, rows = 0;
    let snow = new Float32Array(0); // cap alpha per cell
    let mask = new Float32Array(0); // 1 = snow there, 0 = blown away
    const capCanvas = document.createElement("canvas");
    const maskCanvas = document.createElement("canvas");
    const scratch = document.createElement("canvas");
    let maskData: ImageData | null = null;
    let maskDirty = true;
    let flakes: Flake[] = [];
    let lastBlow = -Infinity;
    let frame = 0;
    let last = 0;
    let pointer: { x: number; y: number; t: number } | null = null;

    const layout = () => {
      const w = host.offsetWidth;
      const h = host.offsetHeight;
      if (!w || !h || !img.complete || !img.naturalWidth) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      capW = (CAP.w / WM_W) * w;
      capH = (CAP.h / WM_H) * h;
      capX = (CAP.x / WM_W) * w;
      capY = (CAP.y / WM_H) * h;
      padX = capW * 0.5;
      padY = capH * 1.6;
      const cw = capW + padX * 2;
      const ch = capH + padY * 2;
      Object.assign(canvas.style, {
        left: `${capX - padX}px`,
        top: `${capY - padY}px`,
        width: `${cw}px`,
        height: `${ch}px`,
      });
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);

      capCanvas.width = scratch.width = Math.round(capW * dpr);
      capCanvas.height = scratch.height = Math.round(capH * dpr);
      const cctx = capCanvas.getContext("2d")!;
      cctx.clearRect(0, 0, capCanvas.width, capCanvas.height);
      cctx.drawImage(img, 0, 0, capCanvas.width, capCanvas.height);

      // Sample the cap alpha at each cell center.
      const pixels = cctx.getImageData(0, 0, capCanvas.width, capCanvas.height).data;
      const oldMask = mask, oldCols = cols, oldRows = rows;
      cols = Math.ceil(capW / CELL);
      rows = Math.ceil(capH / CELL);
      snow = new Float32Array(cols * rows);
      mask = new Float32Array(cols * rows).fill(1);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const px = Math.min(capCanvas.width - 1, Math.floor((i + 0.5) * CELL * dpr));
          const py = Math.min(capCanvas.height - 1, Math.floor((j + 0.5) * CELL * dpr));
          snow[j * cols + i] = pixels[(py * capCanvas.width + px) * 4 + 3] / 255;
          if (oldCols && oldRows) {
            const oi = Math.min(oldCols - 1, Math.floor((i / cols) * oldCols));
            const oj = Math.min(oldRows - 1, Math.floor((j / rows) * oldRows));
            mask[j * cols + i] = oldMask[oj * oldCols + oi];
          }
        }
      }
      maskCanvas.width = cols;
      maskCanvas.height = rows;
      maskData = maskCanvas.getContext("2d")!.createImageData(cols, rows);
      maskDirty = true;
      draw();
    };

    const draw = () => {
      if (!capW) return;
      if (maskDirty && maskData) {
        const d = maskData.data;
        for (let k = 0; k < mask.length; k++) {
          d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = 255;
          d[k * 4 + 3] = Math.round(mask[k] * 255);
        }
        maskCanvas.getContext("2d")!.putImageData(maskData, 0, 0);
        maskDirty = false;
      }
      // The cap, cut by the (smoothly scaled up) mask.
      const sctx = scratch.getContext("2d")!;
      sctx.globalCompositeOperation = "copy";
      sctx.drawImage(capCanvas, 0, 0);
      sctx.globalCompositeOperation = "destination-in";
      sctx.imageSmoothingEnabled = true;
      sctx.drawImage(maskCanvas, 0, 0, cols, rows, 0, 0, cols * CELL * dpr, rows * CELL * dpr);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(scratch, Math.round(padX * dpr), Math.round(padY * dpr));

      if (flakes.length) {
        ctx.setTransform(dpr, 0, 0, dpr, padX * dpr, padY * dpr);
        ctx.fillStyle = "#fbfdff";
        ctx.shadowColor = "rgba(0, 80, 126, 0.35)";
        ctx.shadowBlur = 2 * dpr;
        ctx.shadowOffsetY = 0.6 * dpr;
        for (const f of flakes) {
          ctx.globalAlpha = Math.max(0, 1 - f.age / f.life) ** 0.7;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.shadowColor = "transparent";
      }
    };

    const full = () => {
      for (let k = 0; k < mask.length; k++) if (mask[k] < 1) return false;
      return true;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      const t = now / 1000;

      if (t - lastBlow > REGROW_DELAY) {
        const step = dt / REGROW_TIME;
        for (let k = 0; k < mask.length; k++) if (mask[k] < 1) mask[k] = Math.min(1, mask[k] + step);
        maskDirty = true;
      }
      for (const f of flakes) {
        f.age += dt;
        f.vx *= 1 - 2.2 * dt;
        f.vy = f.vy * (1 - 1.4 * dt) + 260 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
      }
      flakes = flakes.filter((f) => f.age < f.life && f.y < capH + padY);
      draw();
      frame = flakes.length || !full() ? requestAnimationFrame(tick) : 0;
    };

    const wake = () => {
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };

    // Blow snow away along the pointer path from (ax, ay) to (bx, by), in cap px.
    const blow = (ax: number, ay: number, bx: number, by: number, vx: number, vy: number) => {
      const r = capW * 0.075;
      const speed = Math.hypot(vx, vy); // px/s
      const strength = Math.min(1, 0.4 + speed / 900);
      const len = Math.hypot(bx - ax, by - ay);
      const stamps = Math.max(1, Math.ceil(len / (r * 0.35)));
      let blew = false;
      for (let s = 1; s <= stamps; s++) {
        const cx = ax + ((bx - ax) * s) / stamps;
        const cy = ay + ((by - ay) * s) / stamps;
        const i0 = Math.max(0, Math.floor((cx - r) / CELL)), i1 = Math.min(cols - 1, Math.ceil((cx + r) / CELL));
        const j0 = Math.max(0, Math.floor((cy - r) / CELL)), j1 = Math.min(rows - 1, Math.ceil((cy + r) / CELL));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const k = j * cols + i;
            if (mask[k] <= 0) continue;
            const x = (i + 0.5) * CELL, y = (j + 0.5) * CELL;
            const d = Math.hypot(x - cx, y - cy) / r;
            if (d >= 1) continue;
            // About six stamps cover a cell on one pass.
            const f = (1 - d * d) * strength * 0.35;
            const before = mask[k];
            mask[k] = Math.max(0, before - f);
            const gone = (before - mask[k]) * snow[k];
            if (gone <= 0) continue;
            blew = true;
            if (!still && flakes.length < MAX_FLAKES && Math.random() < gone * 1.6) {
              // Flakes take the pointer's motion, spread out, with a small lift.
              const push = 0.35 + Math.random() * 0.55;
              const ang = Math.atan2(y - cy, x - cx);
              const kick = 30 + Math.random() * 70;
              flakes.push({
                x, y,
                vx: vx * push + Math.cos(ang) * kick,
                vy: vy * push + Math.sin(ang) * kick - 40 - Math.random() * 60,
                r: 0.6 + Math.random() * 1.4,
                life: 0.7 + Math.random() * 1.1,
                age: 0,
              });
            }
          }
        }
      }
      if (blew) {
        maskDirty = true;
        lastBlow = performance.now() / 1000;
        wake();
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!capW || !host.closest('[data-opened="true"]')) {
        pointer = null;
        return;
      }
      const rect = host.getBoundingClientRect();
      const sx = host.offsetWidth / rect.width || 1;
      const sy = host.offsetHeight / rect.height || 1;
      const x = (e.clientX - rect.left) * sx - capX;
      const y = (e.clientY - rect.top) * sy - capY;
      const t = e.timeStamp;
      const prev = pointer;
      pointer = { x, y, t };
      const margin = capW * 0.1;
      if (x < -margin || y < -margin || x > capW + margin || y > capH + margin) return;
      if (!prev) return blow(x, y, x, y, 0, 0);
      const dt = Math.max(8, t - prev.t) / 1000;
      if (dt > 0.2) return blow(x, y, x, y, 0, 0);
      blow(prev.x, prev.y, x, y, (x - prev.x) / dt, (y - prev.y) / dt);
    };

    const onLeave = () => (pointer = null);

    img.decode().then(layout, layout);
    const ro = new ResizeObserver(layout);
    ro.observe(host);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={ref} className="holiday-snowcap" aria-hidden="true" />;
}
