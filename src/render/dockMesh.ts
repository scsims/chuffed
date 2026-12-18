import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, range, type Docks, type Rng } from '../world';
import { createLamps, GASLIGHT, glowAtNight, OIL, type Lamp } from './lighting';

/**
 * The docks' furniture, in the docks' frame (x along the line, z south):
 *
 * - electric level-luffing cranes on portals that straddle the quay roads,
 *   their jibs swung out over the ships;
 * - cargo steamers and a coaster moored along the quays: black hulls with
 *   red bottoms, three-island profiles, derricks, funnels in company colours;
 * - the swing bridge carrying the quay road over the entrance channel;
 * - bollards, crane rails, the cobbled quay road, and lamps.
 *
 * Every part of one material is merged into one mesh.
 */

type V3 = [number, number, number];

const paint = (color: number, roughness = 0.75, metalness = 0, side: THREE.Side = THREE.FrontSide) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, side });

export const M = {
  crane: paint(0x2c2e30, 0.6, 0.35),
  craneHouse: paint(0x5c605f, 0.7, 0.2),
  iron: paint(0x24282a, 0.6, 0.3),
  rail: paint(0x6d6a64, 0.4, 0.7),
  setts: paint(0x4e4b46, 0.9),
  hullBlack: paint(0x19191a, 0.55, 0.1, THREE.DoubleSide),
  hullRed: paint(0x6a2318, 0.7, 0, THREE.DoubleSide),
  bootTop: paint(0xcfcabd, 0.6, 0, THREE.DoubleSide),
  deck: paint(0x5e5040, 0.85, 0, THREE.DoubleSide),
  house: paint(0xcfc4a6, 0.7),
  hatch: paint(0x3a3f35, 0.9),
  mast: paint(0x8a6a3e, 0.6),
  black: paint(0x111111, 0.6),
  lifeboat: paint(0xe3ded2, 0.6),
  bridge: paint(0x3e4a4c, 0.55, 0.4),
  glass: glowAtNight(paint(0x1d2224, 0.2, 0.3), OIL, 0.35),
  lantern: glowAtNight(paint(0xd9d2bc, 0.3), GASLIGHT, 1.5),
};

/** Funnel colours: body, band (or null), top. */
const FUNNELS: Array<[number, number | null, number]> = [
  [0x1a1a1a, 0xb02a1e, 0x1a1a1a],
  [0xc9a66b, null, 0x161616],
  [0xa8321f, null, 0x161616],
  [0x1a1a1a, 0xe6e1d4, 0x1a1a1a],
  [0x3d5a78, 0xe6e1d4, 0x161616],
];

/** Collects pieces by material, then merges each material's into one mesh. */
export class Kit {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  readonly lamps: Lamp[] = [];

  add(m: THREE.Material, g: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
    let geometry = g.index ? g.toNonIndexed() : g;
    if (geometry !== g) g.dispose();
    for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
    geometry.clearGroups();
    if (matrix) geometry = geometry.applyMatrix4(matrix);
    let list = this.parts.get(m);
    if (!list) this.parts.set(m, (list = []));
    list.push(geometry);
  }

  box(m: THREE.Material, at: V3, size: V3, matrix?: THREE.Matrix4): void {
    this.add(m, new THREE.BoxGeometry(...size).translate(...at), matrix);
  }

  /** A square bar from a to b. */
  bar(m: THREE.Material, a: V3, b: V3, thick: number, matrix?: THREE.Matrix4): void {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const g = new THREE.BoxGeometry(thick, thick, d.length());
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    this.add(m, g, matrix);
  }

  /** An upright cylinder standing on `at`. */
  post(m: THREE.Material, at: V3, radius: number, height: number, segments = 10, matrix?: THREE.Matrix4, top = radius): void {
    this.add(m, new THREE.CylinderGeometry(top, radius, height, segments).translate(at[0], at[1] + height / 2, at[2]), matrix);
  }

