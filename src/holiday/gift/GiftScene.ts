import * as CANNON from "cannon-es";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Ribbon } from "./ribbon";
import { paperTexture, ribbonTexture } from "./textures";

/*
 * The screen is the top of the present. The camera looks straight down on the
 * wrapping paper, which fills the view exactly. Two ribbons cross it and tie
 * in a 3D bow. Pull a tail: the loops draw through the knot until the bow
 * unties, the ribbons fly off, and the paper folds open in four flaps on
 * hinges at the screen edges, which shows the page below.
 *
 * World axes: x is screen right, -z is screen up, +y points at the viewer.
 */

const VIEW_H = 10; // world units the screen shows from top to bottom
const FOV = 26;
const GRAVITY = -16;
const STEP = 1 / 120;
// The most the untie can advance each second, so a fast yank still reads as a slide.
const UNTIE_RATE = 2.2;
const UP = new THREE.Vector3(0, 1, 0);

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

type Flap = {
  mesh: THREE.Object3D;
  body: CANNON.Body;
  hinge: CANNON.HingeConstraint | null;
  spin: THREE.Vector3;
  arm: THREE.Vector3;
  delay: number;
  open: boolean;
};

const v3 = (v: THREE.Vector3) => new CANNON.Vec3(v.x, v.y, v.z);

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
    rw: 0.065 * Math.min(vw, vh),
    cross: new THREE.Vector3((cx - 0.5) * vw, 0, (cy - 0.5) * vh),
  };
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}

