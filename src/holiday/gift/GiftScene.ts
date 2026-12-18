import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { paperMaterial, satinMaterial, SUN } from "./materials";
import { Ribbon } from "./ribbon";
import { paperTexture, ribbonTexture } from "./textures";

/*
 * The screen is the top of the present. The camera looks straight down on the
 * wrapping paper, which fills the view exactly. Two silver ribbons cross it
 * and tie in a bow. Pull a tail: the loops draw in through the knot until the
 * bow comes undone. Then the loose ribbons slide off the edges, and the paper
 * opens in four flaps that fold up over the screen edges, which shows the page
 * below.
 *
 * The ribbons that you can touch (the tails and the bands) are Verlet chains.
 * The loops are shaped by hand, so they always look like a neat bow.
 *
 * World axes: x is screen right, -z is screen up, +y points at the viewer.
 */

const VIEW_H = 10; // world units the screen shows from top to bottom
const FOV = 26;
const GRAVITY = -9;
const STEP = 1 / 120;
// The most the untie can advance each second, so a fast yank still reads as a slide.
const UNTIE_RATE = 2.2;
const UP = new THREE.Vector3(0, 1, 0);

// After the bow comes undone, in seconds.
const BANDS_START = 0.04;
const BANDS_TIME = 0.62;
const FLAPS_START = 0.5;
const FLAP_TIME = 1.0;
const FLAP_STAGGER = 0.09;

type Callbacks = {
  onReady: () => void;
  onUntie: () => void;
  onOpen: () => void;
  onFade: () => void;
  onDone: () => void;
};

type Layout = {
  vw: number;
  vh: number;
  /** Ribbon width. */
  rw: number;
  /** Where the ribbons cross, on the paper. */
  cross: THREE.Vector3;
};

type Grab = { ribbon: Ribbon; index: number; offset: THREE.Vector3; target: THREE.Vector3 };

type Flap = { pivot: THREE.Group; axis: THREE.Vector3; delay: number };

type Loop = { ribbon: Ribbon; out: THREE.Vector3; length: number; width: number };

type Band = {
  ribbon: Ribbon;
  ends: { pin: THREE.Vector3; rest: THREE.Vector3 }[];
  middle: { index: number; pin: THREE.Vector3; rest: THREE.Vector3 };
  along: THREE.Vector3;
  span: number;
};

function layout(aspect: number): Layout {
  const vh = VIEW_H;
  const vw = VIEW_H * aspect;
  const portrait = aspect < 0.8;
  // The same crossing as the brand frame: right of center, high up.
  const cx = portrait ? 0.62 : 0.67;
  const cy = portrait ? 0.36 : 0.31;
  return {
    vw,
    vh,
    // On a tall phone screen, a ribbon of a width-based size looks thin.
    rw: 0.068 * Math.max(Math.min(vw, vh), 0.62 * vh),
    cross: new THREE.Vector3((cx - 0.5) * vw, 0, (cy - 0.5) * vh),
  };
}

function disposeTree(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      const uniforms = (material as THREE.ShaderMaterial).uniforms ?? {};
      for (const { value } of Object.values(uniforms)) if (value instanceof THREE.Texture) textures.add(value);
      const map = (material as THREE.MeshStandardMaterial).map;
      if (map && map.image instanceof HTMLCanvasElement && map.image.height > 64) textures.add(map);
      material.dispose();
    }
  });
  for (const texture of textures) texture.dispose();
}