  /** A lamp post with its lantern, its light falling on the quay. */
  lampPost(x: number, z: number, height = 4.6): void {
    this.post(M.iron, [x, 0, z], 0.09, height, 6, undefined, 0.055);
    this.box(M.lantern, [x, height + 0.2, z], [0.32, 0.42, 0.32]);
    this.add(M.iron, new THREE.ConeGeometry(0.26, 0.22, 4).rotateY(Math.PI / 4).translate(x, height + 0.52, z));
    this.lamps.push({ x, y: height + 0.2, z, ground: 0, pool: 6, halo: 2 });
  }

  build(group: THREE.Group): void {
    for (const [m, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, m);
      mesh.name = `docks:${(m as THREE.MeshStandardMaterial).color?.getHexString() ?? 'part'}`;
      group.add(mesh);
    }
    if (this.lamps.length > 0) group.add(createLamps(this.lamps));
  }
}

const rotY = (a: number) => new THREE.Matrix4().makeRotationY(a);
const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

export function createDocksMesh(docks: Docks, seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'docks';
  group.position.set(docks.origin.x, 0, docks.origin.z);
  group.rotation.y = -docks.origin.heading;
  const kit = new Kit();
  const rng = mulberry32((seed ^ 0x2d0c5) >>> 0);
  const { basin, channel, roads } = docks;

  // ---- Cranes, on rails along each quay ----
  const north = { centre: (roads.warehouse + roads.north) / 2, half: 5.75, toWater: 0 };
  const south = { centre: roads.south, half: 2.9, toWater: Math.PI };
  for (const q of [north, south]) {
    for (const side of [-1, 1]) kit.box(M.rail, [(basin.x0 + (q === south ? channel.x0 : basin.x1)) / 2, 0.06, q.centre + side * q.half], [(q === south ? channel.x0 : basin.x1) - basin.x0 - 4, 0.12, 0.16]);
  }
  const craneRow = (q: typeof north, x0: number, x1: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / n + range(rng, -6, 6);
      crane(kit, x, q.centre, q.half, q.toWater + range(rng, -0.6, 0.6), range(rng, 0.55, 0.95), range(rng, 1.5, 9), rng);
    }
  };
  craneRow(north, basin.x0 + 6, basin.x1 - 6, 6);
  craneRow(south, basin.x0 + 6, channel.x0 - 10, 4);

  // ---- Bollards along the quay edges ----
  for (let x = basin.x0 + 6; x < basin.x1 - 4; x += 14) kit.post(M.black, [x, 0, basin.z0 - 0.7], 0.22, 0.6, 10);
  for (let x = basin.x0 + 6; x < channel.x0 - 4; x += 14) kit.post(M.black, [x, 0, basin.z1 + 0.7], 0.22, 0.6, 10);

  // ---- Ships, bows any way round, moored to each quay ----
  const moor = (x: number, quay: 'north' | 'south', spec: ShipSpec) => {
    const z = quay === 'north' ? basin.z0 + spec.beam / 2 + 0.8 : basin.z1 - spec.beam / 2 - 0.8;
    const flip = rng() < 0.5 ? Math.PI : 0;
    ship(kit, at(x, docks.waterLevel - spec.draught, z).multiply(rotY(flip)), spec, rng);
  };
  const steamer = (length: number): ShipSpec => ({ length, beam: length * 0.145, depth: length * 0.082, draught: length * 0.05, aft: false });
  moor(basin.x0 + 64, 'north', steamer(range(rng, 86, 96)));
  moor(basin.x0 + 196, 'north', steamer(range(rng, 72, 82)));
  moor(basin.x0 + 48, 'south', { length: 52, beam: 8.6, depth: 4.6, draught: 2.9, aft: true });
  moor(basin.x0 + 175, 'south', steamer(range(rng, 78, 88)));

  // ---- The quay road, the swing bridge, and lamps ----
  const road = docks.quayRoad;
  const { bridge } = docks;
  kit.box(M.setts, [(road.x0 + bridge.x0) / 2, 0.04, road.z], [bridge.x0 - road.x0, 0.08, road.width]);
  kit.box(M.setts, [(bridge.x1 + road.x1) / 2, 0.04, road.z], [road.x1 - bridge.x1, 0.08, road.width]);
  swingBridge(kit, docks);

  for (let x = basin.x0 + 10; x < basin.x1 - 5; x += 30) kit.lampPost(x, basin.z0 - 1.6);
  for (let x = road.x0 + 8; x < bridge.x0 - 4; x += 30) kit.lampPost(x, road.z - road.width / 2 - 0.6);
  for (let x = basin.x0 - 20; x < road.x1; x += 40) if (x < channel.x0 - 4 || x > channel.x1 + 4) kit.lampPost(x, channel.z1 - 2.4);
  kit.lampPost(bridge.x0 - 1, road.z - road.width / 2 - 0.6);
  kit.lampPost(bridge.x1 + 1, road.z + road.width / 2 + 0.6);

  kit.build(group);
  return group;
}

