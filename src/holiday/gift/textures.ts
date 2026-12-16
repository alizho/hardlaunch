import * as THREE from "three";

const BLUE = "#00afff";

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

/** Blue wrapping paper: the brand sky with a fine riso dot screen. */
export function paperTexture() {
  const [el, ctx] = canvas(512, 512);
  const gradient = ctx.createLinearGradient(0, 0, 512, 512);
  gradient.addColorStop(0, "#47a6f7");
  gradient.addColorStop(1, "#5db2f9");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
  for (let y = 0; y < 512; y += 8) {
    for (let x = (y / 8) % 2 ? 4 : 0; x < 512; x += 8) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return colorTexture(el, true);
}

/** Inside of the box: paper white. */
export function innerTexture() {
  const [el, ctx] = canvas(64, 64);
  ctx.fillStyle = "#fafff6";
  ctx.fillRect(0, 0, 64, 64);
  return colorTexture(el);
}

/** One tile of silver ribbon with client logos, repeating along its length. */
export const RIBBON_TILE_LOGOS = 6;

export function ribbonTexture(logos: string[], offset = 0) {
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
      if (img) drawContained(ctx, img, i * cell + 26, 26, 76);
    }
    texture.needsUpdate = true;
  });
  return texture;
}

/** A soft white folded tee with the HL mark printed in brand blue. */
export function teeTexture(markSrc: string) {
  const [el, ctx] = canvas(512, 512);
  ctx.fillStyle = "#fbfdff";
  ctx.fillRect(0, 0, 512, 512);
  const texture = colorTexture(el);

  loadImage(markSrc, 440).then((img) => {
    if (!img) return;
    // The mark ships white; tint it blue on its own canvas first.
    const [tint, tctx] = canvas(440, 209);
    tctx.drawImage(img, 0, 0, 440, 209);
    tctx.globalCompositeOperation = "source-in";
    tctx.fillStyle = BLUE;
    tctx.fillRect(0, 0, 440, 209);
    ctx.drawImage(tint, 156, 220, 200, 95);
    texture.needsUpdate = true;
  });
  return texture;
}

/** Square sprite textures for the icons that burst out. */
export function iconTextures(sources: string[]) {
  return sources.map((src) => {
    const [el, ctx] = canvas(256, 256);
    const texture = colorTexture(el);
    loadImage(src, 256).then((img) => {
      if (!img) return;
      drawContained(ctx, img, 16, 16, 224);
      texture.needsUpdate = true;
    });
    return texture;
  });
}
