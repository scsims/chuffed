import * as THREE from 'three/webgpu';
import { besideWall, mulberry32, PORT, PROMENADE, range, SEA_LEVEL, wallAt, type PortHarbour, type Rng, type SeaFront, type ShorePoint } from '../world';
import { MeshBuilder, streetSurface, worldQuad, type V3 } from './cityMesh';
import { drifter } from './harbourMesh';
import { Kit, M, paint } from './kit';
import { GASLIGHT, glowAtNight } from './lighting';
import { hull } from './shipModel';
import { beachAt } from './shoreMesh';

/**
 * What stands along each seaside town's front (`src/world/seaside.ts`): the
 * road and the flagged promenade, with their lamps, benches and shelters;
 * the resort's pier, bandstand and bathing huts; boats drawn up on the sand;
 * and the port's harbour, with its two piers, its quay and its boats.
 */

const P = {
  white: paint(0xeeeae0, 0.6),
  cream: paint(0xe6dcc0, 0.7),
  green: paint(0x4f7a6c, 0.6),
  roof: paint(0x7fa396, 0.55),
  timber: paint(0x8d7d66, 0.9),
  seat: paint(0x5d4a34, 0.8),
  stone: paint(0x9b958a, 0.95),
  ironwork: paint(0x5f7f86, 0.6, 0.2),
  tan: paint(0x7a4a32, 0.9, 0, THREE.DoubleSide),
  inside: paint(0xb59a72, 0.85, 0, THREE.DoubleSide),
  boxes: paint(0x6b5a42, 0.9),
  net: paint(0x4a4636, 1),
  light: glowAtNight(paint(0xe8dcb0, 0.3), GASLIGHT, 4),
  windows: glowAtNight(paint(0x44545a, 0.25, 0.2), GASLIGHT, 0.5),
};
/** A place, and which way it faces if it does. */
type Spot = { x: number; z: number; heading: number };

/** The bathing huts' and the rowing boats' paints. */
const GAY = [0xc8493f, 0x3f6f9a, 0xe2c25a, 0x4e8a66, 0xe9e4d6, 0xc97f4a].map((c) => paint(c, 0.75, 0, THREE.DoubleSide));

const turned = (p: { x: number; z: number }, heading: number, y = 0) => new THREE.Matrix4().makeTranslation(p.x, y, p.z).multiply(new THREE.Matrix4().makeRotationY(-heading));

/** A pitched roof over a box: its ridge along x. */
function gable(length: number, depth: number, rise: number): THREE.BufferGeometry {
  const s = new THREE.Shape([new THREE.Vector2(-depth / 2, 0), new THREE.Vector2(depth / 2, 0), new THREE.Vector2(0, rise)]);
  return new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2).rotateY(Math.PI / 2);
}
/** A pyramid roof, square to the axes. */
const pyramid = (width: number, depth: number, rise: number) => new THREE.ConeGeometry(Math.SQRT1_2, rise, 4).rotateY(Math.PI / 4).scale(width, 1, depth).translate(0, rise / 2, 0);

/** Furniture in lengths of this much of the front, so that what's out of sight is skipped, m. */
const LENGTH = 320;

export function createSeaside(fronts: SeaFront[], seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'seaside';
  const rng = mulberry32((seed ^ 0x5ea51de) >>> 0);
  const flags = streetSurface('pavement');
  const setts = streetSurface('setts');
  const build = (kit: Kit, name: string) => {
    const g = new THREE.Group();
    g.name = name;
    kit.build(g);
    group.add(g);
  };
  for (const front of fronts) {
    const kits = new Map<number, Kit>();
    const kitFor = (p: { x: number }) => {
      const k = Math.floor(p.x / LENGTH);
      let kit = kits.get(k);
      if (!kit) kits.set(k, (kit = new Kit()));
      return kit;
    };
    for (let i = 0; i < front.wall.length - 1; i += 32) {
      for (const mesh of surfaces(front.wall, i, flags, setts)) group.add(mesh);
    }
    furniture(front, kitFor, rng);
    for (const kit of kits.values()) build(kit, `seaside:${front.town}`);
    if (front.pier) {
      const kit = new Kit();
      pier(kit, front.pier);
      build(kit, 'seaside:pier');
    }
    if (front.harbour) {
      const kit = new Kit();
      harbour(kit, front.harbour, rng);
      build(kit, 'seaside:harbour');
    }
  }
  return group;
}

