import { type RefObject, useEffect, useRef } from "react";
import { getRiso, subscribeRiso } from "../lib/riso";

// The clouds are soft, so they're drawn at half size and stretched by the browser.
const RESOLUTION = 0.5;
// Halftone dots are crisp, so with the riso look on the canvas is drawn at the
// screen's own pixel density, up to this.
const RISO_RESOLUTION = 2;
// How fast the clouds drift and churn. 1 is a gentle but visible drift.
const SPEED = 2;
// With `light` (the footer), how bright the shafts of light under the clouds get at their brightest.
const RAYS = 0.6;
// The front cloud bank (`front`, the "media" layout's bottom edge) is printed
// more heavily than the sky: FRONT_INK is how fully it turns into dots (the
// sky uses the riso panel's halftone, 0.55), FRONT_CRISP how much sharper
// its dots are, and FRONT_SPREAD how much bigger they print (ink gain).
const FRONT_INK = 1;
const FRONT_CRISP = 0.75;
const FRONT_SPREAD = 1;
// How fast the front bank churns and drifts, relative to the sky, and how far
// (as a share of its depth) each of its layers rises and falls.
const FRONT_SPEED = 3.5;
const FRONT_SWELL = 0.1;
// With `markSrc` (the footer's HL), the mark is drawn into the clouds as a cloud
// of its own: rasterized this wide, blurred by this much, with this much clear
// room around it for the blur and the wisps to spread into (all in texture px).
// The look matches the HL cloud that ends the launch reel (hl-brand's
// lib/reel.ts), scaled to this texture's width.
const MARK_WIDTH = 384;
const MARK_BLUR = 9;
const MARK_PAD = 48;
// How far the wisps stream off the mark to the left, as a share of its box's width.
const MARK_TRAIL = 0.22;

const VERTEX = `
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

// White haze over a transparent canvas. The clouds fill the canvas from uTop
// (a fraction of its height) down: clear along their top edge, solid white along
// the bottom. Normally the canvas starts below the tagline and uTop is 0. With
// the riso look on, it covers the whole hero and the haze is printed as a
// halftone screen: blue dots that shrink to nothing as the sky turns white.
const FRAGMENT = `
precision highp float;
const float FRONT_INK = ${FRONT_INK.toFixed(3)};
const float FRONT_CRISP = ${FRONT_CRISP.toFixed(3)};
const float FRONT_SPREAD = ${FRONT_SPREAD.toFixed(3)};
const float FRONT_SPEED = ${FRONT_SPEED.toFixed(3)};
const float FRONT_SWELL = ${FRONT_SWELL.toFixed(3)};
uniform float uRays;
uniform sampler2D uMarkTex;
uniform vec4 uMark; // the mark texture's box: left, top, width, height, as fractions of the canvas
uniform float uMarkOn;
const float MARK_TRAIL = ${MARK_TRAIL.toFixed(3)};
uniform vec2 uSize;
uniform float uTime;
uniform float uTop;
uniform float uPx; // canvas pixels per CSS pixel
uniform float uHalftone;
uniform float uCell;
uniform float uAngle;
uniform float uSoft;
uniform float uDensity;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.0;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

// How solid the haze is at height v, given the noise n there.
float haze(float v, float n) {
  // The noise lifts and lowers the cloud top, and fades out toward the bottom,
  // where the canvas has to end up solid white.
  float density = v * 1.2 + n * 1.5 * (1.0 - v);
  float alpha = smoothstep(0.08, 1.0, density);
  // Nothing at the very top, so the clouds' edge never shows.
  alpha *= smoothstep(0.0, 0.22, v);
  return clamp(max(alpha, smoothstep(0.82, 0.98, v)), 0.0, 1.0);
}

#ifdef LIGHT
// The site's accent pink (#FF98EC) and lime (#E6FF83). Light split into these
// two and white adds back up to white, so a fringe only shows where the three
// don't line up.
const vec3 PINK = vec3(1.0, 0.596, 0.925);
const vec3 LIME = vec3(0.902, 1.0, 0.514);
const vec3 SPLIT = PINK + LIME + 1.0;
vec3 disperse(float pink, float white, float lime) {
  return (PINK * pink + white + LIME * lime) / SPLIT;
}

