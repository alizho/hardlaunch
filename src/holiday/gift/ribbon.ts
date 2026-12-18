import * as THREE from "three";
import { RIBBON_TILE_LENGTH } from "./textures";

/**
 * A ribbon as a chain of Verlet particles, drawn as a strip of satin with a
 * few vertices across its width, so it can cup, gather and fold.
 *
 * Distance constraints keep its length, "bend" constraints between every
 * second particle give it the stiffness of satin, and an orientation hint keeps
 * the strip's width pointing the way a real ribbon would lie.
 */
export class Ribbon {
  readonly count: number;
  readonly pos: Float32Array;
  readonly prev: Float32Array;
  /** Particles with a pin follow their target instead of the simulation. */
  readonly pins = new Map<number, THREE.Vector3>();
  segment: number;
  readonly bendRest: Float32Array;
  bendScale = 1;
  bendStiffness: number;
  gravityScale: number;
  /** Optional side direction for each particle (x, y, z), in place of the hint. */
  sides: Float32Array | null = null;
  /** How far the last end is cut on the slant, as a part of the ribbon width. */
  cut = 0;
  /** Optional width scale for each particle: below 1 where the ribbon is gathered. */
  widths: Float32Array | null = null;
  /** Optional fold depth for each particle, as a part of the width: gathered satin. */
  pleats: Float32Array | null = null;
  /** How far the edges curl to the face side, as a part of the width. */
  cup = 0;
  /**
   * Lie flat: the width is always level and square to the ribbon's direction,
   * so a tail dragged to any side never twists over. Without it, the width
   * follows the fixed hint.
   */
  flat = false;
  /** Smoothing passes on the drawn centre line, so a bunched ribbon folds softly. */
  smooth = 0;
  /** A soft shadow on the paper below the ribbon. */
  readonly contact: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  /** Where the contact shadow falls, from the ribbon, per unit of height above the paper. */
  contactOffset = new THREE.Vector3(0.6, 0, 0.8);
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** The centre line as drawn: the particles, smoothed if `smooth` is set. */
  private readonly drawn: Float32Array;
  /** The contact shadow line on the paper: x, z, half width and u for each particle. */
  private readonly shade: Float32Array;
  private readonly widthHint: THREE.Vector3;
  private readonly width: number;
  private readonly geometry: THREE.BufferGeometry;
  private readonly cols: number;