/** The road and the promenade along a length of the wall, from a point of it; along a quay, setts to its edge. */
function surfaces(wall: ShorePoint[], from: number, flags: THREE.Material, setts: THREE.Material): THREE.Mesh[] {
  const [paved, road] = [new MeshBuilder(), new MeshBuilder()];
  const at = (p: ShorePoint, inland: number, y: number): V3 => {
    const q = besideWall(wallAt(wall, p.c), 0, inland);
    return [q.x, y, q.z];
  };
  const strip = (m: MeshBuilder, a: ShorePoint, b: ShorePoint, near: number, far: number, y: number, tint: number) => worldQuad(m, at(a, far, y), at(a, near, y), at(b, near, y), at(b, far, y), tint);
  for (let i = from; i < Math.min(from + 32, wall.length - 1); i++) {
    const [a, b] = [wall[i]!, wall[i + 1]!];
    if (b.c - a.c > 150) continue;
    if (a.kind === 'quay' || b.kind === 'quay') {
      strip(road, a, b, 0, PORT.quay, 0.07, 0.95);
      continue;
    }
    strip(paved, a, b, 0.1, PROMENADE.kerb, 0.16, 1.12);
    // (On under the first row's pavements, which stand where their own streets put them.)
    strip(road, a, b, PROMENADE.kerb, PROMENADE.road + 9, 0.05, 0.9);
    const [k0, k1] = [at(a, PROMENADE.kerb, 0.16), at(b, PROMENADE.kerb, 0.16)];
    paved.quad([k1[0], 0, k1[2]], [k0[0], 0, k0[2]], k0, k1, [0, 0, 1, 1], 0.8);
  }
  return ([[paved, flags], [road, setts]] as const).flatMap(([m, material]) => {
    if (m.empty) return [];
    const mesh = new THREE.Mesh(m.build(), material);
    mesh.name = 'seaside:promenade';
    mesh.receiveShadow = true;
    return [mesh];
  });
}

/** Lamps, benches, shelters, the bandstand, the huts and the boats on the sand. */
function furniture(front: SeaFront, kitFor: (p: { x: number }) => Kit, rng: Rng): void {
  const { wall } = front;
  const taken = [...front.shelters.map((s) => ({ ...s, r: 6 })), ...(front.bandstand ? [{ ...front.bandstand, r: 9 }] : []), ...(front.pier ? [{ ...front.pier, r: 11 }] : [])];
  const free = (p: { x: number; z: number }) => taken.every((t) => Math.hypot(t.x - p.x, t.z - p.z) > t.r);
  for (let i = 1; i < wall.length - 1; i++) {
    const p = wall[i]!;
    if (p.kind === 'quay') continue;
    const at = wallAt(wall, p.c);
    if (i % 3 === 0) {
      const l = besideWall(at, 0, 15.8);
      if (free(l)) kitFor(l).lampPost(l.x, l.z, 4.4);
    }
    if (i % 2 === 0) {
      const b = besideWall(at, 4, 2.6);
      if (free(b)) bench(kitFor(b), turned(b, at.heading));
    }
  }
  for (const s of front.shelters) shelter(kitFor(s), turned(s, s.heading - Math.PI / 2));
  if (front.bandstand) bandstand(kitFor(front.bandstand), turned(front.bandstand, 0));
  for (const h of front.huts) hut(kitFor(h), turned(h, h.heading), GAY[h.paint % GAY.length]!);
  for (const b of front.boats) {
    const out = Math.max(6, Math.min(60, b.z - nearestZ(wall, b.x)));
    rowingBoat(kitFor(b), turned(b, b.heading, beachAt(out) + 0.35), GAY[Math.floor(rng() * GAY.length)]!, rng);
  }
}

const nearestZ = (wall: ShorePoint[], x: number) => wall.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a)).z;

/** A slatted seat on iron ends, looking out to sea (+z). */
function bench(kit: Kit, m: THREE.Matrix4): void {
  kit.box(P.seat, [0, 0.6, 0], [2, 0.06, 0.46], m);
  kit.box(P.seat, [0, 0.95, -0.25], [2, 0.36, 0.05], m);
  for (const x of [-0.85, 0.85]) kit.box(M.iron, [x, 0.37, -0.03], [0.06, 0.42, 0.44], m);
}