// One set of light shafts, fanning down from the point "from" (in the same units as "at").
// Each set has its own beam width ("freq", beams per radian), slides across at
// its own speed and direction ("slide"), sways on its own period ("sway"), and
// ripples at its own pace, so the sets drift past one another instead of moving
// as one. Returns premultiplied light: each beam leans pink or lime and splits
// into both at its edges.
vec3 shafts(vec2 at, vec2 from, float freq, float slide, float sway, float seed, float t) {
  vec2 d = at - from;
  float a = atan(d.x, d.y) + 0.06 * sin(t * sway + seed);
  float x = a * freq + t * slide + seed * 13.0;
  float y = t * 0.45 + seed * 7.0;
  // Dispersion: the pink and lime copies sit a little to either side.
  float spread = 0.09;
  float core = smoothstep(0.56, 0.8, noise(vec2(x, y)));
  float pink = smoothstep(0.56, 0.8, noise(vec2(x + spread, y)));
  float lime = smoothstep(0.56, 0.8, noise(vec2(x - spread, y)));
  vec3 accent = mix(PINK, LIME, smoothstep(0.3, 0.7, noise(vec2(x * 0.35 + 3.0, y * 0.7))));
  vec3 beam = mix(disperse(pink, core, lime), accent * core, 0.75);
  // Light running down the beams.
  return beam * (0.82 + 0.18 * sin(length(d) * 3.0 - t * (6.0 + seed * 4.0)));
}
#endif

void main() {
  // v runs from 0 at the top of the clouds to 1 at the bottom of the canvas.
  float span = 1.0 - uTop;
  float v = (1.0 - gl_FragCoord.y / uSize.y - uTop) / span;
  float t = uTime * 0.07;
  vec4 color = vec4(0.0);
  if (v > 0.0) {
    // Sized by the clouds' height, so they keep their shape at any width.
    vec2 p = vec2(gl_FragCoord.x / (uSize.y * span), v);
#ifdef FRONT
    // This canvas is much shorter than the hero's clouds; scaled so its
    // billows come out the same size on screen.
    p *= 0.42;
#endif

    // Wide, flat billows that drift sideways while slowly changing shape.
    vec2 q = p * vec2(0.42, 0.95) + vec2(t * 0.6, 0.0);
    vec2 warp = vec2(fbm(q + vec2(0.0, t * 0.5)), fbm(q + vec2(5.2, 1.3) - vec2(0.0, t * 0.4)));
    float billow = fbm(q + 1.6 * warp + vec2(-t * 0.3, t * 0.2));
    // A finer layer drifting the other way gives the top edge some life.
    float wisp = fbm(p * vec2(1.0, 2.1) + vec2(-t * 1.1, t * 0.3) + warp);
    float n = mix(billow, wisp, 0.3) - 0.5;

#ifdef FRONT
    // In front of the cards: three banks, each starting lower and printing
    // more solidly than the one behind it, so a card dragged down passes
    // through faint wisps first, then thicker cloud, then solid white. Each
    // has its own noise, drifting at its own pace.
    float alpha = 0.0;
    // Faster than the sky, so the motion reads at a glance.
    float tf = t * FRONT_SPEED;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      // Each bank drifts the other way from the one behind it, so they slide
      // past each other, and slowly rises and falls on its own beat.
      float dir = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
      float swell = FRONT_SWELL * sin(tf * (1.3 + k * 0.4) + k * 2.1);
      float start = clamp(k * 0.2 + swell, 0.0, 0.6); // where this bank begins, down the canvas
      float strength = 0.35 + k * 0.325;    // 0.35, 0.675, 1.0
      float vi = (v - start) / (1.0 - start);
      if (vi <= 0.0) continue;
      vec2 qi = p * vec2(0.42, 0.95) + vec2(dir * tf * (0.5 + k * 0.25) + k * 7.3, k * 3.1);
      vec2 wi = vec2(fbm(qi + vec2(0.0, tf * 0.5)), fbm(qi + vec2(5.2, 1.3) - vec2(0.0, tf * 0.4)));
      float bi = fbm(qi + 1.6 * wi + vec2(-tf * 0.3, tf * 0.2));
      float si = fbm(p * vec2(1.0, 2.1) + vec2(-dir * tf * (1.1 + k * 0.3), tf * 0.3) + wi + k * 11.0);
      float ni = mix(bi, si, 0.3) - 0.5;
      alpha = 1.0 - (1.0 - alpha) * (1.0 - haze(vi, ni) * strength);
    }
#else
    float alpha = haze(v, n);
#endif
#ifdef LIGHT
    // Chromatic aberration: the pink and lime parts of the haze sit a little
    // above and below the white, so its soft edge splits into faint color.
    // None where the haze turns solid, so it meets the page's white exactly.
    float shift = 0.07 * (1.0 - smoothstep(0.55, 0.8, v));
    float pink = haze(v + shift, n);
    float lime = haze(v - shift, n);
    color.rgb = disperse(pink, alpha, lime);
    color.a = max(max(color.r, color.g), color.b);
#else
    color = vec4(alpha);
#endif
  }

