import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { City, PowerLine, Structure } from '../world';

/**
 * Heavy industry's structures, merged into one mesh per material:
 *
 * - cooling towers, hyperboloid shells of concrete on a ring of raking legs;
 * - blast furnaces, plated stacks over the hearth with downcomer pipes and a
 *   skip incline up to the charging platform, and their hot-blast stoves,
 *   tall domed cylinders;
 * - colliery headframes of steel lattice with the two sheave wheels, and
 *   the spoil heap, a lumpy black cone;
 * - and the grid: lattice pylons with three cross-arms a side, the wires
 *   sagging between them;
 * - and at the mineral branches' works: a colliery's screens and a quarry's
 *   loading hopper, on steel legs over the sidings; conveyors on trestles;
 *   stockpiles of coal, stone and spoil; stacks of new bricks; and a large
 *   colliery's washery, with its settling tank; and the house over a power
 *   station's wagon tippler (its cage turns: see tipplerMesh.ts); and a
 *   steelworks's coke ovens, travelling cranes and melting shop.
 */

const CONCRETE = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.95, side: THREE.DoubleSide });
const IRON = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.7, metalness: 0.4 });
const RUSTY = new THREE.MeshStandardMaterial({ color: 0x4a3328, roughness: 0.8, metalness: 0.3 });
const STEEL = new THREE.MeshStandardMaterial({ color: 0x5b5f60, roughness: 0.6, metalness: 0.5 });
const SPOIL = new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 1, flatShading: true });
const WIRE = new THREE.LineBasicMaterial({ color: 0x1c1c1c });
/** Corrugated iron and tarred boarding, black with coal dust. */
const CLADDING = new THREE.MeshStandardMaterial({ color: 0x2e2b27, roughness: 0.9, metalness: 0.15 });
const HEAP: Record<NonNullable<Structure['tone']>, THREE.Material> = {
  spoil: SPOIL,
  coal: new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.85, flatShading: true }),
  stone: new THREE.MeshStandardMaterial({ color: 0x8b877e, roughness: 1, flatShading: true }),
  ash: new THREE.MeshStandardMaterial({ color: 0x6f6b64, roughness: 1, flatShading: true }),
  ore: new THREE.MeshStandardMaterial({ color: 0x5a2a1c, roughness: 1, flatShading: true }),
};
const BRICKS = new THREE.MeshStandardMaterial({ color: 0x8c4a36, roughness: 0.95 });

const FIREBRICK = new THREE.MeshStandardMaterial({ color: 0x5c3a2c, roughness: 0.95 });
/** Seen through a furnace's doors. */
const MOLTEN = new THREE.MeshStandardMaterial({ color: 0x3a1206, emissive: 0xff7a26, emissiveIntensity: 3, roughness: 1 });

type Into = Map<THREE.Material, THREE.BufferGeometry[]>;

function put(into: Into, m: THREE.Material, g: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
  let geometry = g.index ? g.toNonIndexed() : g;
  if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
  if (matrix) geometry = geometry.applyMatrix4(matrix);
  for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
  let list = into.get(m);
  if (!list) into.set(m, (list = []));
  list.push(geometry);
}