const easeIn = (t: number) => t * t;
const easeOut = (t: number, power = 2.4) => 1 - Math.pow(1 - t, power);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export class GiftScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 3.6);
  private readonly sky = new THREE.HemisphereLight(0xf4f8ff, 0x4f8fd6, 0.12);
  private environment: THREE.Texture | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private root = new THREE.Group();
  private L: Layout = layout(1);
  private frame = 0;
  private last = 0;
  private accumulator = 0;
  private disposed = false;
  private readied = false;
  private resizeTimer = 0;
  private time = 0;

  // Paper and ribbons.
  private flaps: Flap[] = [];
  private shadowPlane!: THREE.Mesh;
  private bands: Band[] = [];

  // The bow.
  private loops: Loop[] = [];
  private tails: Ribbon[] = [];
  private tailBase: number[] = [];
  private tailFloor = 0;
  private bandFloor = 0;
  private handles: THREE.Mesh[] = [];
  private knot!: Ribbon;
  private readonly knotRest = new THREE.Vector3();
  private readonly knotPin = new THREE.Vector3();
  private knotTilt = -0.4;

  // Interaction and story.
  private grab: Grab | null = null;
  private autoPull: { from: THREE.Vector3; to: THREE.Vector3; start: number; duration: number } | null = null;
  private pullToUntie = 1;
  private progress = 0; // 0 = tied, 1 = the bow comes undone
  private untiedAt = -1;
  private readonly pullDirection = new THREE.Vector3(0.8, 0, 0.6);
  private touched = false;
  private nextTug = 2.4;
  private readonly fired = new Set<string>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly logos: string[],
    private readonly callbacks: Callbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // The satin is lit by the scene; the paper shader keeps its exact colours.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;

    // A soft room to reflect, so the satin has something to shine with.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentRotation.set(0.4, 0.6, 0);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 5;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.01;
    this.scene.add(this.sun, this.sun.target, this.sky);

    this.build();
    window.addEventListener("resize", this.resize);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    this.frame = requestAnimationFrame(this.loop);
  }

  /* ---------- Build ---------- */

  /** Lays the present out for the current screen size. */
  private build() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.fitCamera(width / height);
    this.L = layout(width / height);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.progress = 0;
    this.pullToUntie = 3.2 * this.L.rw;
    this.bandFloor = 0.012;
    this.tailFloor = 0.03;

    const { rw, cross } = this.L;
    this.sun.position.copy(cross).addScaledVector(SUN, 14);
    this.sun.target.position.copy(cross);
    const reach = 9 * rw;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 40 });
    this.sun.shadow.camera.updateProjectionMatrix();

    this.buildPaper();
    this.buildBands();
    this.buildBow();
    this.settle();
  }

  private teardown() {
    this.scene.remove(this.root);
    for (const r of this.allRibbons()) r.dispose();
    disposeTree(this.root);
    this.flaps = [];
    this.bands = [];
    this.loops = [];
    this.tails = [];
    this.handles = [];
  }

  private allRibbons() {
    const knot = this.knot ? [this.knot] : [];
    return [...this.bands.map((b) => b.ribbon), ...this.loops.map((l) => l.ribbon), ...this.tails, ...knot];
  }

  private fitCamera(aspect: number) {
    const distance = VIEW_H / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.aspect = aspect;
    this.camera.position.set(0, distance, 0);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Four flaps of paper, split where the ribbons cross, each hinged on a screen edge. */
  private buildPaper() {
    const { vw, vh, cross } = this.L;
    const bleed = 0.4;
    const material = paperMaterial(paperTexture(vw / vh));

    const x0 = -vw / 2 - bleed;
    const x2 = vw / 2 + bleed;
    const z0 = -vh / 2 - bleed;
    const z2 = vh / 2 + bleed;
    // A pinwheel: each flap folds over a different edge.
    const specs = [
      { x: [x0, cross.x], z: [z0, cross.z], edge: "top" },
      { x: [cross.x, x2], z: [z0, cross.z], edge: "right" },
      { x: [cross.x, x2], z: [cross.z, z2], edge: "bottom" },
      { x: [x0, cross.x], z: [cross.z, z2], edge: "left" },
    ] as const;

    specs.forEach((spec, i) => {
      const w = spec.x[1] - spec.x[0];
      const d = spec.z[1] - spec.z[0];
      const center = new THREE.Vector3((spec.x[0] + spec.x[1]) / 2, 0, (spec.z[0] + spec.z[1]) / 2);
      const hinge = center.clone();
      if (spec.edge === "top") hinge.z = spec.z[0];
      if (spec.edge === "bottom") hinge.z = spec.z[1];
      if (spec.edge === "left") hinge.x = spec.x[0];
      if (spec.edge === "right") hinge.x = spec.x[1];

      const geometry = new THREE.PlaneGeometry(w, d, 1, 1);
      geometry.rotateX(-Math.PI / 2);
      // Map the one paper texture across all four flaps, so the gradient is whole.
      const position = geometry.getAttribute("position");
      const uv = geometry.getAttribute("uv");
      for (let k = 0; k < uv.count; k++) {
        const x = position.getX(k) + center.x;
        const z = position.getZ(k) + center.z;
        uv.setXY(k, (x + vw / 2) / vw, 1 - (z + vh / 2) / vh);
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(center).sub(hinge);
      const pivot = new THREE.Group();
      pivot.position.copy(hinge);
      pivot.add(mesh);
      this.root.add(pivot);

      // Turning about this axis lifts the free edge of the flap toward the viewer.
      const arm = center.clone().sub(hinge).normalize();
      const axis = new THREE.Vector3().crossVectors(arm, UP).normalize();
      this.flaps.push({ pivot, axis, delay: i * FLAP_STAGGER });
    });

    this.shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(vw + 2, vh + 2).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: 0x00365e, opacity: 0.26 }),
    );
    this.shadowPlane.position.y = 0.002;
    this.shadowPlane.receiveShadow = true;
    this.root.add(this.shadowPlane);
  }

  /** The two ribbons around the present, edge to edge. */
  private buildBands() {
    const { vw, vh, rw, cross } = this.L;
    const make = (from: THREE.Vector3, to: THREE.Vector3, hint: THREE.Vector3, offset: number, turn: boolean): Band => {
      const n = Math.max(24, Math.round(from.distanceTo(to) / (rw * 0.5)));
      const points = Array.from({ length: n }, (_, i) => from.clone().lerp(to, i / (n - 1)));
      const ribbon = new Ribbon(points, {
        width: rw,
        widthHint: hint,
        material: satinMaterial(ribbonTexture(this.logos, offset, turn)),
        bendStiffness: 0.25,
        gravityScale: 1,
        cols: 5,
        contact: 0.32,
      });
      ribbon.bendRest.fill(ribbon.segment * 2);
      ribbon.mesh.castShadow = false;
      this.root.add(ribbon.contact!);
      // Held at the screen edges (where it wraps round the sides) and under the knot.
      const ends = [0, n - 1].map((i) => {
        const pin = ribbon.point(i);
        ribbon.pins.set(i, pin);
        return { pin, rest: pin.clone() };
      });
      const index = ribbon.nearest(cross);
      const pin = ribbon.point(index);
      ribbon.pins.set(index, pin);
      this.root.add(ribbon.mesh);
      return {
        ribbon,
        ends,
        middle: { index, pin, rest: pin.clone() },
        along: to.clone().sub(from).normalize(),
        span: from.distanceTo(to),
      };
    };
    // The hints keep the logos upright on both.
    this.bands = [
      make(new THREE.Vector3(-vw / 2 - 0.5, 0.012, cross.z), new THREE.Vector3(vw / 2 + 0.5, 0.012, cross.z), new THREE.Vector3(0, 0, -1), 0, false),
      make(new THREE.Vector3(cross.x, 0.018, -vh / 2 - 0.5), new THREE.Vector3(cross.x, 0.018, vh / 2 + 0.5), new THREE.Vector3(1, 0, 0), 3, true),
    ];
  }

  private buildBow() {
    const { rw, cross } = this.L;
    const K = this.knotRest.copy(cross).setY(rw * 0.5);
    this.knotPin.copy(K);

    const loop = (out: THREE.Vector3, length: number, width: number): Loop => {
      const n = 120;
      const points = Array.from({ length: n }, () => K.clone());
      const ribbon = new Ribbon(points, {
        width: rw,
        widthHint: UP,
        material: satinMaterial(),
        bendStiffness: 0,
        gravityScale: 0,
        cols: 11,
      });
      ribbon.sides = new Float32Array(n * 3);
      ribbon.widths = new Float32Array(n);
      ribbon.pleats = new Float32Array(n);
      ribbon.cup = 0.13;
      this.root.add(ribbon.mesh);
      return { ribbon, out: out.clone().normalize(), length, width };
    };

    const tail = (direction: THREE.Vector3, length: number) => {
      const dir = direction.clone().normalize();
      const n = 30;
      const points = Array.from({ length: n }, (_, i) => {
        const p = K.clone().addScaledVector(dir, (i / (n - 1)) * length);
        p.y = Math.max(this.tailFloor, K.y - i * rw * 0.12);
        return p;
      });
      const ribbon = new Ribbon(points, {
        width: rw,
        widthHint: new THREE.Vector3().crossVectors(UP, dir),
        material: satinMaterial(),
        bendStiffness: 0.15,
        gravityScale: 1,
        cols: 7,
        contact: 0.34,
      });
      ribbon.cut = 0.42;
      ribbon.cup = 0.03;
      // A tail lies face up wherever it is dragged, and folds softly where it bunches.
      ribbon.flat = true;
      ribbon.smooth = 2;
      // Gathered where it comes out of the knot, then open and flat.
      ribbon.widths = new Float32Array(n).map((_, i) => 0.62 + 0.38 * Math.min(1, i / 5));
      ribbon.pleats = new Float32Array(n).map((_, i) => 0.06 * Math.max(0, 1 - i / 5));
      ribbon.pins.set(0, this.knotPin);
      ribbon.bendRest.fill(ribbon.segment * 2);
      return ribbon;
    };

    // The shape of the brand frame: one loop to the left, one up to the right,
    // and two tails down to the lower left and the lower right.
    this.loops = [
      loop(new THREE.Vector3(-1, 0, 0.04), 3.1 * rw, 1.2 * rw),
      loop(new THREE.Vector3(0.62, 0, -0.78), 3.2 * rw, 1.25 * rw),
    ];
    this.tails = [tail(new THREE.Vector3(-0.5, 0, 0.86), 4.0 * rw), tail(new THREE.Vector3(0.86, 0, 0.5), 4.2 * rw)];
    this.tailBase = this.tails.map((r) => r.segment);
    for (const r of this.tails) this.root.add(r.mesh, r.contact!);
    this.shapeLoops(1);

    // The knot: a short piece of ribbon wrapped tight round the middle of the
    // bow, gathered into folds by the loops under it.
    const kn = 28;
    this.knot = new Ribbon(
      Array.from({ length: kn }, (_, i) => K.clone().setX(K.x + i * 0.01)),
      { width: rw * 1.02, widthHint: UP, material: satinMaterial(), bendStiffness: 0, gravityScale: 0, cols: 15 },
    );
    this.knot.sides = new Float32Array(kn * 3);
    this.knot.widths = new Float32Array(kn).map((_, i) => 1 + 0.22 * ((i / (kn - 1)) * 2 - 1) ** 2);
    this.knot.pleats = new Float32Array(kn).fill(0.045);
    this.knot.cup = -0.1;
    this.placeKnot(0);
    this.root.add(this.knot.mesh);

    // Invisible, generous grab areas at the tail ends: easy to catch on touch.
    this.handles = this.tails.map((_, i) => {
      const handle = new THREE.Mesh(new THREE.SphereGeometry(1.3 * rw, 8, 8), new THREE.MeshBasicMaterial({ visible: false }));
      handle.userData.tail = i;
      this.root.add(handle);
      return handle;
    });
  }

  /** Puts the knot on its pin. `gone` 0 is the full knot, 1 is drawn away. */
  private placeKnot(gone: number) {
    const { rw } = this.L;
    const knot = this.knot;
    const scale = Math.max(1 - gone, 0.001);
    // The wrap runs over the top, round an axis through the two loops.
    const axis = new THREE.Vector3(Math.sin(this.knotTilt), 0, Math.cos(this.knotTilt));
    const across = new THREE.Vector3().crossVectors(UP, axis);
    const center = this.knotPin.clone();
    center.y -= 0.24 * rw;
    const radius = 0.6 * rw * scale;
    const arc = 1.3;
    const p = new THREE.Vector3();
    for (let i = 0; i < knot.count; i++) {
      const a = ((i / (knot.count - 1)) * 2 - 1) * arc;
      // A little flatter on top than a round tube: pulled tight over the loops.
      p.copy(center)
        .addScaledVector(across, Math.sin(a) * radius * 1.08)
        .addScaledVector(UP, Math.cos(a) * radius * 0.86);
      p.toArray(knot.pos, i * 3);
      p.toArray(knot.prev, i * 3);
      axis.toArray(knot.sides!, i * 3);
    }
    knot.mesh.scale.setScalar(1);
    knot.mesh.visible = scale > 0.02;
  }

  /**
   * Lays each loop out as a teardrop: narrow at the knot, round at the far
   * end, with a hole in the middle. The ribbon banks down at its outer edge,
   * as a puffed satin loop does. `scale` 1 is a full loop, 0 is drawn in.
   */
  private shapeLoops(scale: number) {
    const { rw } = this.L;
    const K = this.knotPin;
    const p = new THREE.Vector3();
    const outward = new THREE.Vector3();
    const center = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (const { ribbon, out, length, width } of this.loops) {
      const across = new THREE.Vector3().crossVectors(UP, out);
      const L = length * scale;
      const W = width * Math.max(scale, 0.35);
      center.copy(K).addScaledVector(out, L * 0.55);
      for (let i = 0; i < ribbon.count; i++) {
        const theta = (i / (ribbon.count - 1)) * Math.PI * 2;
        const along = (1 - Math.cos(theta)) / 2;
        const lateral = Math.sin(theta) * (0.22 + 0.78 * along);
        p.copy(K)
          .addScaledVector(out, L * along)
          .addScaledVector(across, W * lateral);
        // High at the knot, lower toward the round end.
        p.y = K.y * (1 - 0.55 * along) + 0.1 * rw * Math.abs(Math.sin(theta)) * scale;
        p.toArray(ribbon.pos, i * 3);
        p.toArray(ribbon.prev, i * 3);

        outward.subVectors(p, center).setY(0);
        if (outward.lengthSq() < 1e-8) outward.copy(out);
        outward.normalize();
        side.copy(outward).multiplyScalar(Math.cos(0.55)).addScaledVector(UP, -Math.sin(0.55));
        side.toArray(ribbon.sides!, i * 3);
        // Gathered into folds where it goes into the knot, open and full round the end.
        const open = THREE.MathUtils.smoothstep(along, 0.02, 0.4);
        ribbon.widths![i] = 0.5 + 0.5 * open;
        ribbon.pleats![i] = 0.075 * (1 - open);
      }
      ribbon.mesh.visible = scale > 0.02;
    }
  }

  /** Runs the ribbons on their own for a moment so the tails lie down on the paper. */
  private settle() {
    for (let i = 0; i < 300; i++) this.stepRibbons();
    this.updateRibbonMeshes();
  }

  /* ---------- Simulation ---------- */

  private stepRibbons() {
    for (const r of this.tails) {
      r.integrate(STEP, GRAVITY, 0.986);
      for (let k = 0; k < 8; k++) {
        r.constrain();
        r.collide([], this.tailFloor, 0.6);
      }
    }
    for (const { ribbon } of this.bands) {
      ribbon.integrate(STEP, GRAVITY, 0.99);
      for (let k = 0; k < 6; k++) {
        ribbon.constrain();
        ribbon.collide([], this.bandFloor, 0.6);
      }
    }
  }

  private updateRibbonMeshes() {
    for (const r of this.allRibbons()) r.updateMesh();
    this.tails.forEach((r, i) => r.point(r.count - 1, this.handles[i].position));
  }

  /** How far the tail is pulled draws ribbon through the knot. */
  private feedKnot() {
    if (!this.grab || this.untiedAt >= 0) return;
    const { ribbon, index } = this.grab;
    const tailIndex = this.tails.indexOf(ribbon);
    if (tailIndex < 0) return;

    const held = ribbon.point(index);
    const reach = Math.hypot(held.x - this.knotRest.x, held.z - this.knotRest.z);
    const stretch = reach - index * ribbon.segment;
    if (stretch > 0) this.pullDirection.subVectors(held, this.knotRest).setY(0).normalize();

    // Ribbon drawn through the knot: how far the hand is past the tail's own length.
    const drawn = (reach - index * this.tailBase[tailIndex]) / this.pullToUntie;
    if (drawn > this.progress) this.progress = Math.min(1, drawn, this.progress + UNTIE_RATE * STEP);

    // The pulled tail gets longer by what the loops lose.
    ribbon.segment = this.tailBase[tailIndex] + (this.progress * this.pullToUntie) / Math.max(1, index);
    ribbon.bendScale = ribbon.segment / this.tailBase[tailIndex];

    // Tension: the knot, and the ribbons under it, give toward the pull.
    const { rw } = this.L;
    const tension = Math.min(1, Math.max(0, stretch) / rw);
    const shift = this.pullDirection.clone().multiplyScalar(tension * 0.45 * rw);
    this.knotPin.copy(this.knotRest).add(shift);
    this.knotPin.y += tension * 0.15 * rw;
    this.knotTilt = -0.4 + tension * 0.2 * Math.sign(this.pullDirection.x || 1);
    for (const { middle } of this.bands) middle.pin.copy(middle.rest).add(shift);

    if (this.progress >= 1) this.untie();
  }

  private untie() {
    if (this.untiedAt >= 0) return;
    this.untiedAt = this.time;
    this.progress = 1;
    this.callbacks.onUntie();

    // The ribbon slips out of the hand as the knot gives.
    if (this.grab) {
      this.grab.ribbon.pins.delete(this.grab.index);
      this.grab = null;
      document.documentElement.classList.remove("is-grabbing");
    }
    this.autoPull = null;

    // Each loose tail now hangs from its own band, and goes where the band goes.
    this.tails.forEach((tail, i) => {
      const band = this.bands[i];
      tail.pins.set(0, band.ribbon.point(band.middle.index));
      tail.bendStiffness = 0.2;
    });
    for (const band of this.bands) {
      band.ribbon.pins.delete(band.middle.index);
      band.ribbon.bendStiffness = 0.12;
      // Out along its length, toward the side the bow was pulled.
      const sign = Math.sign(band.along.dot(this.pullDirection)) || 1;
      band.along.multiplyScalar(sign);
    }
  }

  /** Everything after the bow lets go, on a timeline from that moment. */
  private unwrapStory() {
    if (this.untiedAt < 0) return;
    const t = this.time - this.untiedAt;
    const once = (key: string, at: number, run: () => void) => {
      if (t >= at && !this.fired.has(key)) {
        this.fired.add(key);
        run();
      }
    };

    // The loops draw in through the knot, and the knot falls open.
    const gone = clamp01(t / 0.2);
    this.shapeLoops((1 - this.progress * 0.85) * (1 - easeIn(gone)));
    this.placeKnot(easeIn(gone));
    this.knot.mesh.visible = gone < 1;

    // The bands slide out over the edges, the tails with them.
    const slide = easeIn(clamp01((t - BANDS_START) / BANDS_TIME));
    const { rw } = this.L;
    for (const band of this.bands) {
      const distance = slide * (band.span + 12 * rw);
      const lift = Math.min(1, slide * 4) * 0.25 * rw;
      for (const end of band.ends) end.pin.copy(end.rest).addScaledVector(band.along, distance).setY(end.rest.y + lift);
    }
    this.tails.forEach((tail, i) => {
      const band = this.bands[i];
      band.ribbon.point(band.middle.index, tail.pins.get(0)!);
    });

    once("paper", FLAPS_START, () => {
      this.shadowPlane.visible = false;
      for (const r of this.allRibbons()) if (r.contact) r.contact.visible = false;
      // Nothing holds the ribbons up now: they go with the paper.
      this.tailFloor = this.bandFloor = -Infinity;
    });
    for (const flap of this.flaps) {
      const u = clamp01((t - FLAPS_START - flap.delay) / FLAP_TIME);
      // A quick pop as the tension lets go, then a long, slow fold.
      const angle = 1.95 * easeOut(u);
      flap.pivot.quaternion.setFromAxisAngle(flap.axis, angle);
      flap.pivot.visible = u < 1;
    }
    once("open", FLAPS_START + 0.05, () => this.callbacks.onOpen());
    once("fade", FLAPS_START + 0.75, () => this.callbacks.onFade());
    once("done", FLAPS_START + FLAP_TIME + FLAP_STAGGER * 3 + 0.1, () => this.callbacks.onDone());
  }

  /* ---------- Frame ---------- */

  private loop = (now: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    const dt = this.last ? Math.min((now - this.last) / 1000, 1 / 20) : 1 / 60;
    this.last = now;
    this.time += dt;

    this.drivePull();
    this.tug();
    this.accumulator += dt;
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      this.feedKnot();
      this.stepRibbons();
    }
    if (this.untiedAt < 0) {
      this.shapeLoops(1 - this.progress * 0.85);
      this.placeKnot(0);
    }
    this.unwrapStory();
    this.updateRibbonMeshes();
    this.renderer.render(this.scene, this.camera);
    if (!this.readied) {
      this.readied = true;
      this.callbacks.onReady();
    }
  };

  /** Until someone touches it, a tail end lifts a little now and then. */
  private tug() {
    if (this.touched || this.untiedAt >= 0 || this.time < this.nextTug) return;
    this.nextTug = this.time + 3.4;
    // The left tail: the one with the "Pull me" tag.
    const tail = this.tails[0];
    const lift = 0.035 * this.L.rw;
    for (let i = tail.count - 8; i < tail.count; i++) tail.prev[i * 3 + 1] -= lift * ((i - tail.count + 9) / 8);
  }

  /* ---------- Input ---------- */

  private setPointer(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private hitBow() {
    if (this.untiedAt >= 0) return null;
    const targets = [...this.tails.map((t) => t.mesh), ...this.handles, ...this.loops.map((l) => l.ribbon.mesh), this.knot.mesh];
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    if (!hit) return null;
    const handle = hit.object.userData.tail as number | undefined;
    const tail = this.tails.find((t) => t.mesh === hit.object);
    if (handle !== undefined) return { ribbon: this.tails[handle], index: this.tails[handle].count - 1, point: hit.point };
    if (tail) return { ribbon: tail, index: tail.nearest(hit.point), point: hit.point };
    // A loop or the knot: take hold of the nearer tail's end.
    const ribbon = this.tails[hit.point.x < this.knotRest.x ? 0 : 1];
    return { ribbon, index: ribbon.count - 1, point: hit.point };
  }

  private startGrab(ribbon: Ribbon, index: number, at: THREE.Vector3) {
    const particle = ribbon.point(index);
    const target = particle.clone();
    this.grab = { ribbon, index, offset: particle.sub(at).setY(0), target };
    ribbon.pins.set(index, target);
    this.touched = true;
  }

  private endGrab() {
    if (!this.grab) return;
    const grab = this.grab;
    // Past halfway, the knot is too loose to hold: let go and it slips undone.
    if (this.untiedAt < 0 && this.progress >= 0.5) this.untie();
    grab.ribbon.pins.delete(grab.index);
    this.grab = null;
  }

  /** The held point follows the hand, lifted a little off the paper. */
  private moveGrab(world: THREE.Vector3) {
    if (!this.grab) return;
    const { rw, vw, vh } = this.L;
    const target = world.clone().add(this.grab.offset);
    target.y = rw * 0.9;
    const reach = target.clone().sub(this.knotRest);
    const limit = Math.max(vw, vh);
    if (reach.length() > limit) target.copy(this.knotRest).add(reach.setLength(limit));
    this.grab.target.copy(target);
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.autoPull) return;
    this.setPointer(e);
    const hit = this.hitBow();
    if (!hit) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.startGrab(hit.ribbon, hit.index, hit.point);
    document.documentElement.classList.add("is-grabbing");
  };

  private onPointerMove = (e: PointerEvent) => {
    this.setPointer(e);
    if (this.grab && !this.autoPull) {
      const world = new THREE.Vector3();
      const plane = new THREE.Plane(UP, -this.L.rw * 0.9);
      if (this.raycaster.ray.intersectPlane(plane, world)) this.moveGrab(world);
      return;
    }
    this.canvas.dataset.grab = this.hitBow() ? "true" : "false";
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.autoPull) return;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    document.documentElement.classList.remove("is-grabbing");
    this.endGrab();
  };

  /** For the keyboard: a hand pulls the left tail for you. */
  pull() {
    if (this.untiedAt >= 0 || this.autoPull) return;
    const tail = this.tails[0];
    const index = tail.count - 1;
    const from = tail.point(index);
    this.startGrab(tail, index, from);
    const along = from.clone().sub(this.knotRest).setY(0).normalize();
    const to = from.clone().addScaledVector(along, this.pullToUntie * 1.6);
    this.autoPull = { from, to, start: this.time, duration: 1.1 };
  }

  private drivePull() {
    const pull = this.autoPull;
    if (!pull) return;
    const t = Math.min(1, (this.time - pull.start) / pull.duration);
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    this.moveGrab(pull.from.clone().lerp(pull.to, eased));
    if (t >= 1) {
      this.autoPull = null;
      this.endGrab();
    }
  }

  /** Where a tail end shows on screen, in CSS pixels. For tests. */
  tailScreenPoint(tail = 1) {
    const ribbon = this.tails[tail];
    const p = ribbon.point(ribbon.count - 2).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  /**
   * For the "Pull me" tag: where the left tail ends on screen, in CSS pixels,
   * and the screen direction away from the knot. Null when the tag must go.
   */
  pullCue() {
    if (this.touched || this.untiedAt >= 0 || !this.tails[0]) return null;
    const rect = this.canvas.getBoundingClientRect();
    const screen = (v: THREE.Vector3) => {
      const p = v.clone().project(this.camera);
      return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
    };
    const ribbon = this.tails[0];
    const end = screen(ribbon.point(ribbon.count - 1));
    const knot = screen(this.knotRest);
    const dx = end.x - knot.x;
    const dy = end.y - knot.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: end.x, y: end.y, dx: dx / len, dy: dy / len };
  }

  get state() {
    return { time: this.time, progress: this.progress, untied: this.untiedAt >= 0, fired: [...this.fired] };
  }

  /* ---------- Lifecycle ---------- */

  private resize = () => {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.fitCamera(width / height);
    // While it is still wrapped, lay the paper out again for the new shape.
    if (this.untiedAt >= 0 || this.grab) return;
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      if (this.disposed || this.untiedAt >= 0 || this.grab) return;
      this.teardown();
      this.build();
    }, 150);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.resizeTimer);
    window.removeEventListener("resize", this.resize);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    document.documentElement.classList.remove("is-grabbing");
    this.teardown();
    this.environment?.dispose();
    this.renderer.dispose();
  }
}

export function supportsWebGL() {
  try {
    const el = document.createElement("canvas");
    return Boolean(el.getContext("webgl2") || el.getContext("webgl"));
  } catch {
    return false;
  }
}