#ifdef LIGHT
  // Light shafts coming down out of the clouds, in units of the clouds'
  // height, measured from the top of the canvas as it appears (the footer
  // flips the canvas, so that's gl_FragCoord.y = 0). Three sets of different
  // widths fan from different points high above and drift independently: the
  // wide ones slide left with the clouds, the middle ones a little faster, and
  // the thin ones against them. They reach all the way down the footer.
  float scale = uSize.y * span;
  vec2 at = gl_FragCoord.xy / scale;
  float w = uSize.x / scale;
  float down = gl_FragCoord.y / uSize.y; // 0 at the top, 1 at the bottom
  float reach = smoothstep(0.0, 0.2, down) * (1.0 - 0.65 * smoothstep(0.35, 1.0, down));
  vec3 ray = shafts(at, vec2(0.38 * w, -1.8), 5.0, 0.9, 1.7, 0.0, t)
    + 0.8 * shafts(at, vec2(0.62 * w, -1.4), 8.0, 1.6, 2.9, 1.0, t)
    + 0.6 * shafts(at, vec2(0.5 * w, -1.1), 12.0, -1.2, 4.3, 2.0, t);
  ray = min(ray, vec3(1.0)) * reach * uRays;
  vec4 light = vec4(ray, max(max(ray.r, ray.g), ray.b));
  // Behind the clouds' white, over the clear sky.
  color += light * (1.0 - color.a);

  // The HL mark as a cloud: its blurred shape, gently warped and bobbing, with
  // a billowy edge that churns, in front of the rays. It's just short of
  // solid, so the riso screen prints faint dots over it too, thickening into
  // the sky around its edge.
  if (uMarkOn > 0.0) {
    vec2 uv = (vec2(gl_FragCoord.x / uSize.x, down) - uMark.xy) / uMark.zw;
    if (uv.x > -0.02 - MARK_TRAIL && uv.x < 1.02 && uv.y > -0.04 && uv.y < 1.04) {
      // Square units across the mark, so the noise isn't stretched.
      float aspect = (uMark.z * uSize.x) / (uMark.w * uSize.y);
      vec2 m = uv * vec2(aspect, 1.0);
      // The edge churns a little faster than the sky drifts, so it visibly lives.
      float te = uTime * 0.16;
      vec2 wq = m * 2.6 + vec2(te * 0.5, -te * 0.3);
      vec2 warp = vec2(noise(wq), noise(wq + vec2(5.2, 1.3))) - 0.5;
      vec2 bob = vec2(0.004 * sin(t * 0.9), 0.012 * sin(t * 1.3 + 0.8));
      vec2 at = uv + warp * vec2(0.045 / aspect, 0.02) + bob;
      float tex = texture2D(uMarkTex, at).a;

      // Noise eats into the edge so the outline goes billowy, while the
      // letters' cores stay solid enough to read.
      float edge = fbm(m * 5.0 + vec2(-te * 1.1, te * 0.5)) - 0.5;
      float rim = 1.0 - smoothstep(0.55, 0.95, tex);
      float near = smoothstep(0.0, 0.2, tex);
      float body = tex + edge * 0.65 * (0.25 + rim) * near;

      // Faint wisps streaming off it downwind, to the left.
      float wisp = 0.0;
      for (int i = 1; i <= 6; i++) {
        float k = float(i) / 6.0;
        vec2 off = vec2(k * MARK_TRAIL, 0.01 * k * sin(t * 0.7 + k * 3.0));
        float a = texture2D(uMarkTex, at + off).a;
        float n = fbm(vec2(m.x * 0.5 + t * 0.8, m.y * 1.5 + k * 4.0));
        wisp = max(wisp, a * smoothstep(0.3 + 0.2 * k, 0.75, n) * (1.0 - k * 0.6));
      }
      body = max(body, wisp * 0.1);

      float fence = smoothstep(-0.02 - MARK_TRAIL, 0.06 - MARK_TRAIL, uv.x)
        * (1.0 - smoothstep(0.94, 1.02, uv.x))
        * smoothstep(-0.04, 0.04, uv.y)
        * (1.0 - smoothstep(0.96, 1.04, uv.y));
      // Just short of solid, so the riso screen prints faint dots over it too.
      float shape = smoothstep(0.02, 0.95, body) * 0.93 * fence;
      color = vec4(vec3(shape), shape) + color * (1.0 - shape);
    }
  }