/** A straight bar between two points. */
function bar(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(t, len, t);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

function placed(s: { x: number; z: number; angle: number }, y = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(-s.angle).setPosition(s.x, y, s.z);
}

function lathe(profile: Array<[number, number]>, segments: number): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

function coolingTower(into: Into, s: Structure): void {
  const R = s.radius;
  const H = s.height;
  const legs = H * 0.08;
  // r(y) of a hyperboloid: waist at three-quarters of the height.
  const waist = 0.6 * R;
  const yw = H * 0.76;
  const profile: Array<[number, number]> = [];
  for (let i = 0; i <= 16; i++) {
    const y = legs + ((H - legs) * i) / 16;
    const k = (y - yw) / (y < yw ? yw - legs : H - yw);
    const top = y < yw ? R : R * 0.68;
    profile.push([Math.sqrt(waist * waist + (top * top - waist * waist) * k * k), y]);
  }
  put(into, CONCRETE, lathe(profile, 40), new THREE.Matrix4().setPosition(s.x, 0, s.z));
  // Raking legs in crossed pairs round the base.
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (const lean of [-1, 1]) {
      const b = a + (lean * Math.PI) / n;
      put(into, CONCRETE, bar(new THREE.Vector3(s.x + Math.cos(a) * R * 1.02, 0, s.z + Math.sin(a) * R * 1.02), new THREE.Vector3(s.x + Math.cos(b) * R, legs + 0.3, s.z + Math.sin(b) * R), 0.5));
    }
  }
  // The pond at the foot.
  put(into, CONCRETE, new THREE.CylinderGeometry(R * 1.06, R * 1.06, 0.6, 40, 1, true), new THREE.Matrix4().setPosition(s.x, 0.3, s.z));
}

function blastFurnace(into: Into, s: Structure): void {
  const H = s.height;
  const R = s.radius;
  const at = placed(s);
  // Hearth, bosh, stack and throat.
  put(into, RUSTY, lathe([[R * 0.8, 0], [R * 0.85, H * 0.2], [R, H * 0.32], [R * 0.72, H * 0.9], [R * 0.55, H], [0.1, H]], 24), at);
  // The charging platform and the gas uptakes, joined over the top to the downcomer.
  put(into, IRON, new THREE.CylinderGeometry(R * 1.1, R * 1.1, 0.6, 16), new THREE.Matrix4().makeTranslation(0, H, 0).premultiply(at));
  for (const side of [-1, 1]) {
    put(into, IRON, new THREE.CylinderGeometry(0.5, 0.5, 6, 8), new THREE.Matrix4().makeTranslation(0, H + 3, side * R * 0.45).premultiply(at));
  }
  put(into, IRON, bar(new THREE.Vector3(0, H + 6, 0), new THREE.Vector3(0, H + 6, -6), 1.2), at);
  put(into, IRON, bar(new THREE.Vector3(0, H + 6, -6), new THREE.Vector3(0, 6, -14), 1.4), at);
  // Columns round the hearth and the skip incline up to the top.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    put(into, IRON, new THREE.BoxGeometry(0.5, H * 0.32, 0.5), new THREE.Matrix4().makeTranslation(Math.cos(a) * (R + 0.6), H * 0.16, Math.sin(a) * (R + 0.6)).premultiply(at));
  }
  for (const side of [-0.8, 0.8]) put(into, STEEL, bar(new THREE.Vector3(R * 5, 0, side), new THREE.Vector3(R * 0.6, H + 0.5, side), 0.45), at);
  for (let k = 1; k < 8; k++) {
    const x = R * 5 + (R * 0.6 - R * 5) * (k / 8);
    const y = (H + 0.5) * (k / 8);
    put(into, STEEL, bar(new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, y, 0), 0.35), at);
  }
}