// ---- Cranes ----------------------------------------------------------------------

/**
 * A level-luffing portal crane: four legs over the quay roads, a slewing
 * machinery house with its cab and counterweight, a lattice jib luffed up at
 * `luff` radians with its tie to the A-frame, and the hook hanging at `hookY`.
 */
function crane(kit: Kit, x: number, z: number, half: number, slew: number, luff: number, hookY: number, rng: Rng): void {
  const base = at(x, 0, z);
  const G = 2.6; // half the portal's length along the quay
  const TOP = 9;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      kit.box(M.crane, [sx * G, TOP / 2, sz * half], [0.55, TOP, 0.55], base);
      kit.box(M.crane, [sx * G, 0.3, sz * half], [1.7, 0.5, 0.7], base);
      kit.bar(M.crane, [sx * G, TOP - 3, sz * half], [sx * G, TOP - 0.5, sz * (half - 1.8)], 0.22, base);
    }
    kit.box(M.crane, [sx * G, TOP - 0.3, 0], [0.6, 1.0, 2 * half + 0.6], base);
    kit.bar(M.crane, [sx * G, 1.2, -half], [sx * G, TOP - 1, half], 0.18, base);
  }
  for (const sz of [-1, 1]) kit.box(M.crane, [0, TOP - 0.3, sz * half], [2 * G + 0.6, 1.0, 0.6], base);

  // The slewing works, built facing +z and turned.
  const w = base.clone().multiply(rotY(-slew));
  kit.post(M.crane, [0, TOP + 0.2, 0], 1.9, 0.6, 16, w);
  kit.box(M.craneHouse, [0, TOP + 2.6, -1], [4.2, 3.6, 5], w);
  kit.box(M.crane, [0, TOP + 4.5, -1], [4.5, 0.2, 5.3], w);
  kit.box(M.crane, [0, TOP + 1.9, -4.2], [3.6, 2.2, 1.4], w); // counterweight
  kit.box(M.craneHouse, [1.3, TOP + 1.8, 2.1], [1.6, 1.8, 1.4], w); // driver's cab
  kit.box(M.glass, [1.3, TOP + 2.1, 2.81], [1.3, 0.7, 0.04], w);
  const apex: V3 = [0, TOP + 8.5, -0.6];
  for (const sx of [-1, 1]) {
    kit.bar(M.crane, [sx * 1.7, TOP + 4.5, -3], apex, 0.22, w);
    kit.bar(M.crane, [sx * 1.7, TOP + 4.5, 1.2], apex, 0.22, w);
  }

  // The jib: four chords tapering to the head, laced on the sides.
  const foot = new THREE.Vector3(0, TOP + 1.6, 2.2);
  const dir = new THREE.Vector3(0, Math.sin(luff), Math.cos(luff));
  const up = new THREE.Vector3(0, Math.cos(luff), -Math.sin(luff));
  const L = 25 + range(rng, -2, 2);
  const corner = (s: number, sx: number, sy: number): V3 => {
    const width = 1.1 - 0.6 * (s / L);
    const p = foot.clone().addScaledVector(dir, s).addScaledVector(up, (sy * width) / 2);
    return [sx * (width / 2), p.y, p.z];
  };
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) kit.bar(M.crane, corner(0, sx, sy), corner(L, sx, sy), 0.16, w);
  const step = 2.5;
  for (let s = 0, k = 0; s < L - 0.1; s += step, k++) {
    for (const sx of [-1, 1]) kit.bar(M.crane, corner(s, sx, k % 2 ? 1 : -1), corner(s + step, sx, k % 2 ? -1 : 1), 0.08, w);
    kit.bar(M.crane, corner(s, -1, 1), corner(s, 1, 1), 0.07, w);
  }
  const head = foot.clone().addScaledVector(dir, L);
  kit.bar(M.crane, apex, [0, head.y, head.z], 0.1, w); // the tie
  kit.post(M.crane, [0, head.y - 0.4, head.z], 0.45, 0.8, 10, w); // the sheave
  kit.bar(M.black, [0, head.y - 0.4, head.z + 0.2], [0, hookY + 0.5, head.z + 0.2], 0.05, w);
  kit.box(M.crane, [0, hookY + 0.25, head.z + 0.2], [0.4, 0.6, 0.3], w);
}

