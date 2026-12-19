import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, positionWorld, vertexColor } from 'three/tsl';
import { mulberry32, range, type Litter, type LitterKind, type Rng } from '../world';
import { Chunked } from './chunks';
import { smoothNoise } from './noise';

/**
 * What a works leaves lying about (see world/worksGround.ts): scrap heaps,
 * worn-out wheels and boilers, girders, rope, tubs on their sides. Each
 * kind comes in a few forms, coloured by the vertex, and all that lies in
 * one stretch of ground is one mesh.
 */

const RUST = [0x6e4a34, 0x5c4233, 0x7d5538, 0x4e3a30];
const OLD_IRON = [0x3b3431, 0x2f2c2b, 0x4a3d36];
const CREOSOTE = [0x2e2620, 0x3a2f26, 0x463a2e];
const BRICK = [0x7c4130, 0x8b4f39, 0x653629, 0x5e4a42];
const STONE = [0x86827a, 0x77736b, 0x969187];

/** Pieces, each with its own colour, put together into one shape. */
class Pile {
  private readonly parts: THREE.BufferGeometry[] = [];
  constructor(readonly rng: Rng) {}

  pick(from: number[]): number {
    return from[Math.floor(this.rng() * from.length)]!;
  }

  add(g: THREE.BufferGeometry, colour: number, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]): void {
    const h = g.index ? g.toNonIndexed() : g;
    h.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(1, 1, 1)));
    h.deleteAttribute('uv');
    const n = h.getAttribute('position').count;
    const c = new THREE.Color(colour).multiplyScalar(range(this.rng, 0.8, 1.15));
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
    h.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    this.parts.push(h);
  }

  box(colour: number, size: [number, number, number], at: [number, number, number], turn?: [number, number, number]): void {
    this.add(new THREE.BoxGeometry(...size), colour, at, turn);
  }

  /** A cylinder lying along x, or standing. */
  drum(colour: number, r: number, length: number, at: [number, number, number], lying = true, yaw = 0, sides = 12, open = false): void {
    const g = new THREE.CylinderGeometry(r, r, length, sides, 1, open);
    if (lying) g.rotateZ(Math.PI / 2);
    this.add(g, colour, at, [0, yaw, 0]);
  }

  /** Something already put together, with its colours. */
  adopt(g: THREE.BufferGeometry): void {
    this.parts.push(g);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    return g;
  }
}

/** An I-section along x. */
function girder(p: Pile, colour: number, length: number, at: [number, number, number], turn: [number, number, number]): void {
  const g = mergeGeometries([new THREE.BoxGeometry(length, 0.03, 0.2).translate(0, 0.15, 0), new THREE.BoxGeometry(length, 0.03, 0.2).translate(0, -0.15, 0), new THREE.BoxGeometry(length, 0.3, 0.02)], false)!;
  p.add(g, colour, at, turn);
}

/** A spoked or solid wheel standing in the x–y plane. */
function wheel(p: Pile, r: number, thick: number, at: [number, number, number], turn: [number, number, number], spokes = 0): void {
  if (!spokes) {
    p.add(new THREE.CylinderGeometry(r, r, thick, 18).rotateX(Math.PI / 2), p.pick(RUST), at, turn);
    return;
  }
  const parts: THREE.BufferGeometry[] = [new THREE.TorusGeometry(r, thick / 2, 6, 20).toNonIndexed(), new THREE.CylinderGeometry(r * 0.2, r * 0.2, thick * 1.4, 10).rotateX(Math.PI / 2).toNonIndexed()];
  for (let i = 0; i < spokes; i++) parts.push(new THREE.BoxGeometry(r * 2, thick * 0.6, thick * 0.5).rotateZ((i * Math.PI) / spokes).toNonIndexed());
  p.add(mergeGeometries(parts, false)!, p.pick(RUST), at, turn);
}