function stove(into: Into, s: Structure): void {
  const at = placed(s);
  put(into, RUSTY, new THREE.CylinderGeometry(s.radius, s.radius, s.height, 20, 1, true), new THREE.Matrix4().makeTranslation(0, s.height / 2, 0).premultiply(at));
  put(into, RUSTY, new THREE.SphereGeometry(s.radius, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeTranslation(0, s.height, 0).premultiply(at));
}

function headframe(into: Into, s: Structure): void {
  const H = s.height;
  const w = s.radius;
  const at = placed(s);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Four legs tapering in, cross-braced.
  const corners = (y: number) => {
    const k = w * (1 - (0.35 * y) / H);
    return [v(-k, y, -k), v(k, y, -k), v(k, y, k), v(-k, y, k)];
  };
  const base = corners(0);
  const top = corners(H);
  for (let i = 0; i < 4; i++) put(into, STEEL, bar(base[i]!, top[i]!, 0.35), at);
  for (let y = 0; y < H - 0.1; y += 4) {
    const lo = corners(y);
    const hi = corners(Math.min(H, y + 4));
    for (let i = 0; i < 4; i++) {
      put(into, STEEL, bar(hi[i]!, hi[(i + 1) % 4]!, 0.2), at);
      put(into, STEEL, bar(lo[i]!, hi[(i + 1) % 4]!, 0.12), at);
    }
  }
  // Back legs raking down towards the engine house, taking the ropes' pull.
  for (const z of [-w, w]) put(into, STEEL, bar(v(0, H - 1, z * 0.7), v(-H * 0.55, 0, z * 1.2), 0.4), at);
  // The two sheave wheels, side by side, turning in the plane of the ropes.
  for (const z of [-0.8, 0.8]) {
    const wheel = new THREE.TorusGeometry(2.4, 0.12, 6, 28);
    put(into, IRON, wheel, new THREE.Matrix4().makeTranslation(0, H + 1.6, z).premultiply(at));
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI;
      put(into, IRON, bar(v(-Math.cos(a) * 2.4, H + 1.6 - Math.sin(a) * 2.4, z), v(Math.cos(a) * 2.4, H + 1.6 + Math.sin(a) * 2.4, z), 0.08), at);
    }
  }
  // The ropes down to the winding drums.
  for (const z of [-0.8, 0.8]) {
    const g = bar(v(-2.4, H + 1.6, z), v(-20, 6, z * 0.6), 0.06);
    put(into, IRON, g, at);
  }
}

function spoilHeap(into: Into, s: Structure): void {
  const g = new THREE.ConeGeometry(s.radius, s.height, 22, 5);
  const p = g.getAttribute('position');
  let seed = Math.floor(s.x * 13 + s.z * 7);
  const rnd = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0xffff;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > s.height / 2 - 0.01 || y < -s.height / 2 + 0.01) continue;
    const k = 1 + (rnd() - 0.5) * 0.25;
    p.setXYZ(i, p.getX(i) * k, y + (rnd() - 0.5) * 1.2, p.getZ(i) * k);
  }
  // Snap duplicate vertices back together so the cone stays closed: it's indexed, so they're shared already.
  g.computeVertexNormals();
  put(into, SPOIL, g, new THREE.Matrix4().makeTranslation(0, s.height / 2 - 0.3, 0).premultiply(placed(s)));
}

/** One pylon, in its own frame (x along the line): the arms' tips, for the wires. */
const ARMS = [
  { y: 0.62, reach: 4.6 },
  { y: 0.78, reach: 5.4 },
  { y: 0.92, reach: 4.4 },
];

function pylon(into: Into, at: THREE.Matrix4, H: number): void {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const half = (y: number) => 3 - (2.2 * y) / H;
  const ring = (y: number) => {
    const k = half(y);
    return [v(-k, y, -k), v(k, y, -k), v(k, y, k), v(-k, y, k)];
  };
  const base = ring(0);
  const top = ring(H);
  for (let i = 0; i < 4; i++) put(into, STEEL, bar(base[i]!, top[i]!, 0.25), at);
  for (let y = 0; y < H - 0.1; y += 3) {
    const lo = ring(y);
    const hi = ring(Math.min(H, y + 3));
    for (let i = 0; i < 4; i++) {
      put(into, STEEL, bar(hi[i]!, hi[(i + 1) % 4]!, 0.12), at);
      put(into, STEEL, bar(lo[i]!, hi[(i + 1) % 4]!, 0.08), at);
    }
  }
  for (const a of ARMS) {
    const y = a.y * H;
    const k = half(y);
    for (const side of [-1, 1]) {
      put(into, STEEL, bar(v(0, y, side * k), v(0, y, side * a.reach), 0.2), at);
      put(into, STEEL, bar(v(0, y + 1.4, side * k), v(0, y, side * a.reach), 0.12), at);
      // Insulator strings hanging from the tips.
      put(into, IRON, new THREE.CylinderGeometry(0.12, 0.12, 1.6, 6), new THREE.Matrix4().makeTranslation(0, y - 0.8, side * a.reach).premultiply(at));
    }
  }
  // The earth wire's peak.
  put(into, STEEL, bar(v(0, H, 0), v(0, H + 2.5, 0), 0.2), at);
}

