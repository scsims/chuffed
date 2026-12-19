import * as THREE from 'three/webgpu';
import { deckAt as sheer, hatchesOf, type Rng, type ShipIdentity, type ShipSpec } from '../world';
import { Kit, M, paint, type V3 } from './kit';
import { GASLIGHT, glowAtNight, OIL, type Lamp } from './lighting';
import { nameTexture, plankMaterial, plateMaterial, TILE } from './shipTextures';

/**
 * A steamer of the twenties or thirties, or a coaster with her engines aft:
 * a riveted hull lofted from sections, raked at the stem and round at the
 * stern, with raised forecastle and poop; the bridge and engine casing in
 * cream, with every port and window lit at night; masts, derricks, winches,
 * cowls, boats in their davits, rails, anchors, and her name on her bows
 * and stern.
 *
 * In the ship's own frame: x along (stern −, bow +), y up from the keel,
 * starboard +z.
 */

/** Funnel colours: body, band (or null), top. One to each line. */
const FUNNELS: Array<[number, number | null, number]> = [
  [0x1a1a1a, 0xb02a1e, 0x1a1a1a],
  [0xc9a66b, null, 0x161616],
  [0xa8321f, null, 0x161616],
  [0x1a1a1a, 0xe6e1d4, 0x1a1a1a],
  [0x3d5a78, 0xe6e1d4, 0x161616],
];
/** Each line's hulls. */
const HULLS = [0x1f2021, 0x26282a, 0x1d1d1f, 0x3a3d40, 0x1c2733];

let shared: ReturnType<typeof materials> | null = null;
/** Made when they're first wanted: they draw their textures. */
const S = () => (shared ??= materials());
function materials() {
  const D = THREE.DoubleSide;
  return {
    red: plateMaterial(0x6a2318, { roughness: 0.75, side: D, rust: 0.4 }),
    boot: plateMaterial(0xbfb7a2, { side: D, rust: 0.75 }),
    hulls: HULLS.map((c) => plateMaterial(c, { roughness: 0.5, side: D, rust: 0.7 })),
    house: plateMaterial(0xd6ccb0, { roughness: 0.65, rust: 0.35 }),
    planks: plankMaterial(),
    tarpaulin: paint(0x34382e, 0.95),
    coaming: plateMaterial(0x5b2c22, { rust: 0.6 }),
    hold: paint(0x070707, 1),
    rail: paint(0xc9c2b0, 0.6),
    teak: paint(0x6b4426, 0.55),
    rope: paint(0x8d7b58, 0.95),
    white: paint(0xe3ded2, 0.6),
    canvas: paint(0xb9b29d, 0.9),
    cowl: paint(0x9a2d1f, 0.7, 0, D),
    brass: paint(0x9a7a3a, 0.35, 0.8),
    // Lit from within, or dark: cabins nobody's in.
    lit: glowAtNight(paint(0x1d2224, 0.15, 0.3), 0xffc878, 2.2),
    dark: glowAtNight(paint(0x14181a, 0.15, 0.4), 0xffb060, 0.05),
    wheelhouse: glowAtNight(paint(0x1d2224, 0.15, 0.3), 0xffbf70, 0.9),
    // Port and starboard, on the bridge's wings.
    portLight: glowAtNight(paint(0x7a1512, 0.3), 0xff3020, 2.5),
    starboardLight: glowAtNight(paint(0x12532c, 0.3), 0x30ff80, 2.5),
  };
}

// ---- The hull ---------------------------------------------------------------

