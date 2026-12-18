import * as THREE from 'three/webgpu';
import type { Bridge } from '../world';
import { createLamps, type Lamp } from './lighting';

/**
 * Road bridges, each drawn in its own frame (x along the road, z across,
 * y up) as side-view outlines extruded across:
 *
 * - over the canal, a hump-backed stone bridge on one elliptical arch with
 *   the towpath under it, its parapets following the hump;
 * - over the river, a long stone bridge of segmental arches on piers in
 *   the water, the road ramped up to it on embanked approaches;
 * - or a wrought-iron bridge: the same approaches, cast-iron piers in the
 *   river, and a lattice girder each side of the roadway.
 *
 * Gas lamps along the parapets, lit at dusk.
 */

const STONE = new THREE.MeshStandardMaterial({ color: 0x5e5446, roughness: 0.92 });
const ROAD = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.9 });
const IRON = new THREE.MeshStandardMaterial({ color: 0x23282a, roughness: 0.6, metalness: 0.45 });

/** The top of the roadway at x along a bridge. */
function deckProfile(b: Bridge): (x: number) => number {
  const L = b.length / 2;
  if (b.kind === 'humpback') {
    const crown = 3.1;
    return (x) => 0.12 + (crown - 0.12) * 0.5 * (1 + Math.cos((Math.PI * Math.min(L, Math.abs(x))) / L));
  }
  // Ramped up from the banks, nearly level over the water with a little camber.
  const flat = b.span / 2;
  const deck = 5.2;
  return (x) => {
    const a = Math.abs(x);
    if (a <= flat) return deck + 0.4 * (1 - (a / flat) ** 2);
    const t = Math.min(1, (a - flat) / (L - flat));
    return deck + (0.12 - deck) * (t * t * (3 - 2 * t));
  };
}

/** An outline in the bridge's side view, extruded `width` across and centred on z. */
function extrude(points: Array<[number, number]>, width: number, z = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, z - width / 2);
  return g;
}

/** Sample the top of the deck from one end to the other, at `y` above it. */
function along(b: Bridge, top: (x: number) => number, y: number, from = -b.length / 2, to = b.length / 2): Array<[number, number]> {
  const n = Math.max(8, Math.ceil((to - from) / 1.5));
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / n;
    return [x, top(x) + y] as [number, number];
  });
}

/** Arches as openings: [centre, half span, springing, rise]. */
type Arch = [number, number, number, number];

function arches(b: Bridge, top: (x: number) => number): Arch[] {
  // Over a canal in its cutting: springing from the towpaths, the arch high enough to walk a horse under.
  if (b.kind === 'humpback') {
    const springing = Math.min(0, b.waterLevel + 0.6);
    return [[0, b.span / 2, springing, 2.3 - springing]];
  }
  if (b.kind === 'girder') return [];
  const n = 5;
  const pier = 3.5;
  const half = (b.span - (n - 1) * pier) / n / 2;
  const springing = b.waterLevel + 0.6;
  return Array.from({ length: n }, (_, i) => {
    const c = -b.span / 2 + half + i * (2 * half + pier);
    const lowest = Math.min(top(c - half), top(c), top(c + half));
    return [c, half, springing, Math.max(1.5, Math.min(half * 0.7, lowest - 1.4 - springing))] as Arch;
  });
}

/** The bridge's body in side view: the deck's top, down to its foot, with the arches cut up from below. */
function body(b: Bridge, top: (x: number) => number, from: number, to: number, foot: number, cut: Arch[]): Array<[number, number]> {
  const pts: Array<[number, number]> = along(b, top, 0, from, to);
  pts.push([to, foot]);
  for (const [c, half, spring, rise] of [...cut].sort((p, q) => q[0] - p[0])) {
    pts.push([c + half, foot], [c + half, spring]);
    for (let k = 1; k < 16; k++) {
      const t = (k / 16) * Math.PI;
      pts.push([c + half * Math.cos(t), spring + rise * Math.sin(t)]);
    }
    pts.push([c - half, spring], [c - half, foot]);
  }
  pts.push([from, foot]);
  return pts;
}

function parapets(b: Bridge, top: (x: number) => number, from: number, to: number, height: number, thick: number): THREE.BufferGeometry[] {
  const line = along(b, top, 0, from, to);
  const outline: Array<[number, number]> = [...line.map(([x, y]) => [x, y + height] as [number, number]), ...[...line].reverse()];
  return [-1, 1].map((side) => extrude(outline, thick, side * (b.width / 2 + thick / 2)));
}