/** A seaside shelter: a hipped roof on iron posts over a glazed partition, seats both sides. */
function shelter(kit: Kit, m: THREE.Matrix4): void {
  const [l, d] = [7.5, 3.4];
  kit.box(P.stone, [0, 0.2, 0], [l, 0.14, d], m);
  for (const x of [-1, -0.33, 0.33, 1]) for (const z of [-1, 1]) kit.post(P.green, [(x * (l - 0.5)) / 2, 0.2, (z * (d - 0.4)) / 2], 0.05, 2.5, 6, m);
  kit.box(P.white, [0, 0.75, 0], [l - 1, 1, 0.1], m);
  kit.box(P.windows, [0, 1.85, 0], [l - 1, 1.2, 0.05], m);
  for (const x of [-1, 1]) kit.box(P.white, [(x * (l - 1)) / 2, 1.45, 0], [0.1, 2.5, 2], m);
  for (const z of [-0.4, 0.4]) kit.box(P.seat, [0, 0.65, z], [l - 1.2, 0.07, 0.5], m);
  kit.box(P.white, [0, 2.75, 0], [l + 0.6, 0.16, d + 0.6], m);
  kit.add(P.roof, pyramid(l + 0.8, d + 0.8, 1.1).translate(0, 2.8, 0), m);
}

/** An octagonal bandstand on a stone plinth. */
function bandstand(kit: Kit, m: THREE.Matrix4): void {
  kit.post(P.stone, [0, 0, 0], 4.9, 1.1, 8, m);
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) * Math.PI) / 4;
    const b = ((k + 1.5) * Math.PI) / 4;
    const [x, z, x1, z1] = [Math.cos(a) * 4.4, Math.sin(a) * 4.4, Math.cos(b) * 4.4, Math.sin(b) * 4.4];
    kit.post(P.green, [x, 1.1, z], 0.08, 3.4, 8, m);
    if (k !== 5) for (const y of [1.6, 2.05]) kit.bar(P.white, [x, y, z], [x1, y, z1], 0.06, m);
    kit.bar(P.white, [x, 4.35, z], [x1, 4.35, z1], 0.3, m);
  }
  kit.post(P.roof, [0, 4.5, 0], 5.3, 1.5, 8, m, 1.6);
  kit.post(P.roof, [0, 6, 0], 1.6, 1.2, 8, m, 0.1);
  kit.post(P.white, [0, 7.1, 0], 0.06, 1, 6, m);
}

/** A bathing hut on its stilts under the wall: boarded and painted, its door to the sea. */
function hut(kit: Kit, m: THREE.Matrix4, colour: THREE.Material): void {
  const floor = beachAt(4.4) + 0.55;
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.box(P.timber, [x, floor - 0.6, z * 1.1], [0.14, 1.4, 0.14], m);
  kit.box(P.timber, [0, floor, 0.35], [2.4, 0.1, 3.4], m);
  kit.box(colour, [0, floor + 1.1, 0], [2.3, 2.1, 2.5], m);
  kit.add(P.white, gable(2.9, 2.6, 0.85).rotateY(Math.PI / 2).translate(0, floor + 2.15, 0), m);
  kit.box(P.white, [0, floor + 0.95, 1.27], [0.85, 1.8, 0.05], m);
  kit.box(P.timber, [0, floor - 0.35, 2.2], [1, 0.12, 0.35], m);
}

function rowingBoat(kit: Kit, m: THREE.Matrix4, colour: THREE.Material, rng: Rng): void {
  const heel = new THREE.Matrix4().makeRotationX((rng() < 0.5 ? 1 : -1) * 0.22);
  const at = m.clone().multiply(heel);
  const shell = (s: number) => new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(2.2 * s, 0.62 * s, 0.78 * s).translate(0, 0.35, 0);
  kit.add(colour, shell(1), at);
  kit.add(P.inside, shell(0.94).translate(0, 0.03, 0), at);
  for (const x of [-0.8, 0.1, 0.95]) kit.box(P.timber, [x, 0.22, 0], [0.22, 0.05, 1.3], at);
}