const MAKE: Record<LitterKind, (p: Pile) => void> = {
  // Plates, bars and broken castings, thrown together.
  scrap(p) {
    const { rng } = p;
    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * 1.5;
      const y = 0.06 + Math.max(0, 0.75 - d * 0.5) * rng();
      const turn: [number, number, number] = [range(rng, -0.6, 0.6), rng() * 6.3, range(rng, -0.6, 0.6)];
      const at: [number, number, number] = [Math.cos(a) * d, y, Math.sin(a) * d];
      if (rng() < 0.5) p.box(p.pick(RUST), [range(rng, 0.3, 1), range(rng, 0.02, 0.08), range(rng, 0.2, 0.7)], at, turn);
      else p.box(p.pick(OLD_IRON), [range(rng, 0.6, 1.5), 0.06, 0.08], at, turn);
    }
    wheel(p, 0.35, 0.1, [range(rng, -0.8, 0.8), 0.3, range(rng, -0.8, 0.8)], [range(rng, 0.6, 1.2), rng() * 6, 0], 3);
  },
  plates(p) {
    const n = 3 + Math.floor(p.rng() * 4);
    for (let i = 0; i < n; i++) p.box(p.pick(RUST), [range(p.rng, 1.4, 2.4), 0.025, range(p.rng, 0.8, 1.3)], [range(p.rng, -0.2, 0.2), 0.03 + i * 0.045, range(p.rng, -0.2, 0.2)], [0, range(p.rng, -0.25, 0.25), range(p.rng, -0.03, 0.03)]);
  },
  girders(p) {
    const n = 2 + Math.floor(p.rng() * 3);
    for (let i = 0; i < n; i++) girder(p, p.pick(RUST), range(p.rng, 3.5, 5.8), [range(p.rng, -0.3, 0.3), 0.17, (i - n / 2) * 0.42], [0, range(p.rng, -0.12, 0.12), 0]);
    if (n > 2) girder(p, p.pick(RUST), 4, [0.2, 0.48, 0], [0, range(p.rng, 0.15, 0.5), 0]);
  },
  rails(p) {
    for (let i = 0; i < 5; i++) {
      const len = range(p.rng, 5, 7.2);
      const at = [range(p.rng, -0.3, 0.3), 0.08 + (i > 2 ? 0.15 : 0), (i % 3) * 0.24 - 0.24] as [number, number, number];
      p.box(p.pick(RUST), [len, 0.14, 0.07], at, [0, range(p.rng, -0.04, 0.04), 0]);
    }
    for (const x of [-1.8, 1.8]) p.box(p.pick(CREOSOTE), [0.25, 0.06, 1.2], [x, 0.0, 0]);
  },
  sleepers(p) {
    const rows = 2 + Math.floor(p.rng() * 3);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < 5; i++) {
        if (j === rows - 1 && p.rng() < 0.45) continue;
        p.box(p.pick(CREOSOTE), [2.6, 0.13, 0.25], [range(p.rng, -0.12, 0.12), 0.07 + j * 0.14, (i - 2) * 0.29], [0, range(p.rng, -0.05, 0.05), 0]);
      }
  },
  wheelset(p) {
    const spokes = p.rng() < 0.5 ? 4 : 0;
    for (const z of [-0.72, 0.72]) wheel(p, 0.48, 0.12, [0, 0.46, z], [0, 0, p.rng()], spokes);
    p.add(new THREE.CylinderGeometry(0.07, 0.07, 1.9, 8).rotateX(Math.PI / 2), p.pick(RUST), [0, 0.46, 0]);
  },
  // An old Cornish boiler, its flue open at the end, half sunk in the cinders.
  boiler(p) {
    const r = range(p.rng, 0.85, 1.15);
    const shell = p.pick(RUST);
    const y = r * 0.8;
    p.drum(shell, r, 6.4, [0, y, 0], true, 0, 20);
    for (const x of [-3.2, -1.1, 1.1, 3.2]) p.drum(p.pick(OLD_IRON), r + 0.025, 0.12, [x, y, 0], true, 0, 20);
    for (const e of [-1, 1]) p.drum(0x120f0e, r * 0.45, 0.03, [e * 3.215, y - r * 0.15, 0], true, 0, 14);
    p.drum(p.pick(OLD_IRON), 0.28, 0.4, [0.8, y + r, 0], false);
  },
  cog(p) {
    const r = range(p.rng, 0.7, 1.15);
    const lean = range(p.rng, 1.2, 1.5);
    const g: THREE.BufferGeometry[] = [];
    const teeth = 22;
    for (let i = 0; i < teeth; i++) g.push(new THREE.BoxGeometry(0.09, 0.08, 0.14).translate(0, r + 0.06, 0).rotateZ((i * Math.PI * 2) / teeth).toNonIndexed());
    p.add(mergeGeometries(g, false)!, p.pick(RUST), [0, 0.14, 0], [lean, 0, 0]);
    wheel(p, r, 0.14, [0, 0.14, 0], [lean, 0, 0], 3);
  },
  pipes(p) {
    const r = range(p.rng, 0.11, 0.24);
    const len = range(p.rng, 3, 4.6);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4 - j; i++) {
        const at: [number, number, number] = [range(p.rng, -0.25, 0.25), r + j * r * 1.75, (i - 1.5 + j / 2) * r * 2.02];
        p.drum(p.pick(RUST), r, len, at, true, range(p.rng, -0.02, 0.02), 10, true);
        p.drum(p.pick(OLD_IRON), r * 1.25, 0.1, [at[0] + len / 2, at[1], at[2]], true, 0, 10, true);
      }
  },
  drums(p) {
    const colours = [...RUST, 0x2c3a33, 0x33302d, 0x50281f];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + p.rng();
      const d = i ? 0.75 : 0;
      const at: [number, number, number] = [Math.cos(a) * d, 0, Math.sin(a) * d];
      if (p.rng() < 0.6) p.drum(p.pick(colours), 0.29, 0.88, [at[0], 0.44, at[2]], false);
      else p.drum(p.pick(colours), 0.29, 0.88, [at[0] * 1.15, 0.29, at[2] * 1.15], true, p.rng() * 3);
    }
  },
  // Winding rope, coiled down; or a cable drum on its side.
  rope(p) {
    if (p.rng() < 0.6) for (let i = 0; i < 4; i++) p.add(new THREE.TorusGeometry(0.72 - (i % 2) * 0.06, 0.06, 5, 20).rotateX(Math.PI / 2), p.pick(OLD_IRON), [range(p.rng, -0.05, 0.05), 0.06 + i * 0.1, range(p.rng, -0.05, 0.05)]);
    else {
      for (const y of [0.06, 0.7]) p.drum(p.pick(CREOSOTE), 0.75, 0.08, [0, y, 0], false, 0, 18);
      p.drum(p.pick(OLD_IRON), 0.45, 0.6, [0, 0.38, 0], false, 0, 14);
    }
  },
  /** A pit tub off its rails: standing, or over on its side. */
  tub(p) {
    const over = p.rng() < 0.55;
    const q = new Pile(p.rng);
    const wood = p.pick(CREOSOTE);
    for (const z of [-0.42, 0.42]) q.box(wood, [1.35, 0.6, 0.05], [0, 0.62, z]);
    for (const x of [-0.67, 0.67]) q.box(wood, [0.05, 0.6, 0.88], [x, 0.62, 0]);
    q.box(wood, [1.35, 0.06, 0.88], [0, 0.34, 0]);
    q.box(p.pick(RUST), [1.4, 0.05, 0.93], [0, 0.9, 0.0]);
    q.box(0x15130f, [1.28, 0.04, 0.8], [0, 0.91, 0]);
    for (const x of [-0.38, 0.38]) for (const z of [-0.32, 0.32]) q.add(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 10).rotateX(Math.PI / 2), p.pick(RUST), [x, 0.16, z]);
    const g = q.build();
    if (over) g.rotateX(Math.PI / 2).translate(0, 0.46, -0.5);
    p.adopt(g);
  },
  /** Ingot moulds, cracked and thrown out. */
  mould(p) {
    for (let i = 0; i < 3; i++) {
      const up = p.rng() < 0.4;
      const x = (i - 1) * 0.95;
      const g = new THREE.CylinderGeometry(0.34, 0.42, 1.7, 4, 1, true).rotateY(Math.PI / 4);
      const h = new THREE.CylinderGeometry(0.24, 0.3, 1.69, 4, 1, true).rotateY(Math.PI / 4);
      const colour = p.pick([...OLD_IRON, 0x54423a]);
      for (const [shape, c] of [[g, colour], [h, 0x17120f]] as const) p.add(shape, c, up ? [x, 0.84, 0] : [x, 0.3, 0.1], up ? [0, 0, 0] : [Math.PI / 2, 0, 0]);
    }
  },
  /** Worn rolls from the mill, on timber. */
  rolls(p) {
    for (let i = 0; i < 3; i++) {
      const z = (i - 1) * 0.72;
      p.drum(p.pick([0x5c5450, ...RUST]), 0.32, 2, [0, 0.46, z], true, 0, 14);
      p.drum(p.pick(OLD_IRON), 0.18, 3.1, [0, 0.46, z], true, 0, 10);
    }
    for (const x of [-0.7, 0.7]) p.box(p.pick(CREOSOTE), [0.25, 0.14, 2.4], [x, 0.07, 0]);
  },
  // Wasters from the kiln, tipped.
  bricks(p) {
    const { rng } = p;
    for (let i = 0; i < 60; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * 1.9;
      p.box(p.pick(BRICK), [0.23, 0.075, 0.11], [Math.cos(a) * d, 0.04 + Math.max(0, 0.6 - d * 0.36) * rng(), Math.sin(a) * d], [range(rng, -0.7, 0.7), rng() * 6, range(rng, -0.7, 0.7)]);
    }
    p.add(new THREE.ConeGeometry(1.3, 0.42, 9), 0x6a3c2e, [0, 0.16, 0]);
  },
  boulders(p) {
    for (let i = 0; i < 7; i++) {
      const r = range(p.rng, 0.2, 0.7);
      const a = p.rng() * Math.PI * 2;
      const d = range(p.rng, 0.1, 1.3);
      p.add(new THREE.DodecahedronGeometry(r, 0).scale(1, 0.75, 1.15), p.pick(STONE), [Math.cos(a) * d, r * 0.45, Math.sin(a) * d], [p.rng(), p.rng() * 6, p.rng()]);
    }
  },
};