// ---- Ships ------------------------------------------------------------------------

export interface ShipSpec {
  length: number;
  beam: number;
  /** Keel to deck at the side, amidships. */
  depth: number;
  draught: number;
  /** Engines and bridge aft (a coaster), rather than amidships. */
  aft: boolean;
  /** Her masts' height over the deck, m, if not the usual. */
  mast?: number;
}

/** Half-breadth at u (0 the stern, 1 the stem), as a fraction of the beam's half. */
function waterplane(u: number): number {
  if (u > 0.7) return Math.pow(Math.max(0, Math.cos(((u - 0.7) / 0.3) * (Math.PI / 2))), 0.75);
  if (u < 0.12) return 0.6 + 0.4 * Math.sin((u / 0.12) * (Math.PI / 2));
  return 1;
}
/** Fullness of a section at height t (0 keel, 1 deck): a round bilge. */
function section(t: number): number {
  if (t >= 0.3) return 1;
  const k = (0.3 - t) / 0.3;
  return 0.3 + 0.7 * Math.sqrt(1 - k * k);
}

/**
 * A hull lofted from sections, in bands of paint: red below the waterline,
 * a pale boot-topping, black above. x along (stern −, bow +), y up from the keel.
 */
export function hull(kit: Kit, m: THREE.Matrix4, s: ShipSpec): (u: number) => number {
  const N = 48;
  const deckAt = (u: number) => s.depth + 0.07 * s.depth * (2 * u - 1) ** 2 + (u > 0.85 ? (u - 0.85) * 4 : 0);
  const half = (u: number, y: number) => (s.beam / 2) * waterplane(u) * section(Math.min(1, y / s.depth));
  const xOf = (u: number) => (u - 0.5) * s.length;
  const bands: Array<[THREE.Material, (u: number) => number, (u: number) => number, number]> = [
    [M.hullRed, () => 0, () => s.draught, 5],
    [M.bootTop, () => s.draught, () => s.draught + 0.3, 1],
    [M.hullBlack, () => s.draught + 0.3, deckAt, 4],
  ];
  for (const [mat, lo, hi, rows] of bands) {
    for (const side of [-1, 1]) {
      const pos: number[] = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        for (let j = 0; j <= rows; j++) {
          const y = lo(u) + ((hi(u) - lo(u)) * j) / rows;
          pos.push(xOf(u), y, side * half(u, y));
        }
      }
      const index: number[] = [];
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < rows; j++) {
          const a = i * (rows + 1) + j;
          const b = a + rows + 1;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      kit.add(mat, g, m);
    }
  }
  // The deck, and the flat of the transom.
  const deck: number[] = [];
  for (let i = 0; i < N; i++) {
    const u0 = i / N;
    const u1 = (i + 1) / N;
    const a = [xOf(u0), deckAt(u0), half(u0, deckAt(u0))];
    const b = [xOf(u1), deckAt(u1), half(u1, deckAt(u1))];
    deck.push(a[0]!, a[1]!, -a[2]!, b[0]!, b[1]!, -b[2]!, b[0]!, b[1]!, b[2]!, a[0]!, a[1]!, -a[2]!, b[0]!, b[1]!, b[2]!, a[0]!, a[1]!, a[2]!);
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(deck, 3));
  dg.computeVertexNormals();
  kit.add(M.deck, dg, m);
  const transom = new THREE.Shape();
  const ys = [0, 0.1, 0.2, 0.3, 0.5, 0.75, 1].map((t) => t * deckAt(0));
  ys.forEach((y, i) => (i === 0 ? transom.moveTo(half(0, y), y) : transom.lineTo(half(0, y), y)));
  [...ys].reverse().forEach((y) => transom.lineTo(-half(0, y), y));
  kit.add(M.hullBlack, new THREE.ShapeGeometry(transom).rotateY(Math.PI / 2).translate(xOf(0), 0, 0), m);
  return deckAt;
}

