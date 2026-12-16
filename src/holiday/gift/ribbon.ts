import * as THREE from "three";
import { RIBBON_TILE_LENGTH } from "./textures";

/**
 * A ribbon as a chain of Verlet particles, drawn as a flat strip.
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
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly widthHint: THREE.Vector3;
  private readonly width: number;
  private readonly geometry: THREE.BufferGeometry;

  constructor(
    points: THREE.Vector3[],
    options: {
      width: number;
      widthHint: THREE.Vector3;
      material: THREE.Material;
      bendStiffness: number;
      gravityScale: number;
    },
  ) {
    this.count = points.length;
    this.pos = new Float32Array(this.count * 3);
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

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.count * 6), 3));
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.count * 4), 2));
    const index: number[] = [];
    for (let i = 0; i < this.count - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geometry.setIndex(index);
    this.mesh = new THREE.Mesh(this.geometry, options.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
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
    const position = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv = this.geometry.getAttribute("uv") as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    const last = new THREE.Vector3();
    const half = this.width / 2;
    let along = 0;

    for (let i = 0; i < this.count; i++) {
      this.point(i, p);
      this.point(Math.max(0, i - 1), a);
      this.point(Math.min(this.count - 1, i + 1), b);
      tangent.subVectors(b, a);
      if (tangent.lengthSq() < 1e-10) tangent.set(1, 0, 0);
      tangent.normalize();
      // The width lies along the hint, made square to the ribbon's direction.
      if (this.sides) side.fromArray(this.sides, i * 3);
      else side.copy(this.widthHint);
      side.addScaledVector(tangent, -side.dot(tangent));
      if (side.lengthSq() < 1e-6) side.copy(last);
      side.normalize();
      if (i > 0 && !this.sides && side.dot(last) < 0) side.negate();
      last.copy(side);

      if (i > 0) along += p.distanceTo(a.fromArray(this.pos, (i - 1) * 3));
      // A slanted cut at the free end, as on a real ribbon tail.
      const slant = i === this.count - 1 ? this.cut * this.width : 0;
      position.setXYZ(
        i * 2,
        p.x + side.x * half + tangent.x * slant,
        p.y + side.y * half + tangent.y * slant,
        p.z + side.z * half + tangent.z * slant,
      );
      position.setXYZ(
        i * 2 + 1,
        p.x - side.x * half - tangent.x * slant,
        p.y - side.y * half - tangent.y * slant,
        p.z - side.z * half - tangent.z * slant,
      );
      const u = along / (this.width * RIBBON_TILE_LENGTH);
      uv.setXY(i * 2, u, 1);
      uv.setXY(i * 2 + 1, u, 0);
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
  }

  dispose() {
    this.geometry.dispose();
  }
}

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