function wires(line: PowerLine, ys: number[]): THREE.LineSegments {
  const pts: number[] = [];
  const tip = (p: PowerLine['pylons'][number], y: number, z: number) => {
    const c = Math.cos(p.angle);
    const s = Math.sin(p.angle);
    return [p.x - z * s, y, p.z + z * c] as const;
  };
  for (let i = 0; i < line.pylons.length - 1; i++) {
    const a = line.pylons[i]!;
    const b = line.pylons[i + 1]!;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const sag = span * 0.025;
    const runs: Array<[number, number]> = [[line.height + 2.5, 0]];
    for (const arm of ARMS) for (const side of [-1, 1]) runs.push([arm.y * line.height - 1.6, side * arm.reach]);
    for (const [y, z] of runs) {
      const p = tip(a, y + ys[i]!, z);
      const q = tip(b, y + ys[i + 1]!, z);
      const n = 16;
      for (let k = 0; k < n; k++) {
        for (const t of [k / n, (k + 1) / n]) {
          pts.push(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, WIRE);
}

/** A box from its centre and size, in a structure's frame. */
function block(into: Into, m: THREE.Material, at: THREE.Matrix4, c: [number, number, number], size: [number, number, number]): void {
  put(into, m, new THREE.BoxGeometry(...size).translate(...c), at);
}

/**
 * A building on steel legs over the sidings, wagons running beneath: the
 * colliery's screens (long, with chutes down to each road) or the quarry's
 * loading hopper (a bin tapering to its doors).
 */
function straddling(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 20;
  const W = s.radius;
  const under = 5.4;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Legs either side, braced across the top and diagonally along each side.
  const n = Math.max(2, Math.round(L / 6) + 1);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (L * i) / (n - 1);
    for (const z of [-W, W]) put(into, STEEL, bar(v(x, 0, z), v(x, under, z), 0.35), at);
    put(into, STEEL, bar(v(x, under, -W), v(x, under, W), 0.4), at);
    if (i > 0) for (const z of [-W, W]) put(into, STEEL, bar(v(x - L / (n - 1), 0.4, z), v(x, under - 0.4, z), 0.14), at);
  }
  const top = s.height;
  if (s.kind === 'screens') {
    // The screening floor and picking belts, under a pitched roof.
    block(into, CLADDING, at, [0, (under + top) / 2, 0], [L, top - under, 2 * W + 1]);
    const roof = new THREE.CylinderGeometry(0.01, (2 * W + 2) / Math.SQRT2, 2.4, 4, 1, false, Math.PI / 4);
    roof.scale(L / (2 * W + 2), 1, 1);
    put(into, IRON, roof, new THREE.Matrix4().makeTranslation(0, top + 1.2, 0).premultiply(at));
    // Chutes down over each road's wagons.
    for (const z of [-W / 2, W / 2]) for (let x = -L / 2 + 4; x < L / 2 - 2; x += 8) put(into, IRON, bar(v(x, under + 0.2, z * 0.6), v(x + 1.2, under - 0.8, z), 0.6), at);
  } else {
    // The bin: straight-sided over its legs, then tapering to the doors.
    block(into, CLADDING, at, [0, top - 1.6, 0], [L, 3.2, 2 * W]);
    const big = Math.max(L, 2 * W);
    const hop = new THREE.CylinderGeometry(big / Math.SQRT2, 1.2, top - 3.2 - under + 0.6, 4, 1, false, Math.PI / 4);
    hop.scale(L / big, 1, (2 * W) / big);
    put(into, RUSTY, hop, new THREE.Matrix4().makeTranslation(0, (top - 3.2 + under - 0.6) / 2, 0).premultiply(at));
  }
}

/**
 * The house over a wagon tippler: corrugated iron on a steel frame, open
 * below for both roads, with the motor house for the cage against one leg
 * and a dark grating over the hopper under it.
 */
function tippler(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 13;
  const W = s.radius;
  const under = 5.4;
  const H = s.height;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const x of [-L / 2, 0, L / 2]) {
    for (const z of [-W, W]) put(into, STEEL, bar(v(x, 0, z), v(x, under, z), 0.34), at);
    put(into, STEEL, bar(v(x, under, -W), v(x, under, W), 0.36), at);
  }
  for (const z of [-W, W]) block(into, CLADDING, at, [0, (under + H) / 2, z], [L + 0.4, H - under, 0.12]);
  for (const x of [-L / 2 - 0.2, L / 2 + 0.2]) block(into, CLADDING, at, [x, (under + H) / 2, 0], [0.12, H - under, 2 * W]);
  const roof = new THREE.CylinderGeometry(0.01, (2 * W + 1.2) / Math.SQRT2, 2, 4, 1, false, Math.PI / 4);
  roof.scale((L + 1.2) / (2 * W + 1.2), 1, 1);
  put(into, IRON, roof, new THREE.Matrix4().makeTranslation(0, H + 1, 0).premultiply(at));
  // The motor house outside the legs on the hopper's side, by the foot of the conveyor, and the gratings either side of the road.
  block(into, CLADDING, at, [-L / 2 + 2, 1.5, -W - 1.6], [3.4, 3, 2.6]);
  for (const z of [-2.5, -1.15]) block(into, IRON, at, [0, 0.16, z - W + 3.2 + (z < -2 ? 0 : 2.3)], [5.4, 0.1, 1.1]);
}

/** A pitched roof over `length` by `width`, its eaves at `y`. */
function pitched(into: Into, m: THREE.Material, at: THREE.Matrix4, length: number, width: number, y: number, rise: number, z = 0): void {
  const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, rise)]);
  put(into, m, new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2).rotateY(-Math.PI / 2).translate(0, y, z), at);
}