/** Half-breadth at u (0 the stern, 1 the stem), at t of the way up from keel to deck, as a fraction of the beam's half. */
function breadth(u: number, t: number, draught: number): number {
  let b = 1;
  if (u > 0.68) {
    // Fine at the waterline, flared out to the deck.
    const k = (u - 0.68) / 0.32;
    b = Math.pow(Math.max(0, Math.cos((k * Math.PI) / 2)), 1.15 - 0.6 * Math.min(1, t));
  }
  if (u < 0.2) {
    // Under water a fine run in to the screw; above it the counter, round at the end.
    const run = Math.sin((Math.min(1, u / 0.2) * Math.PI) / 2);
    const k = Math.max(0, 1 - u / 0.11);
    const counter = Math.sqrt(Math.max(0, 1 - k * k));
    const above = THREE.MathUtils.smoothstep(t, draught * 0.75, draught * 1.25);
    b = run * run * (1 - above) + counter * above;
  }
  // A round bilge, amidships; the ends more of a V.
  const ends = Math.max(0, Math.abs(u - 0.45) - 0.25) / 0.3;
  const bilge = 0.3 + 0.5 * Math.min(1, ends);
  const round = t >= bilge ? 1 : 0.22 + 0.78 * Math.sqrt(1 - ((bilge - t) / bilge) ** 2);
  return b * round;
}

const xAt = (s: ShipSpec, u: number, y: number) => {
  const k = Math.max(0, (u - 0.8) / 0.2);
  const back = Math.max(0, 1 - u / 0.12);
  // The stem raked forward above the water, the counter overhanging aft.
  return (u - 0.5) * s.length + k * k * (y - s.draught) * 0.28 - back * back * Math.max(0, y - s.draught * 0.9) * 0.22;
};
const halfAt = (s: ShipSpec, u: number, y: number) => (s.beam / 2) * breadth(u, y / s.depth, s.draught / s.depth);

/** How high the forecastle and the poop stand over the deck, and where they end. */
interface Raised {
  forecastle: { from: number; height: number };
  poop: { to: number; height: number };
}
const PLAIN: Raised = { forecastle: { from: 2, height: 0 }, poop: { to: -1, height: 0 } };
const raisedAt = (r: Raised, u: number) => (u >= r.forecastle.from ? r.forecastle.height : u <= r.poop.to ? r.poop.height : 0);

/** A point of a surface, with where it is on its texture. */
type Point = [V3, number, number];

/** A strip of surface from rows of points. */
function loft(rows: Point[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const n = rows[0]!.length;
  for (const row of rows) {
    for (const [p, u, v] of row) {
      pos.push(...p);
      uvs.push(u, v);
    }
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j;
      const b = a + n;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Lays a piece's UVs out in metres, whichever way each face looks. */
function inMetres(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const t = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [nx, ny, nz] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    if (ny > nx && ny > nz) t.setXY(i, p.getX(i) / TILE.x, p.getZ(i) / TILE.y);
    else t.setXY(i, (nx > nz ? p.getZ(i) : p.getX(i)) / TILE.x, p.getY(i) / TILE.y);
  }
  return g;
}

/**
 * A hull lofted from sections, in bands of paint: red below the waterline,
 * a pale boot-topping, her own colour above. Returns her deck's height.
 */
export function hull(kit: Kit, m: THREE.Matrix4, s: ShipSpec, line = 0, raised: Raised = PLAIN): (u: number) => number {
  const { red, boot, hulls, planks, teak } = S();
  const own = hulls[line % hulls.length]!;
  const deck = (u: number) => sheer(s, u);
  // Closer together at the ends, where she curves; twice over at a break, for the step.
  type Section = { u: number; up: number };
  const at: Section[] = [];
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const k = i / N;
    const u = k - 0.09 * Math.sin(2 * Math.PI * k);
    at.push({ u, up: raisedAt(raised, u) });
  }
  for (const [u, before, after] of [
    [raised.poop.to, raised.poop.height, 0],
    [raised.forecastle.from, 0, raised.forecastle.height],
  ] as const) {
    if (u <= 0 || u >= 1) continue;
    const i = at.findIndex((a) => a.u > u);
    at.splice(i, 0, { u, up: before }, { u, up: after });
  }
  // A bulwark, waist high, along the well decks.
  const top = (a: Section) => deck(a.u) + (a.up || (raised === PLAIN ? 0.5 : 1));
  const bands: Array<[THREE.Material, () => number, (a: Section) => number, number]> = [
    [red, () => 0, () => s.draught, 8],
    [boot, () => s.draught, () => s.draught + 0.35, 1],
    [own, () => s.draught + 0.35, top, 8],
  ];
  for (const [mat, lo, hi, rows] of bands) {
    for (const side of [-1, 1]) {
      const strip = at.map((a) =>
        Array.from({ length: rows + 1 }, (_, j): Point => {
          const y = lo() + ((hi(a) - lo()) * j) / rows;
          const x = xAt(s, a.u, y);
          return [[x, y, side * halfAt(s, a.u, y)], x / TILE.x, y / TILE.y];
        }),
      );
      kit.add(mat, loft(strip), m);
    }
  }
  const decks = at.map((a) =>
    [-1, 0, 1].map((z): Point => {
      const y = deck(a.u) + a.up;
      const x = xAt(s, a.u, y);
      const w = z * halfAt(s, a.u, y);
      return [[x, y, w], x / TILE.x, w / TILE.y];
    }),
  );
  kit.add(planks, loft(decks), m);
  // The rail along her bulwarks.
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [at[i - 1]!, at[i]!];
    if (b.u - a.u < 1e-6) continue;
    const p = (q: Section, side: number): V3 => [xAt(s, q.u, top(q)), top(q), side * halfAt(s, q.u, top(q))];
    for (const side of [-1, 1]) kit.bar(teak, p(a, side), p(b, side), 0.13, m);
  }
  return deck;
}