  constructor(
    points: THREE.Vector3[],
    options: {
      width: number;
      widthHint: THREE.Vector3;
      material: THREE.Material;
      bendStiffness: number;
      gravityScale: number;
      /** Vertices across the width. */
      cols?: number;
      /** Add a soft shadow on the paper, with this darkness. */
      contact?: number;
    },
  ) {
    this.count = points.length;
    this.pos = new Float32Array(this.count * 3);
    this.drawn = new Float32Array(this.count * 3);
    this.shade = new Float32Array(this.count * 4);
    this.prev = new Float32Array(this.count * 3);
    points.forEach((p, i) => {
      p.toArray(this.pos, i * 3);
      p.toArray(this.prev, i * 3);
    });

    let length = 0;
    for (let i = 1; i < this.count; i++) length += points[i].distanceTo(points[i - 1]);
    this.segment = length / (this.count - 1);
    this.bendRest = new Float32Array(Math.max(0, this.count - 2));
    for (let i = 0; i < this.count - 2; i++) this.bendRest[i] = points[i].distanceTo(points[i + 2]);

    this.width = options.width;
    this.widthHint = options.widthHint.clone().normalize();
    this.bendStiffness = options.bendStiffness;
    this.gravityScale = options.gravityScale;

    const C = (this.cols = Math.max(2, options.cols ?? 7));
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.count * C * 3), 3));
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.count * C * 2), 2));
    this.geometry.setIndex(gridIndex(this.count, C));
    this.mesh = new THREE.Mesh(this.geometry, options.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    if (options.contact) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.count * 2 * 3), 3));
      geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.count * 2 * 2), 2));
      geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.count * 2 * 4), 4));
      geometry.setIndex(gridIndex(this.count, 2));
      const contact = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          color: 0x00365e,
          map: contactTexture(),
          transparent: true,
          opacity: options.contact,
          depthWrite: false,
          vertexColors: true,
          toneMapped: false,
        }),
      );
      contact.frustumCulled = false;
      contact.renderOrder = -1;
      this.contact = contact;
    }
    this.updateMesh();
  }

  get length() {
    return this.segment * (this.count - 1);
  }

  point(i: number, target = new THREE.Vector3()) {
    return target.fromArray(this.pos, i * 3);
  }

  /** Index of the particle nearest to a world point. */
  nearest(p: THREE.Vector3) {
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < this.count; i++) {
      const dx = this.pos[i * 3] - p.x;
      const dy = this.pos[i * 3 + 1] - p.y;
      const dz = this.pos[i * 3 + 2] - p.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    return best;
  }

  integrate(dt: number, gravity: number, damping: number) {
    const g = gravity * this.gravityScale * dt * dt;
    for (let i = 0; i < this.count; i++) {
      if (this.pins.has(i)) continue;
      const k = i * 3;
      for (let a = 0; a < 3; a++) {
        const p = this.pos[k + a];
        const v = (p - this.prev[k + a]) * damping;
        this.prev[k + a] = p;
        this.pos[k + a] = p + v + (a === 1 ? g : 0);
      }
    }
  }

  private solvePair(i: number, j: number, rest: number, stiffness: number) {
    const a = i * 3;
    const b = j * 3;
    const dx = this.pos[b] - this.pos[a];
    const dy = this.pos[b + 1] - this.pos[a + 1];
    const dz = this.pos[b + 2] - this.pos[a + 2];
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const wa = this.pins.has(i) ? 0 : 1;
    const wb = this.pins.has(j) ? 0 : 1;
    const sum = wa + wb;
    if (!sum) return;
    const diff = ((distance - rest) / distance) * stiffness;
    const fa = (wa / sum) * diff;
    const fb = (wb / sum) * diff;
    this.pos[a] += dx * fa;
    this.pos[a + 1] += dy * fa;
    this.pos[a + 2] += dz * fa;
    this.pos[b] -= dx * fb;
    this.pos[b + 1] -= dy * fb;
    this.pos[b + 2] -= dz * fb;
  }

  constrain() {
    for (const [i, target] of this.pins) target.toArray(this.pos, i * 3);
    for (let i = 0; i < this.count - 1; i++) this.solvePair(i, i + 1, this.segment, 1);
    if (this.bendStiffness > 0) {
      for (let i = 0; i < this.count - 2; i++) {
        this.solvePair(i, i + 2, this.bendRest[i] * this.bendScale, this.bendStiffness);
      }
    }
  }

  /** Keeps every free particle above the floor and outside the given boxes. */
  collide(boxes: CollisionBox[], floor: number, friction: number) {
    const local = new THREE.Vector3();
    for (let i = 0; i < this.count; i++) {
      if (this.pins.has(i)) continue;
      const k = i * 3;
      let touched = false;

      for (const box of boxes) {
        local.fromArray(this.pos, k).sub(box.center).applyQuaternion(box.inverse);
        const px = box.half.x - Math.abs(local.x);
        const py = box.half.y - Math.abs(local.y);
        const pz = box.half.z - Math.abs(local.z);
        if (px <= 0 || py <= 0 || pz <= 0) continue;
        if (py <= px && py <= pz) local.y = Math.sign(local.y || 1) * box.half.y;
        else if (px <= pz) local.x = Math.sign(local.x || 1) * box.half.x;
        else local.z = Math.sign(local.z || 1) * box.half.z;
        local.applyQuaternion(box.rotation).add(box.center).toArray(this.pos, k);
        touched = true;
      }

      if (this.pos[k + 1] < floor) {
        this.pos[k + 1] = floor;
        touched = true;
      }
      if (touched) {
        // Friction: bleed off sliding speed where it touches.
        this.prev[k] += (this.pos[k] - this.prev[k]) * friction;
        this.prev[k + 2] += (this.pos[k + 2] - this.prev[k + 2]) * friction;
      }
    }
  }

  /** Throws the whole ribbon, e.g. when the bow lets go. */
  push(velocity: THREE.Vector3, dt: number) {
    for (let i = 0; i < this.count; i++) {
      if (this.pins.has(i)) continue;
      this.prev[i * 3] -= velocity.x * dt;
      this.prev[i * 3 + 1] -= velocity.y * dt;
      this.prev[i * 3 + 2] -= velocity.z * dt;
    }
  }

  updateMesh() {
    const C = this.cols;
    const position = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv = this.geometry.getAttribute("uv") as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    const face = new THREE.Vector3();
    const last = new THREE.Vector3();
    const q = new THREE.Vector3();
    let along = 0;

    const contact = this.contact?.geometry;
    const cPos = contact?.getAttribute("position") as THREE.BufferAttribute | undefined;
    const cUv = contact?.getAttribute("uv") as THREE.BufferAttribute | undefined;
    const cColor = contact?.getAttribute("color") as THREE.BufferAttribute | undefined;

    // Draw a smoothed copy of the centre line. The ends stay where they are.
    const d = this.drawn;
    d.set(this.pos);
    for (let pass = 0; pass < this.smooth; pass++) {
      for (let i = 1; i < this.count - 1; i++) {
        if (this.pins.has(i)) continue;
        for (let c = 0; c < 3; c++) {
          const k = i * 3 + c;
          d[k] = d[k] * 0.5 + (d[k - 3] + d[k + 3]) * 0.25;
        }
      }
    }
    const at = (i: number, target: THREE.Vector3) => target.fromArray(d, i * 3);

    for (let i = 0; i < this.count; i++) {
      at(i, p);
      at(Math.max(0, i - 1), a);
      at(Math.min(this.count - 1, i + 1), b);
      tangent.subVectors(b, a);
      if (tangent.lengthSq() < 1e-10) tangent.copy(i > 0 ? last.clone().cross(UP_AXIS) : X_AXIS);
      tangent.normalize();
      if (this.flat) {
        // Level and square to the direction: the face stays up.
        side.crossVectors(UP_AXIS, tangent);
        if (side.lengthSq() < 1e-6) side.copy(i > 0 ? last : this.widthHint);
      } else {
        // The width lies along the hint, made square to the ribbon's direction.
        if (this.sides) side.fromArray(this.sides, i * 3);
        else side.copy(this.widthHint);
        side.addScaledVector(tangent, -side.dot(tangent));
        if (side.lengthSq() < 1e-6) side.copy(last);
      }
      side.normalize();
      if (i > 0 && !this.sides && !this.flat && side.dot(last) < 0) side.negate();
      last.copy(side);
      face.crossVectors(tangent, side).normalize();

      if (i > 0) along += p.distanceTo(at(i - 1, a));
      const width = this.width * (this.widths ? this.widths[i] : 1);
      const pleat = this.pleats ? this.pleats[i] * this.width : 0;
      // A slanted cut at the free end, as on a real ribbon tail.
      const slant = i === this.count - 1 ? this.cut * this.width : 0;
      const u = along / (this.width * RIBBON_TILE_LENGTH);

      for (let j = 0; j < C; j++) {
        const v = j / (C - 1);
        const s = v * 2 - 1; // -1 at one edge, 1 at the other
        const lift = this.cup * this.width * s * s + pleat * Math.sin(v * Math.PI * 5);
        q.copy(p)
          .addScaledVector(side, (s * width) / 2)
          .addScaledVector(face, lift)
          .addScaledVector(tangent, slant * s);
        position.setXYZ(i * C + j, q.x, q.y, q.z);
        uv.setXY(i * C + j, u, v);
      }

      if (cPos) {
        // Higher above the paper: the shadow falls further off, wider and fainter.
        const h = Math.max(0, p.y);
        const k = i * 4;
        q.copy(p).addScaledVector(this.contactOffset, h + this.width * 0.06);
        const sh = this.shade;
        sh[k] = q.x;
        sh[k + 1] = q.z;
        sh[k + 2] = Math.min(width * (0.62 + h * 0.9), this.width * 1.2);
        sh[k + 3] = u;
      }
    }

    if (cPos && cUv && cColor) {
      // The shadow is flat on the paper. Make its line on the paper smooth,
      // then give it a width square to that line, so it can never twist.
      const sh = this.shade;
      const n = this.count;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < n - 1; i++) {
          for (const c of [0, 1]) {
            const k = i * 4 + c;
            sh[k] = sh[k] * 0.5 + (sh[k - 4] + sh[k + 4]) * 0.25;
          }
        }
      }
      let lx = 1;
      let lz = 0;
      for (let i = 0; i < n; i++) {
        const a0 = Math.max(0, i - 1) * 4;
        const b0 = Math.min(n - 1, i + 1) * 4;
        let tx = sh[b0] - sh[a0];
        let tz = sh[b0 + 1] - sh[a0 + 1];
        const len = Math.hypot(tx, tz);
        if (len > 1e-5) {
          tx /= len;
          tz /= len;
          lx = -tz;
          lz = tx;
        }
        const h = Math.max(0, this.drawn[i * 3 + 1]);
        const fade = Math.max(0, 1 - h / (this.width * 3));
        const spread = sh[i * 4 + 2];
        for (let j = 0; j < 2; j++) {
          const s = j * 2 - 1;
          cPos.setXYZ(i * 2 + j, sh[i * 4] + lx * s * spread, 0.004, sh[i * 4 + 1] + lz * s * spread);
          cUv.setXY(i * 2 + j, sh[i * 4 + 3], j);
          cColor.setXYZW(i * 2 + j, 1, 1, 1, fade * fade);
        }
      }
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
    if (cPos && cUv && cColor) cPos.needsUpdate = cUv.needsUpdate = cColor.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.contact?.geometry.dispose();
    this.contact?.material.dispose();
  }
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

export type CollisionBox = {
  center: THREE.Vector3;
  rotation: THREE.Quaternion;
  inverse: THREE.Quaternion;
  half: THREE.Vector3;
};

export function collisionBox(half: THREE.Vector3): CollisionBox {
  return {
    center: new THREE.Vector3(),
    rotation: new THREE.Quaternion(),
    inverse: new THREE.Quaternion(),
    half,
  };
}

function gridIndex(rows: number, cols: number) {
  const index: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + cols;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return index;
}

let contactMap: THREE.Texture | null = null;

/** A soft band, dark in the middle and clear at both sides. Shared by all ribbons. */
function contactTexture() {
  if (contactMap) return contactMap;
  const el = document.createElement("canvas");
  el.width = 4;
  el.height = 64;
  const ctx = el.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.3, "rgba(255,255,255,0.75)");
  g.addColorStop(0.5, "rgba(255,255,255,1)");
  g.addColorStop(0.7, "rgba(255,255,255,0.75)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 64);
  contactMap = new THREE.CanvasTexture(el);
  return contactMap;
}