/** A wrought-iron lattice girder along one side over the water: chords, posts and diagonals. */
function girder(b: Bridge, top: (x: number) => number, side: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const z = side * (b.width / 2 + 0.3);
  const h = 3;
  const x0 = -b.span / 2 - 4;
  const x1 = b.span / 2 + 4;
  const bar = (ax: number, ay: number, bx: number, by: number, t: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    const g = new THREE.BoxGeometry(len, t, t);
    g.rotateZ(Math.atan2(by - ay, bx - ax));
    g.translate((ax + bx) / 2, (ay + by) / 2, z);
    out.push(g);
  };
  const step = 3;
  for (let x = x0; x < x1 - 0.1; x += step) {
    const xa = x;
    const xb = Math.min(x1, x + step);
    bar(xa, top(xa) - 0.2, xb, top(xb) - 0.2, 0.35); // bottom chord
    bar(xa, top(xa) + h, xb, top(xb) + h, 0.35); // top chord
    bar(xa, top(xa) - 0.2, xa, top(xa) + h, 0.18);
    bar(xa, top(xa) - 0.2, xb, top(xb) + h, 0.1);
    bar(xa, top(xa) + h, xb, top(xb) - 0.2, 0.1);
  }
  bar(x1, top(x1) - 0.2, x1, top(x1) + h, 0.25);
  return out;
}

export function createBridges(bridges: readonly Bridge[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'bridges';
  const lamps: Lamp[] = [];
  for (const b of bridges) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    g.rotation.y = -b.angle;
    const top = deckProfile(b);
    const L = b.length / 2;
    const foot = b.kind === 'humpback' ? Math.min(-0.3, b.waterLevel - 1) : b.waterLevel - 2;
    const stone: THREE.BufferGeometry[] = [];
    const iron: THREE.BufferGeometry[] = [];
    if (b.kind === 'girder') {
      // Embanked approaches in stone on the land, iron over the water.
      stone.push(extrude(body(b, top, -L, -b.span / 2 - 4, foot, []), b.width + 1));
      stone.push(extrude(body(b, top, b.span / 2 + 4, L, foot, []), b.width + 1));
      stone.push(...parapets(b, top, -L, -b.span / 2 - 4, 1.1, 0.5), ...parapets(b, top, b.span / 2 + 4, L, 1.1, 0.5));
      // The deck slab, and the piers: pairs of cast-iron columns in the river.
      const slab = along(b, top, 0, -b.span / 2 - 4, b.span / 2 + 4);
      iron.push(extrude([...slab, ...[...slab].reverse().map(([x, y]) => [x, y - 0.8] as [number, number])], b.width + 0.6));
      for (const x of [-b.span / 4, 0, b.span / 4]) {
        for (const z of [-b.width / 2, b.width / 2]) {
          const h = top(x) - 0.8 - (b.waterLevel - 1);
          iron.push(new THREE.CylinderGeometry(0.7, 0.9, h, 14).translate(x, b.waterLevel - 1 + h / 2, z));
        }
        iron.push(new THREE.BoxGeometry(1.2, 0.8, b.width).translate(x, top(x) - 1.2, 0));
      }
      for (const side of [-1, 1]) iron.push(...girder(b, top, side));
    } else {
      stone.push(extrude(body(b, top, -L, L, foot, arches(b, top)), b.width + 0.8));
      stone.push(...parapets(b, top, -L, L, b.kind === 'humpback' ? 1.0 : 1.15, 0.45));
      // Cutwaters on the piers, pointed upstream and down.
      if (b.kind === 'stoneArches') {
        const a = arches(b, top);
        for (let i = 0; i < a.length - 1; i++) {
          const x = (a[i]![0] + a[i]![1] + a[i + 1]![0] - a[i + 1]![1]) / 2;
          for (const side of [-1, 1]) {
            const cut = new THREE.ConeGeometry(1.75, 2.4, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1).rotateX((side * Math.PI) / 2);
            cut.translate(x, b.waterLevel + 1.2, side * (b.width / 2 + 1.6));
            stone.push(cut.toNonIndexed());
          }
        }
      }
    }
    // The roadway: a strip of setts on the deck.
    const road = along(b, top, 0.03);
    const roadway = extrude([...road, ...[...road].reverse().map(([x, y]) => [x, y - 0.05] as [number, number])], b.width);
    const merge = (list: THREE.BufferGeometry[], m: THREE.Material) => {
      for (const geometry of list) g.add(new THREE.Mesh(geometry, m));
    };
    merge(stone, STONE);
    merge(iron, IRON);
    g.add(new THREE.Mesh(roadway, ROAD));
    group.add(g);
    // Lamps on the parapets.
    const spacing = b.kind === 'humpback' ? b.length - 6 : 22;
    for (let x = -L + 3; x <= L - 3 + 0.01; x += spacing) {
      for (const side of [-1, 1]) {
        const lx = b.x + x * Math.cos(b.angle) - side * (b.width / 2 + 0.25) * Math.sin(b.angle);
        const lz = b.z + x * Math.sin(b.angle) + side * (b.width / 2 + 0.25) * Math.cos(b.angle);
        lamps.push({ x: lx, y: top(x) + 3.6, z: lz, ground: top(x), pool: 4 });
      }
    }
    // Posts for the lamps.
    for (let x = -L + 3; x <= L - 3 + 0.01; x += spacing) {
      for (const side of [-1, 1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.4, 6).translate(x, top(x) + 1.7, side * (b.width / 2 + 0.25)), IRON));
    }
  }
  group.add(createLamps(lamps));
  return group;
}
