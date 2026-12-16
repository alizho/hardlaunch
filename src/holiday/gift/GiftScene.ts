import * as CANNON from "cannon-es";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Ribbon, collisionBox, type CollisionBox } from "./ribbon";
import { iconTextures, innerTexture, paperTexture, ribbonTexture, teeTexture } from "./textures";

// Sizes in scene units (about 20 cm each).
const W = 2; // box width and depth
const H = 1.3; // box height
const T = 0.05; // panel thickness
const LID = { w: 2.12, h: 0.36 };
const LID_TOP = H + 0.06;
const RIBBON_W = 0.26;
const KNOT = new THREE.Vector3(0, LID_TOP + 0.05, 0);

const GRAVITY = -16;
const STEP = 1 / 120;

// Collision groups for the rigid bodies.
const G_GROUND = 1;
const G_BOTTOM = 2;
const G_PANEL = 4;
const G_LID = 8;
const G_ITEM = 16;

// How far (scene units) the hand must pull past the tail's slack to draw the loops through the knot.
const PULL_TO_UNTIE = 0.85;
// The most the untie can advance each second, so a fast yank still reads as a slide.
const UNTIE_RATE = 2.2;

type Callbacks = {
  onReady: () => void;
  onUntie: () => void;
  onOpen: () => void;
  onFade: () => void;
  onDone: () => void;
};

type Grab = {
  ribbon: Ribbon;
  index: number;
  offset: THREE.Vector3;
  target: THREE.Vector3;
  plane: THREE.Plane;
};

type Piece = { mesh: THREE.Object3D; body: CANNON.Body };

const v3 = (v: THREE.Vector3) => new CANNON.Vec3(v.x, v.y, v.z);

function sync({ mesh, body }: Piece) {
  mesh.position.set(body.position.x, body.position.y, body.position.z);
  mesh.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
}

function makeDynamic(body: CANNON.Body, mass: number) {
  body.type = CANNON.Body.DYNAMIC;
  body.mass = mass;
  body.updateMassProperties();
  body.wakeUp();
}

/** Gives each face of a box UVs in scene units, so textures tile at one scale. */
function worldUVs(geometry: THREE.BufferGeometry, w: number, h: number, d: number, scale = 1) {
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  // Faces in BoxGeometry order: +x, -x, +y, -y, +z, -z. Each spans (u, v).
  const spans: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  const perFace = uv.count / 6;
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = spans[Math.floor(i / perFace)];
    uv.setXY(i, uv.getX(i) * su * scale, uv.getY(i) * sv * scale);
  }
}

/** A flat band of ribbon whose texture runs along `length`. */
function bandGeometry(length: number) {
  const geometry = new THREE.PlaneGeometry(length, RIBBON_W);
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * length) / (RIBBON_W * 6));
  return geometry;
}