/**
 * A battery of coke ovens: a long brick block of narrow ovens side by side,
 * an iron door at each end of every one, buttressed between; the gas main
 * along its top on stands, the charging car on its rails there, and the ram
 * that pushes the coke out on its own track along one side.
 */
function cokeOvens(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 80;
  const W = s.radius;
  const H = s.height;
  block(into, FIREBRICK, at, [0, H / 2, 0], [L, H, 2 * W - 1.2]);
  const n = Math.floor(L / 1.5);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + 0.75 + (i * L) / n;
    for (const z of [-1, 1]) {
      block(into, RUSTY, at, [x, H * 0.5, z * (W - 0.5)], [0.6, H * 0.72, 0.2]);
      block(into, IRON, at, [x + L / n / 2, H * 0.5, z * (W - 0.4)], [0.25, H, 0.5]);
    }
  }
  for (const z of [-1, 1]) block(into, CONCRETE, at, [0, H * 0.1, z * (W - 0.1)], [L, 0.3, 1.2]);
  // The gas main, and the car that fills the ovens from the tower.
  put(into, RUSTY, bar(new THREE.Vector3(-L / 2, H + 1.8, -W + 1.6), new THREE.Vector3(L / 2, H + 1.8, -W + 1.6), 1.1), at);
  for (let x = -L / 2 + 2; x < L / 2; x += 6) block(into, IRON, at, [x, H + 0.7, -W + 1.6], [0.3, 1.4, 0.3]);
  block(into, CLADDING, at, [L * 0.2, H + 1.9, 0.8], [4, 3, 5]);
  for (const z of [-1.2, 2.8]) block(into, STEEL, at, [0, H + 0.12, z], [L, 0.15, 0.12]);
  // The ram, in its house on wheels.
  block(into, CLADDING, at, [-L * 0.12, 3, -W - 3.4], [6, 5.4, 4.4]);
  block(into, STEEL, at, [-L * 0.12, H * 0.5, -W - 2], [0.5, 0.8, 4.4]);
}

/**
 * A travelling crane over roads and a stockyard: a girder across on two
 * long runways, held up on rows of posts, with its crab and grab along it.
 */