/** The pier: an iron trestle out over the sands and the sea, decked and railed, with a pavilion at its head. */
function pier(kit: Kit, at: Spot & { length: number }): void {
  const m = turned(at, at.heading);
  const { length } = at;
  const [W, TOP, FOOT] = [8, 1.1, SEA_LEVEL - 5];
  const large = length > 220;
  const head = { x0: length - (large ? 46 : 26), w: large ? 32 : 20 };
  /** The deck between two distances out, `w` wide, on its columns. */
  const deck = (x0: number, x1: number, w: number) => {
    kit.box(P.timber, [(x0 + x1) / 2, TOP - 0.1, 0], [x1 - x0, 0.2, w], m);
    for (const z of [-1, 1]) kit.box(P.ironwork, [(x0 + x1) / 2, TOP - 0.45, z * (w / 2 - 0.4)], [x1 - x0, 0.5, 0.18], m);
    const across = Math.max(2, Math.round(w / 6));
    for (let x = x0 + 5; x < x1; x += 10) {
      kit.box(P.ironwork, [x, TOP - 0.45, 0], [0.2, 0.4, w - 0.4], m);
      const zs = Array.from({ length: across + 1 }, (_, k) => (k / across - 0.5) * (w - 1));
      zs.forEach((z, k) => {
        kit.post(P.ironwork, [x, FOOT, z], 0.17, TOP - 0.5 - FOOT, 8, m);
        if (k > 0 && (k === 1 || k === across)) {
          kit.bar(P.ironwork, [x, SEA_LEVEL + 0.6, zs[k - 1]!], [x, TOP - 0.7, z], 0.07, m);
          kit.bar(P.ironwork, [x, TOP - 0.7, zs[k - 1]!], [x, SEA_LEVEL + 0.6, z], 0.07, m);
        }
      });
    }
  };
  /** Railings from one point of the deck to another. */
  const rail = (a: [number, number], b: [number, number]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const y of [0.5, 1.1]) kit.bar(P.white, [a[0], TOP + y, a[1]], [b[0], TOP + y, b[1]], 0.06, m);
    for (let d = 0; d <= l; d += 2.5) kit.box(P.white, [a[0] + ((b[0] - a[0]) * d) / l, TOP + 0.55, a[1] + ((b[1] - a[1]) * d) / l], [0.07, 1.1, 0.07], m);
  };
  deck(-1, head.x0, W);
  deck(head.x0, length, head.w);
  for (const z of [-1, 1]) {
    rail([0.5, z * (W / 2 - 0.1)], [head.x0, z * (W / 2 - 0.1)]);
    rail([head.x0, z * (W / 2 - 0.1)], [head.x0, z * (head.w / 2 - 0.1)]);
    rail([head.x0, z * (head.w / 2 - 0.1)], [length - 0.1, z * (head.w / 2 - 0.1)]);
  }
  rail([length - 0.1, -head.w / 2 + 0.1], [length - 0.1, head.w / 2 - 0.1]);
  // Up on to it from the promenade, between its two toll houses.
  for (const [k, x] of [-1.6, -2.3, -3].entries()) kit.box(P.stone, [x, (TOP - 0.28 * (k + 1)) / 2, 0], [0.75, TOP - 0.28 * (k + 1), W - 2], m);
  for (const z of [-1, 1]) {
    kit.box(P.cream, [-2, 1.9, z * 5.6], [3.6, 3.8, 3.4], m);
    for (const s of [-1, 1]) kit.box(P.windows, [-2 + s * 1.82, 2.1, z * 5.6], [0.06, 1.2, 1.8], m);
    kit.box(P.white, [-2, 3.85, z * 5.6], [4.1, 0.2, 3.9], m);
    kit.add(P.roof, pyramid(4, 3.8, 2.4).translate(-2, 3.9, z * 5.6), m);
    kit.post(P.white, [-2, 6.1, z * 5.6], 0.05, 1.4, 6, m);
  }
  kit.box(P.green, [-2, 4.1, 0], [0.18, 0.7, 7.8], m);
  // Lamps down both sides, seats down the middle.
  const spot = new THREE.Vector3();
  for (let x = 14; x < length - 4; x += 22) {
    const w = x > head.x0 ? head.w : W;
    for (const z of [-1, 1]) {
      kit.post(P.green, [x, TOP, z * (w / 2 - 0.35)], 0.07, 3.6, 6, m, 0.05);
      kit.box(M.lantern, [x, TOP + 3.8, z * (w / 2 - 0.35)], [0.3, 0.4, 0.3], m);
      spot.set(x, 0, z * (w / 2 - 0.35)).applyMatrix4(m);
      kit.lamps.push({ x: spot.x, y: TOP + 3.8, z: spot.z, ground: TOP, pool: 6, halo: 2 });
    }
  }
  for (let x = 9; x < head.x0 - 6; x += 14) {
    kit.box(P.seat, [x, TOP + 0.45, 0], [3, 0.07, 1], m);
    kit.box(P.seat, [x, TOP + 0.75, 0], [3, 0.6, 0.07], m);
    for (const e of [-1.3, 1.3]) kit.box(P.ironwork, [x + e, TOP + 0.22, 0], [0.07, 0.44, 0.9], m);
  }
  // The pavilion.
  const [pl, pw, ph] = large ? [28, 18, 5.4] : [14, 11, 4];
  const px = (head.x0 + length) / 2;
  kit.box(P.cream, [px, TOP + ph / 2, 0], [pl, ph, pw], m);
  kit.box(P.windows, [px, TOP + ph * 0.5, 0], [pl - 2, ph * 0.42, pw + 0.08], m);
  kit.box(P.windows, [px, TOP + ph * 0.5, 0], [pl + 0.08, ph * 0.42, pw - 2], m);
  for (let x = -pl / 2 + 2.6; x < pl / 2 - 1; x += 2.6) kit.box(P.white, [px + x, TOP + ph * 0.5, 0], [0.22, ph * 0.46, pw + 0.16], m);
  for (let z = -pw / 2 + 2.6; z < pw / 2 - 1; z += 2.6) kit.box(P.white, [px, TOP + ph * 0.5, z], [pl + 0.16, ph * 0.46, 0.22], m);
  kit.box(P.white, [px, TOP + ph + 0.15, 0], [pl + 1.6, 0.3, pw + 1.6], m);
  kit.add(P.roof, pyramid(pl + 0.6, pw + 0.6, ph * 0.5).translate(px, TOP + ph + 0.3, 0), m);
  const dome = large ? 4.2 : 2.6;
  kit.post(P.cream, [px, TOP + ph + 0.3, 0], dome * 0.95, ph * 0.45, 12, m);
  kit.add(P.roof, new THREE.SphereGeometry(dome, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(px, TOP + ph * 1.45 + 0.3, 0), m);
  kit.post(P.white, [px, TOP + ph * 1.45 + 0.2 + dome, 0], 0.07, 3, 6, m);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const c: V3 = [px + (x * pl) / 2, TOP, (z * pw) / 2];
    kit.post(P.cream, c, 1.5, ph + 1.5, 8, m);
    kit.post(P.roof, [c[0], TOP + ph + 1.5, c[2]], 1.9, 2.6, 8, m, 0.05);
  }
}

