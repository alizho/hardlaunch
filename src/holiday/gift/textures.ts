import * as THREE from "three";

function canvas(width: number, height: number) {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  return [el, el.getContext("2d")!] as const;
}

function loadImage(src: string, size: number) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image(size, size);
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function colorTexture(el: HTMLCanvasElement, repeat = false) {
  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

// Draws an image inside a square cell, keeping its aspect ratio.
function drawContained(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number) {
  const w = img.naturalWidth || size;
  const h = img.naturalHeight || size;
  const scale = size / Math.max(w, h);
  ctx.drawImage(img, x + (size - w * scale) / 2, y + (size - h * scale) / 2, w * scale, h * scale);
}

/**
 * Blue wrapping paper that fills the screen: the same radial gradient as the
 * CSS behind it, so the scene and the page join without a seam.
 */
export function paperTexture(aspect: number) {
  const w = aspect >= 1 ? 1024 : Math.round(1024 * aspect);
  const h = aspect >= 1 ? Math.round(1024 / aspect) : 1024;
  const [el, ctx] = canvas(w, h);
  ctx.fillStyle = "#c4e3fd";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w * 0.48, h * 0.52);
  ctx.scale(w * 0.7, h * 0.62);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, "#5eacf8");
  gradient.addColorStop(0.38, "#79b9f9");
  gradient.addColorStop(0.72, "#9ccdfb");
  gradient.addColorStop(1, "#c4e3fd");
  ctx.fillStyle = gradient;
  ctx.fillRect(-2, -2, 4, 4);
  ctx.restore();
  return colorTexture(el);
}

/** One tile of silver ribbon with client logos, repeating along its length. */
export const RIBBON_TILE_LOGOS = 6;

/** `turn` draws the logos a quarter turn back, for a ribbon that runs down the screen. */
export function ribbonTexture(logos: string[], offset = 0, turn = false) {
  const cell = 128;
  const [el, ctx] = canvas(cell * RIBBON_TILE_LOGOS, cell);
  // Shade across the width only, so tiles join without a seam.
  const gradient = ctx.createLinearGradient(0, 0, 0, cell);
  gradient.addColorStop(0, "#d6d2d4");
  gradient.addColorStop(0.18, "#f7f2f4");
  gradient.addColorStop(0.55, "#ebe7e9");
  gradient.addColorStop(1, "#c9c6c8");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, el.width, cell);
  const texture = colorTexture(el, true);

  Promise.all(logos.map((src) => loadImage(src, 96))).then((images) => {
    ctx.globalAlpha = 0.9;
    for (let i = 0; i < RIBBON_TILE_LOGOS; i++) {
      const img = images[(i + offset) % images.length];
      if (!img) continue;
      if (!turn) {
        drawContained(ctx, img, i * cell + 26, 26, 76);
        continue;
      }
      ctx.save();
      ctx.translate(i * cell + cell / 2, cell / 2);
      ctx.rotate(-Math.PI / 2);
      drawContained(ctx, img, -38, -38, 76);
      ctx.restore();
    }
    texture.needsUpdate = true;
  });
  return texture;
}