/** Forms of each kind. */
const FORMS = 3;

export function createLitter(litter: Litter[]): Chunked {
  const shapes = new Map<string, THREE.BufferGeometry>();
  const shape = (kind: LitterKind, form: number) => {
    const key = `${kind}:${form}`;
    let g = shapes.get(key);
    if (!g) {
      const seed = [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
      const p = new Pile(mulberry32(seed));
      MAKE[kind](p);
      shapes.set(key, (g = p.build()));
    }
    return g;
  };
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide });
  // Rust comes in patches, and nothing's clean.
  m.colorNode = vertexColor().rgb.mul(float(0.95).add(smoothNoise(positionWorld.xz.add(positionWorld.y), 0.35, 1).mul(0.7)));
  return new Chunked(
    'works:litter',
    litter,
    (list) => {
      const placed = list.map((i) => {
        const l = litter[i]!;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.turn);
        return shape(l.kind, Math.min(FORMS - 1, Math.floor(l.variant * FORMS))).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(l.x, 0, l.z), q, new THREE.Vector3(l.scale, l.scale, l.scale)));
      });
      const mesh = new THREE.Mesh(mergeGeometries(placed, false)!, m);
      for (const g of placed) g.dispose();
      mesh.name = 'works:litter';
      mesh.castShadow = mesh.receiveShadow = true;
      return [mesh];
    },
    160,
    500,
    900,
  );
}