export function ship(kit: Kit, m: THREE.Matrix4, s: ShipSpec, rng: Rng): void {
  const deckAt = hull(kit, m, s);
  const xOf = (u: number) => (u - 0.5) * s.length;
  const B = s.beam;
  const box = (mat: THREE.Material, u0: number, u1: number, y0: number, h: number, width: number) =>
    kit.box(mat, [(xOf(u0) + xOf(u1)) / 2, y0 + h / 2, 0], [xOf(u1) - xOf(u0), h, width], m);
  const D = (u: number) => deckAt(u) - 0.05;

  // Forecastle and poop: the hull's sides carried up at the ends.
  box(M.hullBlack, 0.78, 0.9, D(0.78), 2.2, B * 0.56);
  box(M.hullBlack, 0.04, 0.16, D(0.1), 2, B * 0.74);

  // The house, bridge and funnel: amidships, or aft on a coaster.
  const [h0, h1] = s.aft ? [0.12, 0.27] : [0.42, 0.58];
  const deck = D((h0 + h1) / 2);
  box(M.house, h0, h1, deck, 2.4, B * 0.8);
  box(M.glass, h0 + 0.01, h1 - 0.01, deck + 1.1, 0.45, B * 0.81);
  box(M.house, h0 + 0.03, h1 - 0.03, deck + 2.4, 2.2, B * 0.62);
  box(M.glass, h0 + 0.035, h1 - 0.035, deck + 3.3, 0.6, B * 0.63);
  box(M.house, h1 - 0.06, h1 - 0.02, deck + 4.6, 2, B * 0.5); // wheelhouse
  box(M.glass, h1 - 0.06, h1 - 0.02, deck + 5.3, 0.7, B * 0.51);
  for (const side of [-1, 1]) {
    kit.box(M.lifeboat, [xOf(h0 + 0.05), deck + 2.9, side * B * 0.34], [Math.min(7, s.length * 0.07), 0.9, 1.6], m);
  }
  const [body, band, top] = FUNNELS[Math.floor(rng() * FUNNELS.length)]!;
  const funnelX = xOf(s.aft ? h0 + 0.02 : (h0 + h1) / 2 - 0.02);
  const funnelR = B * 0.085;
  const funnelH = s.aft ? 4.5 : 6.5;
  // Raked back a little.
  const rake = new THREE.Matrix4().makeTranslation(funnelX, deck + 4.6, 0).multiply(new THREE.Matrix4().makeRotationZ(0.1));
  const fm = m.clone().multiply(rake);
  kit.post(paint(body, 0.6), [0, 0, 0], funnelR, funnelH, 18, fm);
  if (band !== null) kit.post(paint(band, 0.6), [0, funnelH * 0.55, 0], funnelR * 1.01, funnelH * 0.15, 18, fm);
  kit.post(paint(top, 0.6), [0, funnelH * 0.82, 0], funnelR * 1.02, funnelH * 0.18, 18, fm);

  // Hatches, masts and derricks.
  const hatches = s.aft ? [0.42, 0.6, 0.72] : [0.24, 0.34, 0.66, 0.74];
  for (const u of hatches) box(M.hatch, u - 0.035, u + 0.035, D(u), 0.9, B * 0.62);
  const masts = s.aft ? [0.52] : [0.29, 0.7];
  const mastH = s.mast ?? (s.aft ? 9 : 15);
  for (const u of masts) {
    const x = xOf(u);
    const y = D(u);
    kit.post(M.mast, [x, y, 0], 0.28, mastH, 10, m, 0.14);
    kit.post(M.black, [x, y, 0], 0.5, 1.2, 10, m);
    // A derrick each way, topped up over the hatches.
    for (const way of [-1, 1]) {
      kit.bar(M.mast, [x, y + 1.6, way * 0.3], [x + way * 9, y + 7, way * 0.3], 0.2, m);
      kit.bar(M.black, [x, y + mastH - 1, 0], [x + way * 9, y + 7, way * 0.3], 0.04, m);
    }
    kit.lamps.push(lampAt(m, x, y + mastH + 0.2, 0, OIL));
  }
  // The anchor light on the forestay, and a lamp over the gangway.
  kit.lamps.push(lampAt(m, xOf(0.97), D(0.97) + 3, 0, OIL));
  kit.lamps.push(lampAt(m, xOf((h0 + h1) / 2), deck + 2.7, -B * 0.42, GASLIGHT, 4));
}