export class GiftScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1.7);
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private world = new CANNON.World();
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
  private bands: Ribbon[] = [];
  private readonly bandPins: { pin: THREE.Vector3; rest: THREE.Vector3 }[] = [];

  // The bow.
  private loops: Ribbon[] = [];
  private loopShapes: Float32Array[] = [];
  private loopBase: number[] = [];
  private tails: Ribbon[] = [];
  private tailBase: number[] = [];
  private tailFloor = 0;
  private bandFloor = 0;
  private handles: THREE.Mesh[] = [];
  private knot!: THREE.Mesh;
  private readonly knotRest = new THREE.Vector3();
  private readonly knotPin = new THREE.Vector3();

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
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.6;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9fd0ff, 0.5));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 5;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target);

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

    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, GRAVITY, 0) });
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.progress = 0;
    this.pullToUntie = 3.2 * this.L.rw;
    this.bandFloor = 0.012;
    this.tailFloor = 0.03;

    const { rw, cross } = this.L;
    this.sun.position.set(cross.x - 4 * rw, 14, cross.z - 6 * rw);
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
    disposeTree(this.root);
    this.flaps = [];
    this.bands = [];
    this.bandPins.length = 0;
    this.loops = [];
    this.tails = [];
    this.handles = [];
  }

  private fitCamera(aspect: number) {
    const distance = VIEW_H / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.aspect = aspect;
    this.camera.position.set(0, distance, 0);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  private ribbonMaterial(offset = 0, turn = false) {
    return new THREE.MeshPhysicalMaterial({
      map: ribbonTexture(this.logos, offset, turn),
      color: 0xe2dfe1,
      metalness: 0.3,
      roughness: 0.32,
      clearcoat: 0.6,
      clearcoatRoughness: 0.25,
      side: THREE.DoubleSide,
    });
  }

  /** Four flaps of paper, split where the ribbons cross, each hinged on a screen edge. */
  private buildPaper() {
    const { vw, vh, cross } = this.L;
    const bleed = 0.4;
    const front = new THREE.MeshBasicMaterial({ map: paperTexture(vw / vh), toneMapped: false });
    const back = new THREE.MeshStandardMaterial({ color: 0xf2f8ff, roughness: 0.95, side: THREE.BackSide });
    const anchor = new CANNON.Body({ type: CANNON.Body.STATIC });
    this.world.addBody(anchor);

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
      const axis = new THREE.Vector3();
      if (spec.edge === "top") (hinge.z = spec.z[0]), axis.set(1, 0, 0);
      if (spec.edge === "bottom") (hinge.z = spec.z[1]), axis.set(1, 0, 0);
      if (spec.edge === "left") (hinge.x = spec.x[0]), axis.set(0, 0, 1);
      if (spec.edge === "right") (hinge.x = spec.x[1]), axis.set(0, 0, 1);

      const geometry = new THREE.PlaneGeometry(w, d);
      geometry.rotateX(-Math.PI / 2);
      // Map the one paper texture across all four flaps, so the gradient is whole.
      const position = geometry.getAttribute("position");
      const uv = geometry.getAttribute("uv");
      for (let k = 0; k < uv.count; k++) {
        const x = position.getX(k) + center.x;
        const z = position.getZ(k) + center.z;
        uv.setXY(k, (x + vw / 2) / vw, 1 - (z + vh / 2) / vh);
      }
      const mesh = new THREE.Group();
      mesh.add(new THREE.Mesh(geometry, front), new THREE.Mesh(geometry, back));
      mesh.position.copy(center);
      this.root.add(mesh);

      const body = new CANNON.Body({
        type: CANNON.Body.STATIC,
        shape: new CANNON.Box(new CANNON.Vec3(w / 2, 0.01, d / 2)),
        position: v3(center),
        collisionFilterGroup: 0,
        collisionFilterMask: 0,
        linearDamping: 0.05,
        angularDamping: 0.05,
      });
      this.world.addBody(body);
      const constraint = new CANNON.HingeConstraint(anchor, body, {
        pivotA: v3(hinge),
        axisA: v3(axis),
        pivotB: v3(hinge.clone().sub(center)),
        axisB: v3(axis),
      });
      this.world.addConstraint(constraint);

      // Enough swing to carry the flap past upright, so it folds over its edge.
      const arm = center.clone().sub(hinge);
      const length = arm.length() * 2;
      const spin = new THREE.Vector3()
        .crossVectors(arm.clone().normalize(), UP)
        .multiplyScalar(Math.sqrt((3 * -GRAVITY) / length) * 1.35);
      this.flaps.push({ mesh, body, hinge: constraint, spin, arm, delay: i * 0.07, open: false });
    });

    this.shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(vw + 2, vh + 2).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: 0x00365e, opacity: 0.24 }),
    );
    this.shadowPlane.position.y = 0.002;
    this.shadowPlane.receiveShadow = true;
    this.root.add(this.shadowPlane);
  }

  /** The two ribbons around the present, edge to edge. */
  private buildBands() {
    const { vw, vh, rw, cross } = this.L;
    const make = (from: THREE.Vector3, to: THREE.Vector3, hint: THREE.Vector3, offset: number, turn: boolean) => {
      const n = Math.max(16, Math.round(from.distanceTo(to) / (rw * 0.7)));
      const points = Array.from({ length: n }, (_, i) => from.clone().lerp(to, i / (n - 1)));
      const ribbon = new Ribbon(points, {
        width: rw,
        widthHint: hint,
        material: this.ribbonMaterial(offset, turn),
        bendStiffness: 0.25,
        gravityScale: 1,
      });
      ribbon.bendRest.fill(ribbon.segment * 2);
      // Held at the screen edges (where it wraps round the sides) and under the knot.
      ribbon.pins.set(0, points[0].clone());
      ribbon.pins.set(n - 1, points[n - 1].clone());
      const middle = ribbon.nearest(cross);
      const pin = ribbon.point(middle);
      ribbon.pins.set(middle, pin);
      this.bandPins.push({ pin, rest: pin.clone() });
      ribbon.mesh.castShadow = false;
      this.root.add(ribbon.mesh);
      return ribbon;
    };
    // The hints keep the logos upright on both.
    this.bands = [
      make(new THREE.Vector3(-vw / 2 - 0.5, 0.012, cross.z), new THREE.Vector3(vw / 2 + 0.5, 0.012, cross.z), new THREE.Vector3(0, 0, -1), 0, false),
      make(new THREE.Vector3(cross.x, 0.018, -vh / 2 - 0.5), new THREE.Vector3(cross.x, 0.018, vh / 2 + 0.5), new THREE.Vector3(1, 0, 0), 3, true),
    ];
  }

  private buildBow() {
    const { rw, cross } = this.L;
    const K = this.knotRest.copy(cross).setY(rw * 0.45);
    this.knotPin.copy(K);

    const loop = (out: THREE.Vector3, length: number, puff: number, offset: number) => {
      const flat = out.clone().normalize();
      const u = flat.clone().addScaledVector(UP, 0.3).normalize();
      const side = new THREE.Vector3().crossVectors(UP, flat).normalize();
      // Tilted between upright and flat, so the hole in the loop shows from above.
      const w = UP.clone().multiplyScalar(0.75).addScaledVector(side, 0.65);
      w.addScaledVector(u, -w.dot(u)).normalize();
      const n = 22;
      const points = Array.from({ length: n }, (_, i) => {
        const s = (i / (n - 1)) * Math.PI * 2;
        return K.clone()
          .addScaledVector(u, (length * (1 - Math.cos(s))) / 2)
          .addScaledVector(w, puff * Math.sin(s));
      });
      const ribbon = new Ribbon(points, {
        width: rw,
        widthHint: new THREE.Vector3().crossVectors(u, w),
        material: this.ribbonMaterial(offset),
        bendStiffness: 0.9,
        gravityScale: 0.1,
      });
      ribbon.pins.set(0, this.knotPin);
      ribbon.pins.set(n - 1, this.knotPin);
      return ribbon;
    };

    const tail = (direction: THREE.Vector3, length: number, offset: number) => {
      const dir = direction.clone().normalize();
      const n = 24;
      const points = Array.from({ length: n }, (_, i) => {
        const p = K.clone().addScaledVector(dir, (i / (n - 1)) * length);
        p.y = Math.max(this.tailFloor, K.y - i * rw * 0.12);
        return p;
      });
      const ribbon = new Ribbon(points, {
        width: rw,
        widthHint: new THREE.Vector3().crossVectors(UP, dir),
        material: this.ribbonMaterial(offset),
        bendStiffness: 0.15,
        gravityScale: 1,
      });
      ribbon.pins.set(0, this.knotPin);
      ribbon.bendRest.fill(ribbon.segment * 2);
      return ribbon;
    };

    this.loops = [
      loop(new THREE.Vector3(-0.97, 0, -0.25), 3.6 * rw, 1.15 * rw, 1),
      loop(new THREE.Vector3(0.75, 0, -0.66), 3.8 * rw, 1.15 * rw, 4),
    ];
    this.tails = [tail(new THREE.Vector3(-0.38, 0, 0.93), 4.2 * rw, 2), tail(new THREE.Vector3(0.82, 0, 0.57), 4.4 * rw, 5)];
    this.loopBase = this.loops.map((r) => r.segment);
    this.loopShapes = this.loops.map((r) => {
      const shape = r.pos.slice();
      for (let i = 0; i < shape.length; i += 3) {
        shape[i] -= K.x;
        shape[i + 1] -= K.y;
        shape[i + 2] -= K.z;
      }
      return shape;
    });
    this.tailBase = this.tails.map((r) => r.segment);
    for (const r of [...this.tails, ...this.loops]) this.root.add(r.mesh);

    const knotMaterial = new THREE.MeshPhysicalMaterial({ color: 0xeeeaec, metalness: 0.3, roughness: 0.3, clearcoat: 0.6 });
    this.knot = new THREE.Mesh(new RoundedBoxGeometry(1.0 * rw, 0.55 * rw, 1.3 * rw, 3, 0.18 * rw), knotMaterial);
    this.knot.position.copy(K);
    this.knot.rotation.y = 0.45;
    this.knot.castShadow = true;
    this.root.add(this.knot);

    // Invisible, generous grab areas at the tail ends: easy to catch on touch.
    this.handles = this.tails.map((_, i) => {
      const handle = new THREE.Mesh(new THREE.SphereGeometry(1.3 * rw, 8, 8), new THREE.MeshBasicMaterial({ visible: false }));
      handle.userData.tail = i;
      this.root.add(handle);
      return handle;
    });
  }

  /** Runs the ribbons on their own for a moment so the tails lie down on the paper. */
  private settle() {
    for (let i = 0; i < 300; i++) this.stepRibbons();
    this.updateRibbonMeshes();
  }

  /* ---------- Simulation ---------- */

  private stepRibbons() {
    for (const r of this.tails) {
      r.integrate(STEP, GRAVITY * 0.55, 0.986);
      for (let k = 0; k < 8; k++) {
        r.constrain();
        r.collide([], this.tailFloor, 0.6);
      }
    }
    // Loose ribbons slide off the paper; tied ones grip it.
    const grip = this.untiedAt >= 0 ? 0.01 : 0.6;
    for (const r of this.bands) {
      r.integrate(STEP, GRAVITY * 0.55, 0.995);
      for (let k = 0; k < 6; k++) {
        r.constrain();
        r.collide([], this.bandFloor, grip);
      }
    }
    if (this.untiedAt >= 0) return;
    this.loops.forEach((r, n) => {
      r.integrate(STEP, GRAVITY * 0.55, 0.97);
      this.holdShape(r, this.loopShapes[n]);
      for (let k = 0; k < 6; k++) {
        r.constrain();
        r.collide([], this.tailFloor, 0.6);
      }
    });
  }

  /** Satin loops spring back to their shape; as the knot draws them in, they shrink. */
  private holdShape(r: Ribbon, shape: Float32Array) {
    const scale = 1 - this.progress * 0.88;
    const stiffness = 0.06 + 0.1 * (1 - this.progress);
    for (let i = 0; i < r.count; i++) {
      if (r.pins.has(i)) continue;
      const k = i * 3;
      r.pos[k] += (this.knotPin.x + shape[k] * scale - r.pos[k]) * stiffness;
      r.pos[k + 1] += (this.knotPin.y + shape[k + 1] * scale - r.pos[k + 1]) * stiffness;
      r.pos[k + 2] += (this.knotPin.z + shape[k + 2] * scale - r.pos[k + 2]) * stiffness;
    }
  }

  private updateRibbonMeshes() {
    for (const r of [...this.bands, ...this.loops, ...this.tails]) r.updateMesh();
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
    this.loops.forEach((loop, i) => {
      loop.segment = this.loopBase[i] * (1 - this.progress * 0.88);
      loop.bendScale = 1 - this.progress * 0.88;
    });

    // Tension: the knot, and the ribbons under it, give toward the pull.
    const { rw } = this.L;
    const tension = Math.min(1, Math.max(0, stretch) / rw);
    const shift = this.pullDirection.clone().multiplyScalar(tension * 0.5 * rw);
    this.knotPin.copy(this.knotRest).add(shift);
    this.knotPin.y += tension * 0.2 * rw;
    this.knot.position.copy(this.knotPin);
    this.knot.rotation.y = 0.45 + tension * 0.25 * Math.sign(this.pullDirection.x || 1);
    for (const { pin, rest } of this.bandPins) pin.copy(rest).add(shift);

    if (this.progress >= 1) this.untie();
  }

  private untie() {
    if (this.untiedAt >= 0) return;
    this.untiedAt = this.time;
    this.progress = 1;
    this.callbacks.onUntie();

    // The loops slip through the knot and are gone; the tails are loose.
    for (const loop of this.loops) loop.mesh.visible = false;
    this.knot.visible = false;
    for (const r of this.tails) {
      r.pins.delete(0);
      r.bendStiffness = 0.2;
    }
    const { rw } = this.L;
    const other = this.tails.find((r) => r !== this.grab?.ribbon);
    other?.push(this.pullDirection.clone().multiplyScalar(12 * rw).setY(5 * rw), STEP);

    // The ribbons round the present spring loose and are pulled out along their length.
    const { vw, vh } = this.L;
    this.bands.forEach((band, i) => {
      band.pins.clear();
      band.bendStiffness = 0.15;
      const along = i === 0 ? new THREE.Vector3(Math.sign(this.pullDirection.x) || 1, 0, 0) : new THREE.Vector3(0, 0, Math.sign(this.pullDirection.z) || 1);
      const throwAt = along.multiplyScalar((i === 0 ? vw : vh) * 1.3);
      throwAt.y = (3 + i * 2) * rw;
      band.push(throwAt, STEP);
    });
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

    once("paper", 0.3, () => {
      this.shadowPlane.visible = false;
      // Nothing holds the ribbons up now: they fall away with the paper.
      this.tailFloor = this.bandFloor = -Infinity;
    });
    for (const flap of this.flaps) {
      if (flap.open || t < 0.3 + flap.delay) continue;
      flap.open = true;
      flap.body.type = CANNON.Body.DYNAMIC;
      flap.body.mass = 1;
      flap.body.updateMassProperties();
      flap.body.angularVelocity.copy(v3(flap.spin));
      flap.body.velocity.copy(v3(new THREE.Vector3().crossVectors(flap.spin, flap.arm)));
      flap.body.wakeUp();
    }
    once("open", 0.4, () => this.callbacks.onOpen());
    once("fade", 1.7, () => this.callbacks.onFade());
    once("done", 2.6, () => this.callbacks.onDone());
  }

  /** Once a flap has folded well past upright, it tears off its edge and drops away. */
  private tearFlaps() {
    const up = new CANNON.Vec3();
    for (const flap of this.flaps) {
      if (!flap.open || !flap.hinge) continue;
      flap.body.quaternion.vmult(new CANNON.Vec3(0, 1, 0), up);
      if (up.y < -0.2) {
        this.world.removeConstraint(flap.hinge);
        flap.hinge = null;
      }
    }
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
    this.world.step(STEP, dt, 8);
    this.tearFlaps();
    this.unwrapStory();

    for (const { mesh, body } of this.flaps) {
      mesh.position.set(body.position.x, body.position.y, body.position.z);
      mesh.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    }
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
    const tail = this.tails[1];
    const lift = 0.035 * this.L.rw;
    for (let i = tail.count - 7; i < tail.count; i++) tail.prev[i * 3 + 1] -= lift * ((i - tail.count + 8) / 7);
  }

  /* ---------- Input ---------- */

  private setPointer(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private hitBow() {
    if (this.fired.has("paper")) return null;
    const tied = this.untiedAt < 0;
    const targets = [...this.tails.map((t) => t.mesh), ...this.handles, ...(tied ? [...this.loops.map((l) => l.mesh), this.knot] : [])];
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
    // Past halfway, the knot is too loose to hold: let go and it slips undone.
    if (this.untiedAt < 0 && this.progress >= 0.5) this.untie();
    this.grab.ribbon.pins.delete(this.grab.index);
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

  /** For the button and the keyboard: a hand pulls the right tail for you. */
  pull() {
    if (this.untiedAt >= 0 || this.autoPull) return;
    const tail = this.tails[1];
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
    if (t >= 1 || this.untiedAt >= 0) {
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
    this.scene.environment?.dispose();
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