// ---- What stands on her -------------------------------------------------------

const RAKE = 0.1;
/** A coaster's poop is under her bridge. */
const POOP = 1.5;
const housing = (s: ShipSpec): [number, number] => (s.aft ? [0.11, 0.28] : [0.42, 0.58]);
function funnelOf(s: ShipSpec) {
  const [h0, h1] = housing(s);
  const x = ((s.aft ? h0 + 0.05 : (h0 + h1) / 2 - 0.02) - 0.5) * s.length;
  return { x, y: sheer(s, (h0 + h1) / 2) + (s.aft ? POOP : 0) + 4.6, radius: s.beam * 0.085, height: s.aft ? 4.5 : 6.5 };
}
/** Where her funnel's top is, for its smoke: along her from amidships, and up from her keel, with its radius. */
export function funnelTop(s: ShipSpec): { x: number; y: number; radius: number } {
  const f = funnelOf(s);
  return { x: f.x - Math.sin(RAKE) * f.height, y: f.y + Math.cos(RAKE) * f.height, radius: f.radius };
}

const funnels = new Map<number, THREE.Material>();
function funnelPaint(colour: number): THREE.Material {
  let m = funnels.get(colour);
  if (!m) funnels.set(colour, (m = paint(colour, 0.55, 0.05)));
  return m;
}