/** A ship's lamp, placed with the ship. */
function lampAt(m: THREE.Matrix4, x: number, y: number, z: number, colour: THREE.Color, pool = 0): Lamp {
  const p = new THREE.Vector3(x, y, z).applyMatrix4(m);
  return { x: p.x, y: p.y, z: p.z, ground: 0, colour, halo: 1.4, pool };
}

// ---- The swing bridge ---------------------------------------------------------------

/**
 * A bobtailed swing bridge: two plate girders, deepest over the pivot on
 * the west bank, the long arm spanning the channel and the short tail
 * weighted over the land.
 */
function swingBridge(kit: Kit, docks: Docks): void {
  const { bridge, channel, quayRoad } = docks;
  const pivot = channel.x0 - 3.5;
  const width = quayRoad.width + 1;
  const girder = new THREE.Shape();
  girder.moveTo(bridge.x0, -0.4);
  girder.lineTo(bridge.x1, -0.4);
  girder.lineTo(bridge.x1, 0.9);
  girder.lineTo(pivot + 2.5, 2.6);
  girder.lineTo(pivot - 2.5, 2.6);
  girder.lineTo(bridge.x0, 1.4);
  girder.closePath();
  for (const side of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(girder, { depth: 0.35, bevelEnabled: false });
    g.translate(0, 0, bridge.z + side * (width / 2) - 0.175);
    kit.add(M.bridge, g);
    // Stiffeners down the girder's face.
    for (let x = bridge.x0 + 1.5; x < bridge.x1; x += 2.5) kit.box(M.bridge, [x, 0.6, bridge.z + side * (width / 2 + 0.2)], [0.12, 1.6, 0.1]);
  }
  kit.box(M.bridge, [(bridge.x0 + bridge.x1) / 2, -0.12, bridge.z], [bridge.x1 - bridge.x0, 0.36, width - 0.4]);
  kit.box(M.setts, [(bridge.x0 + bridge.x1) / 2, 0.07, bridge.z], [bridge.x1 - bridge.x0, 0.04, width - 0.8]);
  // The turntable ring and the bridge-man's hut.
  kit.post(M.iron, [pivot, -0.05, bridge.z], 3.4, 0.12, 24);
  kit.box(M.house, [pivot - 2, 1.3, bridge.z - width / 2 - 2.2], [2.2, 2.6, 2.4]);
  kit.box(M.glass, [pivot - 2, 1.6, bridge.z - width / 2 - 0.98], [1.2, 0.8, 0.04]);
  kit.box(M.iron, [pivot - 2, 2.7, bridge.z - width / 2 - 2.2], [2.6, 0.2, 2.8]);
}