#endif

  // A little grain hides banding in the long, soft fades.
  color += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0 * step(0.002, color.a);
  color = clamp(color, 0.0, 1.0);

#ifdef FRONT
  if (uHalftone > 0.0) {
    // Printed the other way round from the sky: the cloud's white is the ink,
    // in dots that grow with it, and between them the card shows through.
    float s = sin(uAngle);
    float c = cos(uAngle);
    vec2 cell = mat2(c, -s, s, c) * (gl_FragCoord.xy / uPx) / uCell;
    float dist = length(fract(cell) - 0.5);
    float edge = 0.75 / (uCell * uPx) + uSoft * 0.25 * (1.0 - FRONT_CRISP);
    // Ink gain: dots print fatter than the cloud's coverage, so they read solid.
    float cover = pow(color.a, FRONT_SPREAD);
    float radius = mix(-edge, 0.7071 + edge, sqrt(cover));
    float ink = 1.0 - smoothstep(radius - edge, radius + edge, dist);
    color = mix(color, vec4(ink), FRONT_INK);
  }
  gl_FragColor = color; // premultiplied
  return;
#endif
  if (uHalftone > 0.0) {
    // How much blue ink this spot gets. Each cell of the rotated grid holds one
    // ink dot, sized so that full ink closes the gaps between dots completely.
    float ink = (1.0 - color.a) * uDensity;
    float s = sin(uAngle);
    float c = cos(uAngle);
    vec2 cell = mat2(c, -s, s, c) * (gl_FragCoord.xy / uPx) / uCell;
    float dist = length(fract(cell) - 0.5);
    float edge = 0.75 / (uCell * uPx) + uSoft * 0.25;
    float radius = mix(-edge, 0.7071 + edge, sqrt(ink));
    float paper = smoothstep(radius - edge, radius + edge, dist);
    // The paper between the dots takes on the light's color (white, apart from
    // the footer's violet and mint).
    vec3 tint = color.a > 0.004 ? color.rgb / color.a : vec3(1.0);
    color = mix(color, vec4(tint * paper, paper), uHalftone);
  }
  gl_FragColor = color; // premultiplied
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.warn(gl.getShaderInfoLog(shader));
  return null;
}