export class GiftScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly world = new CANNON.World({ gravity: new CANNON.Vec3(0, GRAVITY, 0) });
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly lookAt = new THREE.Vector3(0, 0.8, 0);
  private cameraHome = new THREE.Vector3();
  private frame = 0;
  private last = 0;
  private accumulator = 0;
  private disposed = false;
  private readied = false;

  // Rigid parts.
  private lid!: Piece;
  private bands!: Piece;
  private bandsBody: CANNON.Body | null = null;
  private tee!: Piece;
  private panels: (Piece & { axis: CANNON.Vec3 })[] = [];
  private items: (Piece & { born: number })[] = [];
  private icons: THREE.Texture[] = [];

  // The bow.
  private loops: Ribbon[] = [];
  private tails: Ribbon[] = [];
  private knot!: THREE.Mesh;
  private handles: THREE.Mesh[] = [];
  private readonly knotPin = KNOT.clone();
  private loopBase: { segment: number }[] = [];
  /** Each loop's rest shape, relative to the knot. A soft spring pulls it back to it. */
  private loopShapes: Float32Array[] = [];
  private tailBase: number[] = [];
  private loopsLength = 0;
  private readonly lidBox: CollisionBox = collisionBox(new THREE.Vector3(LID.w / 2 + 0.012, LID.h / 2 + 0.012, LID.w / 2 + 0.012));
  private readonly baseBox: CollisionBox = collisionBox(new THREE.Vector3(W / 2 + 0.012, H / 2, W / 2 + 0.012));

  // Interaction and story.
  private grab: Grab | null = null;
  private autoPull: { from: THREE.Vector3; to: THREE.Vector3; start: number; duration: number } | null = null;
  private progress = 0; // 0 = tied, 1 = the bow comes undone
  private untiedAt = -1;
  private pullDirection = new THREE.Vector3(0.6, 0, 0.8);
  private touched = false;
  private nextTug = 2.4;
  private readonly fired = new Set<string>();
  private time = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly logos: string[],
    private readonly callbacks: Callbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.setupWorld();
    this.setupLights();
    this.buildBox();
    this.buildBow();
    this.settle();

    this.resize();
    window.addEventListener("resize", this.resize);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    this.frame = requestAnimationFrame(this.loop);
  }

  /* ---------- Setup ---------- */

  private setupWorld() {
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    this.world.defaultContactMaterial.friction = 0.45;
    this.world.defaultContactMaterial.restitution = 0.28;

    const ground = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Plane(),
      collisionFilterGroup: G_GROUND,
      collisionFilterMask: G_PANEL | G_LID | G_ITEM,
    });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(ground);
  }

  private setupLights() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight(0xe8f7ff, 0x2f8fdc, 0.45));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(3.5, 9, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -6;
    sun.shadow.camera.right = 6;
    sun.shadow.camera.top = 6;
    sun.shadow.camera.bottom = -6;
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.2, color: 0x004a7a }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  private ribbonMaterial(offset = 0) {
    return new THREE.MeshPhysicalMaterial({
      map: ribbonTexture(this.logos, offset),
      metalness: 0.35,
      roughness: 0.3,
      clearcoat: 0.6,
      clearcoatRoughness: 0.25,
      side: THREE.DoubleSide,
    });
  }

  private buildBox() {
    const paperMap = paperTexture();
    const paper = new THREE.MeshPhysicalMaterial({ map: paperMap, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.45 });
    const inner = new THREE.MeshStandardMaterial({ map: innerTexture(), roughness: 0.9 });
    const band = this.ribbonMaterial();

    // Bottom: fixed to the floor. The side panels hinge on its edges.
    const bottomBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Box(new CANNON.Vec3(W / 2, T / 2, W / 2)),
      position: new CANNON.Vec3(0, T / 2, 0),
      collisionFilterGroup: G_BOTTOM,
      collisionFilterMask: G_LID | G_ITEM,
    });
    this.world.addBody(bottomBody);
    const bottomGeometry = new THREE.BoxGeometry(W, T, W);
    worldUVs(bottomGeometry, W, T, W);
    const bottom = new THREE.Mesh(bottomGeometry, [paper, paper, inner, paper, paper, paper]);
    bottom.position.y = T / 2;
    bottom.receiveShadow = true;
    this.scene.add(bottom);

    for (let side = 0; side < 4; side++) {
      // 0 front (+z), 1 right (+x), 2 back (-z), 3 left (-x).
      const angle = (side * Math.PI) / 2;
      const turn = new CANNON.Quaternion().setFromEuler(0, angle, 0);
      const width = side % 2 ? W - 2 * T : W;
      const outward = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));

      const body = new CANNON.Body({
        type: CANNON.Body.STATIC,
        shape: new CANNON.Box(new CANNON.Vec3(width / 2, H / 2, T / 2)),
        position: v3(outward.clone().multiplyScalar(W / 2 - T / 2).setY(H / 2)),
        quaternion: turn,
        collisionFilterGroup: G_PANEL,
        collisionFilterMask: G_GROUND | G_LID | G_ITEM,
        angularDamping: 0.05,
      });
      this.world.addBody(body);

      const axis = turn.vmult(new CANNON.Vec3(1, 0, 0));
      this.world.addConstraint(
        new CANNON.HingeConstraint(bottomBody, body, {
          pivotA: v3(outward.clone().multiplyScalar(W / 2).setY(-T / 2)),
          axisA: axis,
          pivotB: new CANNON.Vec3(0, -H / 2, T / 2),
          axisB: new CANNON.Vec3(1, 0, 0),
        }),
      );

      const geometry = new THREE.BoxGeometry(width, H, T);
      worldUVs(geometry, width, H, T);
      const mesh = new THREE.Mesh(geometry, [paper, paper, paper, paper, paper, inner]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const strip = new THREE.Mesh(bandGeometry(H), band);
      strip.rotation.z = Math.PI / 2;
      strip.position.z = T / 2 + 0.004;
      strip.castShadow = true;
      mesh.add(strip);
      this.scene.add(mesh);
      const piece = { mesh, body, axis };
      sync(piece);
      this.panels.push(piece);
    }

    // Lid: a top plate and four skirts, sitting on the panels.
    const lidBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      position: new CANNON.Vec3(0, LID_TOP - LID.h / 2, 0),
      collisionFilterGroup: G_LID,
      collisionFilterMask: G_GROUND | G_PANEL | G_BOTTOM | G_ITEM,
      angularDamping: 0.15,
      linearDamping: 0.02,
    });
    const half = LID.w / 2;
    lidBody.addShape(new CANNON.Box(new CANNON.Vec3(half, 0.03, half)), new CANNON.Vec3(0, LID.h / 2 - 0.03, 0));
    lidBody.addShape(new CANNON.Box(new CANNON.Vec3(half, LID.h / 2, 0.02)), new CANNON.Vec3(0, 0, half - 0.02));
    lidBody.addShape(new CANNON.Box(new CANNON.Vec3(half, LID.h / 2, 0.02)), new CANNON.Vec3(0, 0, -half + 0.02));
    lidBody.addShape(new CANNON.Box(new CANNON.Vec3(0.02, LID.h / 2, half)), new CANNON.Vec3(half - 0.02, 0, 0));
    lidBody.addShape(new CANNON.Box(new CANNON.Vec3(0.02, LID.h / 2, half)), new CANNON.Vec3(-half + 0.02, 0, 0));
    this.world.addBody(lidBody);
    const lidGeometry = new THREE.BoxGeometry(LID.w, LID.h, LID.w);
    worldUVs(lidGeometry, LID.w, LID.h, LID.w);
    const lidMesh = new THREE.Mesh(lidGeometry, [paper, paper, paper, inner, paper, paper]);
    lidMesh.castShadow = true;
    lidMesh.receiveShadow = true;
    this.scene.add(lidMesh);
    this.lid = { mesh: lidMesh, body: lidBody };
    sync(this.lid);

    // The ribbon around the lid: a cross on top and four drops down the skirt.
    const bands = new THREE.Group();
    const lift = LID.h / 2 + 0.004;
    const across = new THREE.Mesh(bandGeometry(LID.w + 0.01), band);
    across.rotation.x = -Math.PI / 2;
    across.position.y = lift;
    const along = new THREE.Mesh(bandGeometry(LID.w + 0.01), band);
    along.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    along.position.y = lift + 0.003;
    bands.add(across, along);
    for (let side = 0; side < 4; side++) {
      const angle = (side * Math.PI) / 2;
      const drop = new THREE.Mesh(bandGeometry(LID.h + 0.01), band);
      drop.rotation.set(0, angle, Math.PI / 2);
      drop.position.set(Math.sin(angle) * (half + 0.004), 0, Math.cos(angle) * (half + 0.004));
      bands.add(drop);
    }
    bands.traverse((o) => (o.castShadow = true));
    this.scene.add(bands);
    this.bands = { mesh: bands, body: lidBody };
    sync(this.bands);

    // The merch inside: a folded tee.
    const white = new THREE.MeshPhysicalMaterial({ color: 0xfbfdff, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xdff3ff) });
    const printed = new THREE.MeshPhysicalMaterial({ map: teeTexture("/holiday/hl-mark.svg"), roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xdff3ff) });
    const teeMesh = new THREE.Mesh(new RoundedBoxGeometry(1.24, 0.24, 1, 4, 0.09), [white, white, printed, white, white, white]);
    teeMesh.castShadow = true;
    teeMesh.receiveShadow = true;
    this.scene.add(teeMesh);
    const teeBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Box(new CANNON.Vec3(0.62, 0.12, 0.5)),
      position: new CANNON.Vec3(0, T + 0.12, 0),
      collisionFilterGroup: G_ITEM,
      collisionFilterMask: G_GROUND | G_BOTTOM | G_PANEL | G_LID | G_ITEM,
      angularDamping: 0.3,
    });
    this.world.addBody(teeBody);
    this.tee = { mesh: teeMesh, body: teeBody };
    sync(this.tee);

    this.icons = iconTextures(["star", "heart", "sparkle", "globe", "chat"].map((n) => `/holiday/icons/${n}.svg`));
  }

  private buildBow() {
    const up = new THREE.Vector3(0, 1, 0);
    const toCamera = new THREE.Vector3(0, 0, 1);

    const loop = (out: THREE.Vector3, length: number, height: number, offset: number) => {
      const u = out.clone().normalize().addScaledVector(up, 0.55).normalize();
      const w = up.clone().multiplyScalar(0.55).addScaledVector(toCamera, 0.45);
      w.addScaledVector(u, -w.dot(u)).normalize();
      const points: THREE.Vector3[] = [];
      const n = 22;
      for (let i = 0; i < n; i++) {
        const s = i / (n - 1);
        points.push(
          KNOT.clone()
            .addScaledVector(u, (length * (1 - Math.cos(2 * Math.PI * s))) / 2)
            .addScaledVector(w, height * Math.sin(2 * Math.PI * s)),
        );
      }
      const ribbon = new Ribbon(points, {
        width: RIBBON_W,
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
      const points: THREE.Vector3[] = [];
      const n = 26;
      for (let i = 0; i < n; i++) {
        const p = KNOT.clone().addScaledVector(dir, (i / (n - 1)) * length);
        p.y = Math.max(LID_TOP + 0.02, KNOT.y - i * 0.01);
        points.push(p);
      }
      const ribbon = new Ribbon(points, {
        width: RIBBON_W,
        widthHint: new THREE.Vector3().crossVectors(up, dir),
        material: this.ribbonMaterial(offset),
        bendStiffness: 0.12,
        gravityScale: 1,
      });
      ribbon.pins.set(0, this.knotPin);
      // Satin lies straight when left alone; the drape comes from gravity.
      ribbon.bendRest.fill(ribbon.segment * 2);
      return ribbon;
    };

    this.loops = [loop(new THREE.Vector3(-1, 0, 0.15), 0.95, 0.3, 1), loop(new THREE.Vector3(0.75, 0, -0.65), 0.9, 0.3, 3)];
    this.tails = [tail(new THREE.Vector3(-0.55, 0, 1), 1.85, 2), tail(new THREE.Vector3(0.8, 0, 0.75), 1.95, 4)];
    this.loopBase = this.loops.map((r) => ({ segment: r.segment }));
    this.loopShapes = this.loops.map((r) => {
      const shape = r.pos.slice();
      for (let i = 0; i < r.count; i++) {
        shape[i * 3] -= KNOT.x;
        shape[i * 3 + 1] -= KNOT.y;
        shape[i * 3 + 2] -= KNOT.z;
      }
      return shape;
    });
    this.tailBase = this.tails.map((r) => r.segment);
    this.loopsLength = this.loops.reduce((sum, r) => sum + r.length, 0);
    for (const r of [...this.loops, ...this.tails]) this.scene.add(r.mesh);

    const knotMaterial = new THREE.MeshPhysicalMaterial({ color: 0xeeeaec, metalness: 0.35, roughness: 0.28, clearcoat: 0.6 });
    this.knot = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.18, 0.36, 3, 0.07), knotMaterial);
    this.knot.position.copy(KNOT);
    this.knot.rotation.y = -0.4;
    this.knot.castShadow = true;
    this.scene.add(this.knot);

    // Invisible, generous grab areas at the tail ends: easy to catch on touch.
    for (let i = 0; i < this.tails.length; i++) {
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ visible: false }));
      handle.userData.tail = i;
      this.handles.push(handle);
      this.scene.add(handle);
    }
  }

  /** Runs the ribbon on its own for a moment so the tails drape over the lid. */
  private settle() {
    this.updateColliders();
    for (let i = 0; i < 360; i++) this.stepRibbons();
    this.updateRibbonMeshes();
  }

  /* ---------- Simulation ---------- */

  private updateColliders() {
    const { body } = this.lid;
    this.lidBox.center.set(body.position.x, body.position.y, body.position.z);
    this.lidBox.rotation.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    this.lidBox.inverse.copy(this.lidBox.rotation).invert();
    this.baseBox.center.set(0, H / 2, 0);
  }

  private stepRibbons() {
    const boxes = this.fired.has("panels") ? [this.lidBox] : [this.lidBox, this.baseBox];
    for (const r of this.tails) {
      r.integrate(STEP, GRAVITY * 0.55, 0.986);
      for (let k = 0; k < 8; k++) {
        r.constrain();
        r.collide(boxes, 0.004, 0.5);
      }
    }
    if (this.untiedAt >= 0) return;
    this.loops.forEach((r, n) => {
      r.integrate(STEP, GRAVITY * 0.55, 0.97);
      this.holdShape(r, this.loopShapes[n]);
      for (let k = 0; k < 6; k++) r.constrain();
    });
  }

  /** Satin loops spring back to their shape; as the knot draws them in, they shrink. */
  private holdShape(r: Ribbon, shape: Float32Array) {
    const scale = 1 - this.progress * 0.88;
    const stiffness = 0.06 + 0.1 * (1 - this.progress);
    for (let i = 0; i < r.count; i++) {
      if (r.pins.has(i)) continue;
      const k = i * 3;
      const tx = this.knotPin.x + shape[k] * scale;
      const ty = this.knotPin.y + shape[k + 1] * scale;
      const tz = this.knotPin.z + shape[k + 2] * scale;
      r.pos[k] += (tx - r.pos[k]) * stiffness;
      r.pos[k + 1] += (ty - r.pos[k + 1]) * stiffness;
      r.pos[k + 2] += (tz - r.pos[k + 2]) * stiffness;
    }
  }

  private updateRibbonMeshes() {
    for (const r of [...this.loops, ...this.tails]) r.updateMesh();
    this.tails.forEach((r, i) => r.point(r.count - 1, this.handles[i].position));
  }

  /** How hard the tail is pulled draws ribbon through the knot. */
  private feedKnot() {
    if (!this.grab || this.untiedAt >= 0) return;
    const { ribbon, index } = this.grab;
    const tailIndex = this.tails.indexOf(ribbon);
    if (tailIndex < 0) return;

    const held = ribbon.point(index);
    const reach = held.distanceTo(KNOT);
    const stretch = reach - index * ribbon.segment;
    if (stretch > 0) this.pullDirection.subVectors(held, KNOT).setY(0).normalize();

    // Ribbon drawn through the knot: how far the hand is past the tail's own length.
    const drawn = (reach - index * this.tailBase[tailIndex]) / PULL_TO_UNTIE;
    if (drawn > this.progress) this.progress = Math.min(1, drawn, this.progress + UNTIE_RATE * STEP);

    // The pulled tail gets longer by what the loops lose.
    ribbon.segment = this.tailBase[tailIndex] + (this.progress * PULL_TO_UNTIE) / Math.max(1, index);
    ribbon.bendScale = ribbon.segment / this.tailBase[tailIndex];
    this.loops.forEach((loop, i) => {
      loop.segment = this.loopBase[i].segment * (1 - this.progress * 0.88);
      loop.bendScale = 1 - this.progress * 0.88;
    });

    // Tension: the knot and the lid lean toward the pull.
    const tension = Math.min(1, Math.max(0, stretch) * 2.5);
    this.knotPin.copy(KNOT).addScaledVector(this.pullDirection, tension * 0.1);
    this.knotPin.y += tension * 0.03;
    this.knot.position.copy(this.knotPin);
    const tilt = new CANNON.Quaternion().setFromAxisAngle(
      new CANNON.Vec3(this.pullDirection.z, 0, -this.pullDirection.x),
      tension * 0.035,
    );
    this.lid.body.quaternion.copy(tilt);

    if (this.progress >= 1) this.untie();
  }

  private untie() {
    if (this.untiedAt >= 0) return;
    this.untiedAt = this.time;
    this.callbacks.onUntie();

    // The loops slip through the knot and are gone; the tails are loose.
    for (const loop of this.loops) loop.mesh.visible = false;
    this.knot.visible = false;
    this.lid.body.quaternion.set(0, 0, 0, 1);
    for (const r of this.tails) {
      r.pins.delete(0);
      r.bendStiffness = 0.2;
    }
    const other = this.tails.find((r) => r !== this.grab?.ribbon);
    other?.push(this.pullDirection.clone().multiplyScalar(2.5).setY(2), STEP);

    // The ribbon around the lid comes off with the pull.
    const half = LID.w / 2;
    const body = new CANNON.Body({
      mass: 0.15,
      position: this.lid.body.position.clone(),
      collisionFilterGroup: G_ITEM,
      collisionFilterMask: G_GROUND,
      angularDamping: 0.4,
      linearDamping: 0.1,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(half, 0.02, RIBBON_W / 2)), new CANNON.Vec3(0, LID.h / 2, 0));
    body.addShape(new CANNON.Box(new CANNON.Vec3(RIBBON_W / 2, 0.02, half)), new CANNON.Vec3(0, LID.h / 2, 0));
    body.velocity.set(this.pullDirection.x * 4.5, 4.2, this.pullDirection.z * 4.5);
    body.angularVelocity.set(this.pullDirection.z * 5, 1.5, -this.pullDirection.x * 5);
    this.world.addBody(body);
    this.bandsBody = body;
    this.bands.body = body;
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

    once("lid", 0.25, () => {
      const body = this.lid.body;
      makeDynamic(body, 1.2);
      // Lifted off and tossed back, away from the pull.
      body.velocity.set(-this.pullDirection.x * 1.6, 8.6, -2.6 - Math.abs(this.pullDirection.z));
      body.angularVelocity.set(-2.4, (Math.random() - 0.5) * 2.5, this.pullDirection.x * 2.2);
    });

    once("panels", 0.62, () => {
      for (const panel of this.panels) {
        makeDynamic(panel.body, 0.6);
        panel.body.angularVelocity.set(panel.axis.x * 1.6, 0, panel.axis.z * 1.6);
      }
    });

    once("tee", 0.82, () => {
      makeDynamic(this.tee.body, 0.5);
      this.tee.body.velocity.set(0, 7, 1.2);
      this.tee.body.angularVelocity.set(1.2, 0.6, -0.4);
      this.burst();
    });

    once("open", 1.3, () => this.callbacks.onOpen());
    once("fade", 2.2, () => this.callbacks.onFade());
    once("done", 3.2, () => this.callbacks.onDone());
  }

  /** Brand icons pop out of the box and bounce. */
  private burst() {
    const count = 14;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.icons[i % this.icons.length], transparent: true, rotation: (Math.random() - 0.5) * 0.8 }),
      );
      sprite.scale.setScalar(0.001);
      this.scene.add(sprite);
      const body = new CANNON.Body({
        mass: 0.08,
        shape: new CANNON.Sphere(0.17),
        position: new CANNON.Vec3(Math.cos(angle) * 0.4, 0.7, Math.sin(angle) * 0.4),
        collisionFilterGroup: G_ITEM,
        collisionFilterMask: G_GROUND | G_PANEL | G_ITEM,
        linearDamping: 0.05,
      });
      const speed = 2.2 + Math.random() * 2;
      body.velocity.set(Math.cos(angle) * speed, 8 + Math.random() * 4, Math.sin(angle) * speed + 0.8);
      this.world.addBody(body);
      this.items.push({ mesh: sprite, body, born: this.time + i * 0.012 });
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
      this.updateColliders();
      this.stepRibbons();
    }
    this.world.step(STEP, dt, 8);
    this.unwrapStory();

    sync(this.lid);
    if (this.bandsBody) sync(this.bands);
    else {
      this.bands.mesh.position.copy(this.lid.mesh.position);
      this.bands.mesh.quaternion.copy(this.lid.mesh.quaternion);
    }
    for (const panel of this.panels) sync(panel);
    sync(this.tee);
    for (const item of this.items) {
      sync(item);
      const age = Math.max(0, this.time - item.born);
      item.mesh.scale.setScalar(0.62 * Math.min(1, age * 5) * (1 + Math.max(0, 0.25 - age) * 2));
    }
    this.updateRibbonMeshes();
    this.moveCamera(dt);

    this.renderer.render(this.scene, this.camera);
    if (!this.readied) {
      this.readied = true;
      this.callbacks.onReady();
    }
  };

  private moveCamera(dt: number) {
    if (this.untiedAt < 0) return;
    // After the lid goes, drift up and in to look into the open box.
    const t = Math.min(1, Math.max(0, (this.time - this.untiedAt - 0.4) / 2.6));
    const eased = t * t * (3 - 2 * t);
    const goal = this.cameraHome.clone().multiplyScalar(1 + eased * 0.12);
    goal.y += eased * 1.6;
    this.camera.position.lerp(goal, 1 - Math.exp(-dt * 6));
    this.camera.lookAt(this.lookAt.x, this.lookAt.y - eased * 0.4, this.lookAt.z);
  }

  /** Until someone touches it, the tail end gives a small flick now and then. */
  private tug() {
    if (this.touched || this.time < this.nextTug) return;
    this.nextTug = this.time + 3.4;
    const tail = this.tails[1];
    for (let i = tail.count - 6; i < tail.count; i++) {
      const k = i * 3;
      tail.prev[k + 1] -= 0.012 * ((i - tail.count + 7) / 6);
      tail.prev[k] -= this.pullDirection.x * 0.006;
      tail.prev[k + 2] -= this.pullDirection.z * 0.006;
    }
  }

  /* ---------- Input ---------- */

  private setPointer(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private hitTail() {
    if (this.untiedAt >= 0 && this.fired.has("lid")) return null;
    const hits = this.raycaster.intersectObjects([...this.tails.map((t) => t.mesh), ...this.handles], false);
    if (!hits.length) return null;
    const hit = hits[0];
    const handleTail = hit.object.userData.tail as number | undefined;
    const ribbon = handleTail !== undefined ? this.tails[handleTail] : this.tails.find((t) => t.mesh === hit.object)!;
    const index = handleTail !== undefined ? ribbon.count - 1 : ribbon.nearest(hit.point);
    return { ribbon, index, point: hit.point };
  }

  private startGrab(ribbon: Ribbon, index: number, at: THREE.Vector3) {
    const particle = ribbon.point(index);
    const normal = this.camera.getWorldDirection(new THREE.Vector3()).negate();
    this.grab = {
      ribbon,
      index,
      offset: particle.clone().sub(at),
      target: particle.clone(),
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, at),
    };
    ribbon.pins.set(index, this.grab.target);
    this.touched = true;
  }

  private endGrab() {
    if (!this.grab) return;
    // Past halfway, the knot is too loose to hold: let go and it slips undone.
    if (this.untiedAt < 0 && this.progress >= 0.5) {
      this.progress = 1;
      this.untie();
    }
    this.grab.ribbon.pins.delete(this.grab.index);
    // Keep the hand's speed so the ribbon flies on when let go.
    this.grab = null;
  }

  private moveGrab(world: THREE.Vector3) {
    if (!this.grab) return;
    const target = world.clone().add(this.grab.offset);
    target.y = Math.max(0.03, target.y);
    const reach = target.clone().sub(KNOT);
    if (reach.length() > 5) target.copy(KNOT).add(reach.setLength(5));
    this.grab.target.copy(target);
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.autoPull) return;
    this.setPointer(e);
    const hit = this.hitTail();
    if (!hit) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.startGrab(hit.ribbon, hit.index, hit.point);
    document.documentElement.classList.add("is-grabbing");
  };

  private onPointerMove = (e: PointerEvent) => {
    this.setPointer(e);
    if (this.grab && !this.autoPull) {
      const world = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.grab.plane, world)) this.moveGrab(world);
      return;
    }
    this.canvas.dataset.grab = this.hitTail() ? "true" : "false";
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
    this.grab!.offset.set(0, 0, 0);
    const to = from.clone().add(this.pullDirection.clone().setY(0).normalize().multiplyScalar(3.4)).setY(from.y + 1.4);
    this.autoPull = { from, to, start: this.time, duration: 1.3 };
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
    const aspect = width / height;
    this.camera.aspect = aspect;
    // Narrow screens step back so the box and its tails stay in frame.
    const back = Math.min(1.65, Math.max(1, 1.35 / aspect));
    this.camera.fov = aspect < 1 ? 32 : 30;
    this.camera.updateProjectionMatrix();
    this.cameraHome = new THREE.Vector3(0, 4.3, 8.2).multiplyScalar(back);
    if (this.untiedAt < 0) {
      this.camera.position.copy(this.cameraHome);
      this.camera.lookAt(this.lookAt);
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.resize);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    document.documentElement.classList.remove("is-grabbing");
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
        material.dispose();
      }
    });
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