function gantry(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 80;
  const W = s.radius;
  const H = s.height;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const n = Math.max(2, Math.round(L / 14) + 1);
  for (const z of [-W, W]) {
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + (L * i) / (n - 1);
      put(into, STEEL, bar(v(x, 0, z), v(x, H - 1.4, z), 0.45), at);
      if (i > 0 && i % 2 === 1) put(into, STEEL, bar(v(x - L / (n - 1), 0.4, z), v(x, H - 1.8, z), 0.16), at);
    }
    block(into, STEEL, at, [0, H - 0.9, z], [L + 1, 1.1, 0.5]);
  }
  // The crane, part of the way along: two girders, latticed, and the cab hung beneath at one side.
  const x = L * 0.18;
  for (const dx of [-1.3, 1.3]) {
    block(into, RUSTY, at, [x + dx, H + 1.5, 0], [0.35, 0.35, 2 * W + 1]);
    block(into, RUSTY, at, [x + dx, H, 0], [0.35, 0.35, 2 * W + 1]);
    const bays = Math.max(4, Math.round(W));
    for (let i = 0; i < bays; i++) {
      const z = -W + (2 * W * i) / bays;
      put(into, RUSTY, bar(v(x + dx, i % 2 ? H + 1.5 : H, z), v(x + dx, i % 2 ? H : H + 1.5, z + (2 * W) / bays), 0.14), at);
    }
  }
  block(into, CLADDING, at, [x, H + 2.2, -W * 0.3], [3.4, 1.4, 2.6]);
  block(into, CLADDING, at, [x, H - 1.3, W - 2], [2, 2, 1.8]);
  for (const dz of [-0.5, 0.5]) put(into, IRON, bar(v(x, H + 1.5, -W * 0.3 + dz), v(x, H * 0.62, -W * 0.3 + dz), 0.07), at);
  block(into, IRON, at, [x, H * 0.62 - 0.6, -W * 0.3], [1.6, 1.2, 1.8]);
}

/**
 * A steelworks's melting shop: a great shed of black corrugated iron over
 * the ends of two lines, its ends open below for the trains, with a
 * raised ventilator along the ridge and a glow from the furnaces within.
 */
function meltingShop(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 70;
  const W = s.radius;
  const H = s.height;
  const under = 6.2;
  for (const z of [-W, W]) block(into, CLADDING, at, [0, H / 2, z], [L, H, 0.3]);
  // Ribs down the sides, and a band of glass black with smoke.
  for (let x = -L / 2; x <= L / 2 + 0.1; x += L / 10) for (const z of [-W - 0.25, W + 0.25]) block(into, STEEL, at, [x, H / 2, z], [0.4, H, 0.3]);
  for (const z of [-W - 0.2, W + 0.2]) block(into, IRON, at, [0, H - 3.5, z], [L - 1, 2, 0.12]);
  for (const x of [-L / 2, L / 2]) {
    block(into, CLADDING, at, [x, (under + H) / 2, 0], [0.3, H - under, 2 * W]);
    // Walled between the two doorways at the near end, and right across at the far one.
    block(into, CLADDING, at, [x, under / 2, 0], [0.3, under, x < 0 ? 2 * (W - 10) : 2 * W]);
  }
  pitched(into, IRON, at, L + 1, 2 * W + 1.6, H, 6);
  block(into, CLADDING, at, [0, H + 6, 0], [L * 0.8, 3, 5]);
  pitched(into, IRON, at, L * 0.8 + 0.6, 6, H + 7.5, 1.4);
  // The furnaces, back to back down the middle, their doors alight.
  for (let i = 0; i < 4; i++) {
    const x = -27 + i * 18;
    for (const z of [-1, 1]) {
      block(into, FIREBRICK, at, [x, 3, z * 6], [13, 6, 5]);
      for (const dx of [-4, 0, 4]) block(into, MOLTEN, at, [x + dx, 2.8, z * 8.55], [1.6, 1.5, 0.1]);
    }
  }
}