// Builds the program and returns a function that draws one frame, or null if
// WebGL isn't available (the CSS gradient on .hero-white stays as the fallback).
// `light` builds the footer's version: chromatic fringes on the haze and shafts
// of light below it. Without it the program is the plain hero clouds.
function setup(canvas: HTMLCanvasElement, light: boolean, front: boolean) {
  const gl = canvas.getContext("webgl", { antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, (light ? "#define LIGHT\n" : "") + (front ? "#define FRONT\n" : "") + FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // One triangle that covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const size = uniform("uSize");
  const time = uniform("uTime");
  const top = uniform("uTop");
  const px = uniform("uPx");
  const halftone = uniform("uHalftone");
  const cell = uniform("uCell");
  const angle = uniform("uAngle");
  const soft = uniform("uSoft");
  const density = uniform("uDensity");
  const rays = uniform("uRays");
  const markOn = uniform("uMarkOn");
  const markBox = uniform("uMark");
  let markTexture: WebGLTexture | null = null;

  // Uploads the mark's rasterized image (see `rasterizeMark`).
  const setMark = (image: TexImageSource) => {
    markTexture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, markTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  };

  // `cloudTop` is where the clouds start, as a fraction of the canvas height.
  // `mark` is the mark texture's box (see `uMark`), or null to leave it out.
  const draw = (seconds: number, cloudTop: number, mark: readonly number[] | null = null) => {
    const riso = getRiso();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(time, seconds);
    gl.uniform1f(top, cloudTop);
    gl.uniform1f(px, canvas.width / Math.max(1, canvas.clientWidth));
    gl.uniform1f(halftone, riso.enabled ? riso.halftone : 0);
    gl.uniform1f(cell, riso.cell);
    gl.uniform1f(angle, (riso.angle * Math.PI) / 180);
    gl.uniform1f(soft, riso.softness);
    gl.uniform1f(density, riso.density);
    gl.uniform1f(rays, RAYS);
    gl.uniform1f(markOn, mark && markTexture ? 1 : 0);
    if (mark) gl.uniform4f(markBox, mark[0], mark[1], mark[2], mark[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  return { draw, setMark };
}

// Draws the mark's SVG into a small canvas, softly blurred, with clear room
// around it. Done once, when the browser is idle, since it's a few ms of work.
async function rasterizeMark(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const ratio = image.naturalHeight / Math.max(1, image.naturalWidth) || 317.331 / 669.631;
  const width = MARK_WIDTH;
  const height = Math.round(MARK_WIDTH * ratio);
  const raster = document.createElement("canvas");
  raster.width = width + MARK_PAD * 2;
  raster.height = height + MARK_PAD * 2;
  const ctx = raster.getContext("2d");
  if (!ctx) return null;
  // Where canvas filters aren't supported the bilinear stretch and the
  // shader's churning edge still soften it.
  ctx.filter = `blur(${MARK_BLUR}px)`;
  ctx.drawImage(image, MARK_PAD, MARK_PAD, width, height);
  return { raster, padX: MARK_PAD / width, padY: MARK_PAD / height };
}

type CloudsProps = {
  // The footer's version: chromatic fringes and shafts of light.
  light?: boolean;
  // With `light`, an image to draw into the clouds as a cloud, over the box of
  // `markBox`. The element's own image should hide while [data-mark] is set on
  // the layer.
  markSrc?: string;
  markBox?: RefObject<HTMLElement | null>;
  // A bank of cloud drawn in front of other content instead of behind it (the
  // "media" layout's bottom edge): clear where there's no cloud, even with the
  // riso look on, so it can't be seen over the white page. Placed by its CSS
  // class, given as `className`.
  front?: boolean;
  className?: string;
};

export function Clouds({ light = false, markSrc, markBox, front = false, className = "hero-white" }: CloudsProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const canvas = canvasRef.current;
    const topMark = topRef.current;
    if (!layer || !canvas || !topMark) return;

    let gl = setup(canvas, light, front);
    if (!gl) return;
    layer.dataset.shader = "";
    let markRaster: Awaited<ReturnType<typeof rasterizeMark>> = null;
    let markRect: number[] | null = null;
    const draw = (s: number, top: number) => gl?.draw(s, top, markRaster ? markRect : null);

    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Start partway in, so the first frame is already well mixed.
    let seconds = 40;
    let last = 0;
    let raf = 0;
    let visible = false;
    let cloudTop = 0;

    const frame = (now: number) => {
      // Long gaps (a hidden tab) shouldn't make the clouds jump.
      if (last) seconds += Math.min((now - last) / 1000, 0.1) * SPEED;
      last = now;
      draw(seconds, cloudTop);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (raf || reduced || !visible || !gl) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    // Also runs when the riso settings change, since they move and resize the canvas.
    const resize = () => {
      const resolution = getRiso().enabled ? Math.min(devicePixelRatio, RISO_RESOLUTION) : RESOLUTION;
      const width = Math.max(1, Math.round(canvas.clientWidth * resolution));
      const height = Math.max(1, Math.round(canvas.clientHeight * resolution));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      cloudTop = Math.max(0, (topMark.offsetTop - canvas.offsetTop) / Math.max(1, canvas.clientHeight));
      measureMark();
      // Resizing clears the canvas, so redraw now rather than a frame late.
      draw(seconds, cloudTop);
    };
    // Where the mark sits on the canvas. The page above can still be settling
    // when this first runs, so it's measured again whenever the footer comes
    // into view.
    const measureMark = () => {
      const box = markBox?.current;
      if (box && markRaster) {
        // The texture's box, as fractions of the canvas as it appears (its
        // bounding box is the same flipped or not).
        const c = canvas.getBoundingClientRect();
        const r = box.getBoundingClientRect();
        const w = r.width * (1 + markRaster.padX * 2);
        const h = r.height * (1 + markRaster.padY * 2);
        markRect = [
          (r.left - r.width * markRaster.padX - c.left) / Math.max(1, c.width),
          (r.top - r.height * markRaster.padY - c.top) / Math.max(1, c.height),
          w / Math.max(1, c.width),
          h / Math.max(1, c.height),
        ];
      }
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    if (markBox?.current) resizeObserver.observe(markBox.current);

    // The mark waits for an idle moment, so it never lands mid-intro.
    let cancelled = false;
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 200));
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
    const idleId =
      light && markSrc
        ? idle(() => {
            rasterizeMark(markSrc)
              .then((result) => {
                if (cancelled || !result || !gl) return;
                markRaster = result;
                gl.setMark(result.raster);
                layer.dataset.mark = "";
                resize();
              })
              .catch(() => {});
          })
        : 0;
    const unsubscribe = subscribeRiso(resize);

    // Only animate while the hero is on screen.
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        measureMark();
        draw(seconds, cloudTop);
        start();
      }
      else stop();
    });
    visibility.observe(layer);

    // If the browser drops the WebGL context, show the gradient until it's back.
    const onLost = (e: Event) => {
      e.preventDefault();
      stop();
      gl = null;
      delete layer.dataset.shader;
      delete layer.dataset.mark;
    };
    const onRestored = () => {
      gl = setup(canvas, light, front);
      if (!gl) return;
      layer.dataset.shader = "";
      if (markRaster) {
        gl.setMark(markRaster.raster);
        layer.dataset.mark = "";
      }
      draw(seconds, cloudTop);
      start();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    return () => {
      cancelled = true;
      if (idleId) cancelIdle(idleId);
      stop();
      unsubscribe();
      resizeObserver.disconnect();
      visibility.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      delete layer.dataset.shader;
      delete layer.dataset.mark;
    };
  }, [light, markSrc, markBox, front]);

  return (
    <div className={className} ref={layerRef} aria-hidden="true">
      <div className={front ? "front-clouds-top" : "hero-clouds-top"} ref={topRef} />
      <canvas className={front ? "front-clouds-canvas" : "hero-clouds"} ref={canvasRef} />
    </div>
  );
}