/** A fishing port's harbour: the piers with a light on the head of each, the quay, the drifters and the luggers. */
function harbour(kit: Kit, h: PortHarbour, rng: Rng): void {
  const [TOP, FOOT] = [1.1, SEA_LEVEL - 6];
  const wall = (a: { x: number; z: number }, b: { x: number; z: number }, width: number, top: number, bottom: number) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const m = turned({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, Math.atan2(b.z - a.z, b.x - a.x));
    kit.box(P.stone, [0, (top + bottom) / 2, 0], [len + width, top - bottom, width], m);
  };
  const o = h.origin;
  h.piers.forEach((p, k) => {
    /** Which way's outside: west of the west pier, east of the east. */
    const e = k === 0 ? -1 : 1;
    const [root, elbow, head] = p.path as [Spot, Spot, Spot];
    wall(root, elbow, p.width, TOP, FOOT);
    wall(elbow, head, p.width, TOP, FOOT);
    const off = (q: { x: number; z: number }, along: number, out: number) => besideWall({ ...q, y: 0, heading: o.heading }, along, -out);
    const side = p.width / 2 - 0.5;
    // The parapet to the weather, along the outside and round the turn.
    wall(off(root, e * side, 0), off(elbow, e * side, side), 1, TOP + 1.5, TOP - 0.1);
    wall(off(elbow, e * side, side), off(head, 0, side), 1, TOP + 1.5, TOP - 0.1);
    const at = turned(head, o.heading);
    kit.post(P.white, [0, TOP, 0], 1.9, 7.5, 16, at, 1.35);
    kit.post(k ? GAY[0]! : P.green, [0, TOP + 7.5, 0], 1.9, 0.3, 16, at);
    kit.post(P.light, [0, TOP + 7.8, 0], 0.9, 1.4, 12, at);
    kit.add(M.black, new THREE.ConeGeometry(1.25, 0.9, 12).translate(0, TOP + 9.6, 0), at);
    kit.lamps.push({ x: head.x, y: TOP + 8.5, z: head.z, ground: TOP, pool: 10, halo: 4 });
    const reach = Math.hypot(elbow.x - root.x, elbow.z - root.z);
    for (let d = 14; d < reach; d += 11) {
      const q = off(root, -e * (side - 0.2), d);
      kit.post(M.black, [q.x, TOP, q.z], 0.2, 0.55, 8);
    }
    for (let d = 30; d < reach - 8; d += 42) {
      const q = off(root, e * (side - 0.9), d);
      kit.post(M.iron, [q.x, TOP, q.z], 0.09, 4, 6, undefined, 0.055);
      kit.box(M.lantern, [q.x, TOP + 4.2, q.z], [0.32, 0.42, 0.32]);
      kit.lamps.push({ x: q.x, y: TOP + 4.2, z: q.z, ground: TOP, pool: 6, halo: 2 });
    }
  });
  const Q = turned(o, o.heading);
  for (let x = -PORT.half + 8; x < PORT.half - 5; x += 9) kit.post(M.black, [x, 0.05, -0.9], 0.22, 0.6, 10, Q);
  for (let x = -PORT.half + 18; x < PORT.half; x += 38) {
    const l = besideWall(o, x, 4);
    kit.lampPost(l.x, l.z);
    // Ladders down the quay's face.
    for (const z of [-0.22, 0.22]) kit.box(M.iron, [x + 6 + z, -3, 0.75], [0.06, 6.4, 0.06], Q);
    for (let y = -5.8; y < 0; y += 0.4) kit.box(M.iron, [x + 6, y, 0.75], [0.44, 0.05, 0.05], Q);
  }
  // Boxes of the catch before the market; nets and floats in heaps by the lofts.
  for (let x = -58; x < 20; x += range(rng, 4, 9)) {
    const n = 2 + Math.floor(rng() * 5);
    kit.box(P.boxes, [x, 0.05 + n * 0.15, -range(rng, 5, 9)], [0.9, n * 0.3, 0.6], Q);
  }
  for (const [x0, x1] of [[-118, -68], [86, 124]] as const) {
    for (let x = x0; x < x1; x += range(rng, 6, 12)) kit.add(P.net, new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(range(rng, 0.9, 1.7), range(rng, 0.4, 0.8), range(rng, 0.7, 1.2)).translate(x, 0.05, -range(rng, 9, 15)), Q);
  }
  for (const b of h.boats) {
    if (b.length > 18) drifter(kit, turned(b, b.heading, SEA_LEVEL - 2.2), b.length, rng);
    else lugger(kit, turned(b, b.heading, SEA_LEVEL - 1.1), b.length, GAY[Math.floor(rng() * GAY.length)]!);
  }
}

/** A small sailing lugger, her tan sails stowed along their yards. */
function lugger(kit: Kit, m: THREE.Matrix4, length: number, colour: THREE.Material): void {
  const deckAt = hull(kit, m, { length, beam: length * 0.3, depth: 2, draught: 1.1, aft: true });
  for (const [u, h] of [[0.72, 7.5], [0.16, 5.5]] as const) {
    const x = (u - 0.5) * length;
    const y = deckAt(u) - 0.05;
    kit.post(M.mast, [x, y, 0], 0.1, h, 7, m, 0.06);
    kit.add(P.tan, new THREE.CylinderGeometry(0.16, 0.2, h * 0.62, 7).rotateZ(Math.PI / 2 - 0.12).translate(x - 0.4, y + 1.5, 0.25), m);
  }
  const y = deckAt(0.4) - 0.05;
  kit.box(colour, [-length * 0.1, y + 0.3, 0], [length * 0.24, 0.6, length * 0.14], m);
}