/**
 * A coal washery: a tall blank concrete box on legs over its roads, wagons
 * running beneath, with a band of glass near the top, the head of its
 * elevator standing above the roof, and water pipes down one end.
 */
function washery(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 22;
  const W = s.radius;
  const under = 5.4;
  const H = s.height;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const x of [-L / 2 + 0.4, -L / 6, L / 6, L / 2 - 0.4]) {
    for (const z of [-W, W]) block(into, CONCRETE, at, [x, under / 2, z], [0.7, under, 0.7]);
    block(into, CONCRETE, at, [x, under - 0.3, 0], [0.7, 0.6, 2 * W]);
  }
  block(into, CONCRETE, at, [0, (under + H) / 2, 0], [L, H - under, 2 * W + 0.8]);
  // The frame shows as ribs up the walls; the glass between them is black with dust.
  for (let i = 0; i <= 5; i++) for (const z of [-W - 0.5, W + 0.5]) block(into, CONCRETE, at, [-L / 2 + 0.3 + (i * (L - 0.6)) / 5, (under + H) / 2, z], [0.5, H - under, 0.4]);
  for (const z of [-W - 0.42, W + 0.42]) for (const y of [H - 2.6, H - 7.4]) block(into, IRON, at, [0, y, z], [L - 1.4, 1.6, 0.1]);
  // The elevator's head, and the hoppers' doors beneath over each road.
  block(into, CLADDING, at, [L / 4, H + 2, 0], [5, 4, 4]);
  for (const z of [-W / 2, W / 2]) for (const x of [-L / 4, L / 4]) block(into, RUSTY, at, [x, under - 0.5, z * 0.55], [2.6, 1, 1.6]);
  // The pipes come down by the outside leg, clear of the roads.
  for (const z of [W - 0.8, W - 0.2, W + 0.4]) put(into, RUSTY, bar(v(-L / 2 - 0.4, 0, z), v(-L / 2 - 0.4, H - 1, z), 0.35), at);
}

/** A settling tank for a washery's water: a round concrete tank up on legs, its floor a shallow cone, a footbridge over it. */
function thickener(into: Into, s: Structure): void {
  const at = placed(s);
  const R = s.radius;
  const H = s.height;
  const lip = H * 0.68;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    block(into, CONCRETE, at, [Math.cos(a) * R * 0.86, lip / 2, Math.sin(a) * R * 0.86], [0.6, lip, 0.6]);
  }
  put(into, CONCRETE, lathe([[0.6, lip - 2], [R, lip], [R, H], [R - 0.3, H], [R - 0.3, H - 0.6], [0.1, H - 0.6]], 28), at);
  block(into, STEEL, at, [0, H + 0.3, 0], [2 * R, 0.25, 1.2]);
  for (const z of [-0.55, 0.55]) block(into, STEEL, at, [0, H + 1.3, z], [2 * R, 0.08, 0.08]);
}

/** A conveyor in a covered gantry, rising from near the ground along `angle` for `radius`, on trestles; or clear across from one building to another. */
function conveyor(into: Into, s: Structure): void {
  const at = placed(s);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const from = v(0, s.from ?? 1.2, 0);
  const to = v(s.radius, s.height, 0);
  const box = new THREE.BoxGeometry(from.distanceTo(to), 1.8, 1.6);
  box.rotateZ(Math.atan2(to.y - from.y, to.x - from.x));
  box.translate((from.x + to.x) / 2, (from.y + to.y) / 2 + 0.6, 0);
  put(into, CLADDING, box, at);
  const trestles = [...(s.legs ?? [])];
  if (s.from === undefined) for (let x = 8; x < s.radius - 2; x += 9) trestles.push(x);
  for (const x of trestles) {
    const y = from.y + ((to.y - from.y) * x) / s.radius;
    for (const z of [-0.9, 0.9]) put(into, STEEL, bar(v(x, 0, z * 1.4), v(x, y, z), 0.22), at);
    put(into, STEEL, bar(v(x, y * 0.5, -1.1), v(x, y * 0.5, 1.1), 0.14), at);
  }
}