export function ship(kit: Kit, m: THREE.Matrix4, s: ShipSpec, id: ShipIdentity, rng: Rng): void {
  const mat = S();
  const raised: Raised = s.aft
    ? { forecastle: { from: 0.86, height: 1.5 }, poop: { to: 0.3, height: POOP } }
    : { forecastle: { from: 0.83, height: 2.2 }, poop: { to: 0.14, height: 2.1 } };
  const deckAt = hull(kit, m, s, id.line, raised);
  const xOf = (u: number) => (u - 0.5) * s.length;
  const B = s.beam;
  const D = (u: number) => deckAt(u) + raisedAt(raised, u);
  const plate = (material: THREE.Material, at: V3, size: V3) => kit.add(material, inMetres(new THREE.BoxGeometry(...size).translate(...at)), m);

  /** A port: a brass ring with its glass, looking to a side. */
  const port = (x: number, y: number, z: number, normal: THREE.Vector3, r = 0.19) => {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const put = (g: THREE.BufferGeometry, off: number) => g.applyQuaternion(q).translate(x + normal.x * off, y + normal.y * off, z + normal.z * off);
    kit.add(rng() < 0.62 ? mat.lit : mat.dark, put(new THREE.CircleGeometry(r, 14), 0.03), m);
    kit.add(mat.brass, put(new THREE.RingGeometry(r * 0.95, r * 1.3, 14), 0.035), m);
  };
  /** Ports along the hull, u to u, at a height there. */
  const hullPorts = (u0: number, u1: number, every: number, height: (u: number) => number) => {
    const n = Math.max(1, Math.round(((u1 - u0) * s.length) / every));
    for (let i = 0; i <= n; i++) {
      for (const side of [-1, 1]) {
        const u = u0 + ((u1 - u0) * i) / n;
        const y = height(u);
        const p = (du: number, dy: number) => new THREE.Vector3(xAt(s, u + du, y + dy), y + dy, side * halfAt(s, u + du, y + dy));
        const normal = p(0.004, 0).sub(p(-0.004, 0)).cross(p(0, 0.1).sub(p(0, -0.1))).normalize();
        if (normal.z * side < 0) normal.negate();
        const at = p(0, 0);
        port(at.x, at.y, at.z, normal);
      }
    }
  };
  const [h0, h1] = housing(s);
  hullPorts(raised.forecastle.from + 0.02, 0.95, 2.6, (u) => D(u) - 1.1);
  if (!s.aft) hullPorts(0.035, raised.poop.to - 0.015, 2.4, (u) => D(u) - 1.0);
  hullPorts(h0 + 0.01, h1 - 0.01, 2.6, (u) => deckAt(u) - 0.9);

  /** Rails with stanchions: along a line of points. */
  const rails = (points: V3[], height = 1.05, rungs = 3) => {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      for (let k = 1; k <= rungs; k++) kit.bar(mat.rail, [a[0], a[1] + (height * k) / rungs, a[2]], [b[0], b[1] + (height * k) / rungs, b[2]], k === rungs ? 0.06 : 0.03, m);
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.5));
      for (let k = 0; k < n; k++) {
        const f = k / n;
        const [x, y, z] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        kit.bar(mat.rail, [x, y, z], [x, y + height, z], 0.05, m);
      }
    }
  };
  // About the forecastle and the poop.
  const edge = (u0: number, u1: number, side: number, n: number): V3[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const u = u0 + ((u1 - u0) * i) / n;
      const y = D(u);
      return [xAt(s, u, y), y, side * Math.max(0, halfAt(s, u, y) - 0.12)];
    });
  for (const side of [-1, 1]) {
    rails(edge(raised.forecastle.from + 0.004, 0.998, side, 8));
    rails(edge(0, raised.poop.to - 0.004, side, 8));
  }
  // The bulkheads at the breaks, with doors in them.
  for (const [u, up, way] of [
    [raised.forecastle.from, raised.forecastle.height, -1],
    [raised.poop.to, raised.poop.height, 1],
  ] as const) {
    const w = 2 * halfAt(s, u, deckAt(u)) - 0.1;
    plate(mat.house, [xOf(u) + way * 0.03, deckAt(u) + up / 2, 0], [0.08, up, w]);
    for (const z of [-0.28, 0.28]) kit.box(mat.teak, [xOf(u) + way * 0.09, deckAt(u) + up * 0.45, z * w], [0.06, up * 0.82, 0.75], m);
  }

  // ---- The bridge, the engine casing, and her funnel ----
  const deck = D((h0 + h1) / 2);
  /** A deckhouse, its roof a deck overhanging it with rails, and ports or windows along it. */
  const house = (u0: number, u1: number, y: number, h: number, width: number, lights: 'ports' | 'windows', overhang = 0.5) => {
    const [x0, x1] = [xOf(u0), xOf(u1)];
    const mid = (x0 + x1) / 2;
    plate(mat.house, [mid, y + h / 2, 0], [x1 - x0, h, width]);
    plate(mat.planks, [mid, y + h + 0.05, 0], [x1 - x0 + 2 * overhang, 0.1, width + 2 * overhang]);
    plate(mat.house, [mid, y + h - 0.03, 0], [x1 - x0 + 2 * overhang + 0.06, 0.12, width + 2 * overhang + 0.06]);
    const n = Math.max(2, Math.round((x1 - x0) / (lights === 'ports' ? 1.7 : 1.25)));
    const across = Math.max(2, Math.round(width / (lights === 'ports' ? 1.8 : 1.2)));
    const spots: Array<[number, number, THREE.Vector3]> = [];
    for (let i = 0; i < n; i++) for (const side of [-1, 1]) spots.push([x0 + ((i + 0.5) * (x1 - x0)) / n, (side * width) / 2, new THREE.Vector3(0, 0, side)]);
    for (let i = 0; i < across; i++) {
      const z = -width / 2 + ((i + 0.5) * width) / across;
      spots.push([x1, z, new THREE.Vector3(1, 0, 0)]);
      if (lights === 'ports') spots.push([x0, z, new THREE.Vector3(-1, 0, 0)]);
    }
    spots.forEach(([x, z, normal], i) => {
      const end = Math.abs(normal.x) > 0.5;
      const pane = (material: THREE.Material, y: number, h: number, wide: number, thick: number) => kit.box(material, [x, y, z], end ? [thick, h, wide] : [wide, h, thick], m);
      if (lights === 'windows') {
        pane(mat.teak, y + h * 0.62, 0.95, 1, 0.08);
        pane(mat.wheelhouse, y + h * 0.62, 0.78, 0.83, 0.12);
      }
      // A teak door here and there.
      else if (i % 7 === 3) pane(mat.teak, y + 0.98, 1.85, 0.75, 0.1);
      else port(x, y + h * 0.62, z, normal, 0.2);
    });
    const [rx0, rx1, rz] = [x0 - overhang + 0.1, x1 + overhang - 0.1, width / 2 + overhang - 0.1];
    const ry = y + h + 0.1;
    rails([[rx0, ry, -rz], [rx1, ry, -rz], [rx1, ry, rz], [rx0, ry, rz], [rx0, ry, -rz]]);
  };
  house(h0, h1, deck, 2.4, B * 0.74, 'ports', Math.min(1, B * 0.1));
  const bridge0 = h1 - (s.aft ? 0.075 : 0.065);
  house(bridge0, h1 - 0.01, deck + 2.5, 2.2, B * 0.6, 'ports', 0.5);
  house(bridge0 + 0.006, h1 - 0.016, deck + 4.8, 2.1, B * 0.42, 'windows', 0.25);
  // The bridge's wings, out to her sides, with their dodgers and the lamps on them.
  const wing = xOf(h1 - 0.028);
  plate(mat.planks, [wing, deck + 4.78, 0], [1.9, 0.1, B * 0.98]);
  for (const side of [-1, 1]) {
    plate(mat.canvas, [wing + 0.95, deck + 5.35, side * B * 0.35], [0.05, 1.05, B * 0.28]);
    plate(mat.canvas, [wing, deck + 5.35, side * B * 0.49], [1.9, 1.05, 0.05]);
    for (const x of [-0.85, 0.85]) kit.bar(mat.rail, [wing + x, deck + 2.6, side * B * 0.46], [wing + x, deck + 4.75, side * B * 0.46], 0.09, m);
    kit.box(side > 0 ? mat.starboardLight : mat.portLight, [wing + 0.4, deck + 4.5, side * B * 0.5], [0.4, 0.35, 0.2], m);
  }
  // The casing the funnel stands on, its skylights abaft it.
  const f = funnelOf(s);
  plate(mat.house, [f.x, deck + 3.4, 0], [Math.min(B * 0.7, s.length * 0.08), 1.9, B * 0.34]);
  for (const side of [-1, 1]) kit.box(mat.teak, [f.x - B * 0.5, deck + 2.75, side * 0.5], [2.2, 0.3, 0.9], m);
  const [body, band, black] = FUNNELS[id.line % FUNNELS.length]!;
  const fm = m.clone().multiply(new THREE.Matrix4().makeTranslation(f.x, f.y - 0.4, 0)).multiply(new THREE.Matrix4().makeRotationZ(RAKE));
  const tube = (colour: number, y: number, h: number, r: number) => kit.add(funnelPaint(colour), new THREE.CylinderGeometry(r, r, h, 28, 1, true).translate(0, y + h / 2, 0), fm);
  const H = f.height + 0.4;
  tube(body, 0, H * 0.82, f.radius);
  if (band !== null) tube(band, H * 0.5, H * 0.17, f.radius * 1.008);
  tube(black, H * 0.8, H * 0.2, f.radius * 1.006);
  for (const y of [0.02, 0.5, 0.67, 0.8, 0.985]) kit.add(M.black, new THREE.TorusGeometry(f.radius * 1.01, 0.045, 5, 28).rotateX(Math.PI / 2).translate(0, H * y, 0), fm);
  kit.add(mat.hold, new THREE.CircleGeometry(f.radius, 24).rotateX(-Math.PI / 2).translate(0, H * 0.96, 0), fm);
  // The waste steam pipe abaft it, the whistle before it, and its stays.
  kit.post(mat.brass, [-f.radius - 0.2, 0, 0], 0.11, H + 0.3, 8, fm);
  kit.post(mat.brass, [f.radius + 0.2, H * 0.55, 0], 0.07, 0.9, 8, fm);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) kit.bar(M.black, [f.x + x * 0.2, f.y + f.height * 0.85, z * f.radius], [f.x + x * 3, deck + 2.6, z * B * 0.36], 0.03, m);

  // Boats in their davits.
  const boat = (x: number, side: number) => {
    const L = Math.min(7.4, s.length * 0.075);
    const z = side * B * 0.39;
    const y = deck + 3.5;
    kit.add(mat.white, new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(L, 1.7, 1.9).translate(x, y, z), m);
    kit.add(mat.canvas, new THREE.SphereGeometry(0.5, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(L * 1.01, 0.5, 1.95).translate(x, y, z), m);
    for (const end of [-1, 1]) {
      const dx = x + end * L * 0.36;
      kit.bar(mat.rail, [dx, deck + 2.5, side * B * 0.33], [dx, deck + 5, side * B * 0.34], 0.12, m);
      kit.bar(mat.rail, [dx, deck + 5, side * B * 0.34], [dx, deck + 5.3, side * B * 0.4], 0.11, m);
      kit.bar(M.black, [dx, deck + 5.3, side * B * 0.4], [dx, y, z], 0.03, m);
      kit.box(mat.teak, [dx, deck + 2.75, z], [0.2, 0.3, 1.2], m);
    }
  };
  for (const side of [-1, 1]) {
    boat(f.x - (s.aft ? 0.5 : s.length * 0.035), side);
    if (!s.aft && s.length > 80) boat(f.x + s.length * 0.048, side);
  }

  // ---- Holds, masts and derricks ----
  const hl = 0.035 * s.length;
  hatchesOf(s).forEach((u, i) => {
    const y = deckAt(u);
    const w = B * 0.56;
    const x = xOf(u);
    for (const side of [-1, 1]) {
      plate(mat.coaming, [x, y + 0.45, (side * w) / 2], [2 * hl + 0.2, 1, 0.14]);
      plate(mat.coaming, [x + side * hl, y + 0.45, 0], [0.14, 1, w]);
    }
    // Every other one open to the cranes, the beams across it; the rest battened down under tarpaulins.
    if (i % 2 === 0) {
      kit.box(mat.hold, [x, y + 0.12, 0], [2 * hl, 0.06, w], m);
      for (const k of [-0.5, 0, 0.5]) kit.box(mat.coaming, [x + k * 2 * hl * 0.66, y + 0.8, 0], [0.14, 0.2, w], m);
      // Its boards, stacked by it.
      kit.box(mat.teak, [x, y + 0.25, w / 2 + 0.75], [hl * 1.4, 0.5, 0.9], m);
      return;
    }
    kit.box(mat.tarpaulin, [x, y + 1, 0], [2 * hl + 0.3, 0.14, w + 0.25], m);
    for (let k = -2; k <= 2; k++) {
      const bx = x + (k * hl) / 2.4;
      kit.box(mat.rope, [bx, y + 1.08, 0], [0.05, 0.04, w + 0.3], m);
      for (const side of [-1, 1]) kit.box(mat.teak, [bx, y + 0.75, side * (w / 2 + 0.12)], [0.12, 0.18, 0.1], m);
    }
  });
  const masts = s.aft ? [0.51] : [0.29, 0.7];
  const mastH = s.mast ?? (s.aft ? 9 : 15);
  for (const u of masts) {
    const x = xOf(u);
    const y = deckAt(u);
    kit.post(M.mast, [x, y, 0], 0.3, mastH, 14, m, 0.14);
    kit.box(M.mast, [x, y + mastH * 0.62, 0], [0.3, 0.2, 3.4], m);
    // The masthouse, with winches about it.
    plate(mat.house, [x, y + 1.1, 0], [1.9, 2.2, 2.6]);
    for (const way of [-1, 1]) {
      for (const z of [-B * 0.25, B * 0.25]) {
        kit.add(M.iron, new THREE.CylinderGeometry(0.32, 0.32, 1.5, 12).rotateX(Math.PI / 2).translate(x + way * 0.4, y + 0.55, z), m);
        kit.box(M.iron, [x + way * 0.4, y + 0.3, z], [1, 0.5, 1.1], m);
      }
      for (const z of [-1.2, 1.2]) {
        // Topped up out of the cranes' way.
        const end: V3 = [x + way * 5.2, y + mastH * 0.62, z * 1.9];
        kit.bar(M.mast, [x + way * 0.4, y + 2.4, z], end, 0.2, m);
        kit.bar(M.black, end, [x, y + mastH * 0.9, 0], 0.035, m);
        kit.bar(M.black, end, [end[0], y + 2.6, end[2]], 0.03, m);
        kit.box(M.iron, [end[0], y + 2.5, end[2]], [0.14, 0.35, 0.14], m);
      }
      // Shrouds, with their ratlines.
      const foot = (k: number): V3 => [x - 0.6 + k * 0.6, y + 1, way * (halfAt(s, u, y) - 0.15)];
      const head: V3 = [x, y + mastH * 0.82, way * 0.12];
      for (const k of [0, 1, 2]) kit.bar(M.black, foot(k), head, 0.035, m);
      for (let t = 0.06; t < 0.9; t += 0.055) {
        const on = (k: number) => foot(k).map((v, i) => v + (head[i]! - v) * t) as V3;
        kit.bar(M.black, on(0), on(2), 0.022, m);
      }
    }
    kit.lamps.push(lampAt(m, x, y + mastH + 0.2, 0, OIL));
  }
  // The stays between them, and down to the stem.
  const first = masts.at(-1)!;
  kit.bar(M.black, [xOf(first), deckAt(first) + mastH * 0.93, 0], [xOf(0.975), D(0.975) + 0.3, 0], 0.04, m);
  if (masts.length > 1) kit.bar(M.black, [xOf(first), deckAt(first) + mastH * 0.97, 0], [xOf(masts[0]!), deckAt(masts[0]!) + mastH * 0.97, 0], 0.03, m);

  // Cowls, turned to the wind.
  const cowl = (x: number, y: number, z: number, h: number, r: number) => {
    kit.post(mat.house, [x, y, z], r * 0.72, h, 12, m);
    const bell = () => new THREE.SphereGeometry(r, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateZ(Math.PI / 2 + 0.25).rotateY(0.5);
    kit.add(mat.house, inMetres(bell().translate(x, y + h + r * 0.35, z)), m);
    kit.add(mat.cowl, bell().scale(0.94, 0.94, 0.94).translate(x, y + h + r * 0.35, z), m);
  };
  for (const side of [-1, 1]) {
    cowl(f.x + f.radius + 1.6, deck + 2.5, side * B * 0.22, 2.4, 0.55);
    if (!s.aft) cowl(f.x - f.radius - 2.2, deck + 2.5, side * B * 0.22, 2.1, 0.5);
    for (const u of masts) cowl(xOf(u) + 1.6, deckAt(u), side * B * 0.36, 1.6, 0.38);
  }

  // Her anchors, hawse pipes and windlass; bitts; and the staffs at either end.
  const ah = 0.945;
  const ay = D(ah) - raised.forecastle.height * 0.75 - 0.3;
  for (const side of [-1, 1]) {
    const [x, z] = [xAt(s, ah, ay), side * (halfAt(s, ah, ay) + 0.1)];
    kit.add(M.black, new THREE.TorusGeometry(0.3, 0.1, 6, 14).translate(x, ay, z), m);
    kit.box(M.black, [x, ay - 0.5, z], [0.16, 1.2, 0.16], m);
    for (const dx of [-0.65, 0.65]) kit.bar(M.black, [x + dx, ay - 0.75, z], [x, ay - 1.15, z], 0.17, m);
    for (const u of [0.9, 0.06]) for (const dx of [-0.35, 0.35]) kit.post(M.black, [xOf(u) + dx, D(u), side * halfAt(s, u, D(u)) * 0.72], 0.14, 0.6, 8, m);
  }
  kit.add(M.iron, new THREE.CylinderGeometry(0.4, 0.4, 1.9, 12).rotateX(Math.PI / 2).translate(xOf(0.91), D(0.91) + 0.55, 0), m);
  kit.box(M.iron, [xOf(0.91), D(0.91) + 0.3, 0], [1.2, 0.5, 2.2], m);
  kit.post(M.mast, [xAt(s, 0.004, D(0)), D(0), 0], 0.05, 2.6, 6, m);
  kit.post(M.mast, [xAt(s, 0.99, D(0.99)), D(0.99), 0], 0.04, 2.2, 6, m);

  lettering(kit, m, s, id, D);

  // The anchor light on the forestay, and lamps over the gangway and the decks they're working on.
  kit.lamps.push(lampAt(m, xOf(0.97), D(0.97) + 3, 0, OIL));
  kit.lamps.push(lampAt(m, xOf((h0 + h1) / 2), deck + 2.7, -B * 0.42, GASLIGHT, 4));
  for (const u of masts) for (const way of [-1, 1]) kit.lamps.push(lampAt(m, xOf(u) + way * 1.2, deckAt(u) + 5.5, 0, GASLIGHT));
}

/** Her name on either bow, and with her port of registry round her stern. */
function lettering(kit: Kit, m: THREE.Matrix4, s: ShipSpec, id: ShipIdentity, top: (u: number) => number): void {
  const on = (texture: THREE.Texture) =>
    new THREE.MeshStandardMaterial({ map: texture, transparent: true, alphaTest: 0.35, roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const OUT = 0.045;
  const tall = s.aft ? 0.55 : 0.75;
  const width = Math.min(s.length * 0.1, tall * 0.72 * id.name.length);
  const name = on(nameTexture([id.name], width / tall));
  for (const side of [-1, 1]) {
    const [u0, u1] = [0.925 - width / s.length, 0.925];
    const y = top(0.9) - tall - (s.aft ? 0.35 : 0.55);
    // Read from outside: forward along her starboard side, aft along her port.
    const rows = Array.from({ length: 17 }, (_, i) => {
      const u = u0 + ((u1 - u0) * i) / 16;
      const t = side > 0 ? i / 16 : 1 - i / 16;
      return [0, 1].map((v): Point => {
        const h = y + v * tall;
        return [[xAt(s, u, h), h, side * (halfAt(s, u, h) + OUT)], t, v];
      });
    });
    kit.add(name, loft(rows), m);
  }
  // Round the counter, from one quarter to the other: read from astern, port to the left.
  const high = s.aft ? 1.1 : 1.5;
  const around = s.beam * 0.3;
  const both = on(nameTexture([id.name, id.port], (2 * around) / high));
  const y = top(0.02) - high - 0.35;
  const n = 20;
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const z = -around + (2 * around * i) / n;
    return [0, 1].map((v): Point => {
      const h = y + v * high;
      // Where along her the side's that far out.
      let [lo, hi] = [0, 0.12];
      for (let k = 0; k < 24; k++) {
        const u = (lo + hi) / 2;
        if (halfAt(s, u, h) < Math.abs(z)) lo = u;
        else hi = u;
      }
      return [[xAt(s, hi, h) - OUT, h, z], i / n, v];
    });
  });
  kit.add(both, loft(rows), m);
}

/** A ship's lamp, placed with the ship. */
function lampAt(m: THREE.Matrix4, x: number, y: number, z: number, colour: THREE.Color, pool = 0): Lamp {
  const p = new THREE.Vector3(x, y, z).applyMatrix4(m);
  return { x: p.x, y: p.y, z: p.z, ground: 0, colour, halo: 1.4, pool };
}