/** A heap: round, or long and round-ended along `angle`; a tip a lumpy cone, a stack flatter-topped. */
function stockpile(into: Into, s: Structure): void {
  const r = s.radius;
  const ROUND = 26;
  const g = new THREE.SphereGeometry(r, ROUND, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = g.getAttribute('position');
  let seed = Math.floor(Math.abs(s.x * 13 + s.z * 7)) + 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0xffff;
  const stretch = Math.max(0, (s.length ?? 0) / 2 - r);
  const cone = (s.tone === 'spoil' || s.tone === 'ash') && !s.length;
  let first = 1;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    const y = p.getY(i) / r;
    let z = p.getZ(i);
    if (cone) {
      const a = Math.atan2(z, x);
      x = Math.cos(a) * r * (1 - y);
      z = Math.sin(a) * r * (1 - y);
    }
    x += Math.sign(x) * stretch;
    // (The last point of each ring is its first again: lumped the same, or the heap splits down the join.)
    const lump = i % (ROUND + 1) === ROUND ? first : y > 0.02 && y < 0.98 ? 1 + (rnd() - 0.5) * 0.18 : 1;
    if (i % (ROUND + 1) === 0) first = lump;
    p.setXYZ(i, x * lump, y * s.height, z * lump);
  }
  g.computeVertexNormals();
  put(into, HEAP[s.tone ?? 'spoil'], g, new THREE.Matrix4().makeTranslation(0, -0.3, 0).premultiply(placed(s)));
}

/** New bricks stacked in hacks along `angle`, waiting to be loaded. */
function bricks(into: Into, s: Structure): void {
  const at = placed(s);
  const L = s.length ?? 30;
  let seed = Math.floor(Math.abs(s.x * 3 + s.z * 11)) + 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0xffff;
  for (let x = -L / 2 + 1.5; x < L / 2 - 1; x += 3.2) {
    for (let z = -s.radius + 1; z <= s.radius - 1; z += 2.6) {
      if (rnd() < 0.15) continue;
      const h = s.height * (0.7 + rnd() * 0.5);
      block(into, BRICKS, at, [x, h / 2, z], [2.4, h, 1.6]);
    }
  }
}

export function createIndustry(city: City, ground: (x: number, z: number) => number = () => 0): THREE.Group {
  const group = new THREE.Group();
  group.name = 'industry';
  const into: Into = new Map();
  for (const s of city.structures) {
    // (An engine's shed, coal and water are drawn with the railway's own.)
    if (s.kind === 'locoShed' || s.kind === 'coalStaithe' || s.kind === 'waterTank') continue;
    if (s.kind === 'coolingTower') coolingTower(into, s);
    else if (s.kind === 'blastFurnace') blastFurnace(into, s);
    else if (s.kind === 'stove') stove(into, s);
    else if (s.kind === 'headframe') headframe(into, s);
    else if (s.kind === 'screens' || s.kind === 'hopper') straddling(into, s);
    else if (s.kind === 'conveyor') conveyor(into, s);
    else if (s.kind === 'stockpile') stockpile(into, s);
    else if (s.kind === 'bricks') bricks(into, s);
    else if (s.kind === 'washery') washery(into, s);
    else if (s.kind === 'thickener') thickener(into, s);
    else if (s.kind === 'tippler') tippler(into, s);
    else if (s.kind === 'cokeOvens') cokeOvens(into, s);
    else if (s.kind === 'gantry') gantry(into, s);
    else if (s.kind === 'meltingShop') meltingShop(into, s);
    else spoilHeap(into, s);
  }
  for (const line of city.powerLines) {
    const ys = line.pylons.map((p) => ground(p.x, p.z));
    line.pylons.forEach((p, i) => pylon(into, placed(p, ys[i]), line.height));
    group.add(wires(line, ys));
  }
  for (const [material, list] of into) {
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (merged) group.add(new THREE.Mesh(merged, material));
  }
  return group;
}
