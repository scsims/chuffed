import { chance, intRange, mulberry32, pick, range, weighted, type Rng } from './random';
import { PointField } from './PointField';

/**
 * A fictional northern industrial city, laid out from a seed.
 *
 * The city is split into districts (a Voronoi diagram of jittered seed
 * points), each with its own character, street grid and angle:
 *
 * - industrial: cotton mills five to seven storeys high with an engine
 *   house and a tall round chimney, canal-side warehouses, north-light
 *   ("sawtooth") roofed works, and a gasworks or two. Close to the railway
 *   and the canal, as they were.
 * - terraces: Manchester's red-brick two-up two-down rows, back to back
 *   across a yard and back alley, with a pub on the odd corner and a church
 *   in each neighbourhood.
 * - tenements: Glasgow's four-storey sandstone tenements, red or blond, built
 *   round the edge of each block with a back court in the middle.
 * - centre: tall warehouses and offices, and a town hall with a clock tower.
 *
 * Streets are the gaps between blocks. Nothing is built within the
 * railway's corridor or the canal's.
 *
 * Coordinates are metres in the ground plane (x east, z south, as in the
 * track layout). Angles are radians from +x towards +z.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export type DistrictKind = 'industrial' | 'terraces' | 'tenements' | 'centre';
export type Material = 'redBrick' | 'sootyBrick' | 'millBrick' | 'redSandstone' | 'blondSandstone' | 'stone';
export type BuildingKind =
  | 'terrace'
  | 'pub'
  | 'tenement'
  | 'mill'
  | 'warehouse'
  | 'works'
  | 'office'
  | 'engineHouse'
  | 'retortHouse'
  | 'church'
  | 'townHall'
  | 'station';
export type Roof = 'pitched' | 'flat' | 'sawtooth' | 'hipped';

export interface Building {
  kind: BuildingKind;
  /** Centre of the footprint. */
  x: number;
  z: number;
  /** Footprint along `angle` (a pitched roof's ridge runs this way) and across it. */
  length: number;
  depth: number;
  angle: number;
  /** Height to the eaves (top of the walls), m. */
  height: number;
  storeys: number;
  roof: Roof;
  material: Material;
  /** Colour variation, 0–1. */
  tint: number;
  /** A tower within the footprint: church or town hall. `offset` is along the length from the centre. */
  tower?: { offset: number; size: number; height: number; spire: boolean };
}

/** A free-standing round mill or works chimney. */
export interface Chimney {
  x: number;
  z: number;
  height: number;
  baseRadius: number;
  topRadius: number;
  /** Working: smoke pours from it. */
  smoking: boolean;
}

export interface Gasholder {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface District extends Vec2 {
  kind: DistrictKind;
  angle: number;
  /** Stone for tenements and grand buildings in this district. */
  stone: Material;
}

export interface Block {
  corners: [Vec2, Vec2, Vec2, Vec2];
  district: number;
}

export interface Canal {
  path: Vec2[];
  /** Water width, m; a towpath runs along each side. */
  width: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface City {
  seed: number;
  bounds: Bounds;
  districts: District[];
  blocks: Block[];
  buildings: Building[];
  chimneys: Chimney[];
  gasholders: Gasholder[];
  canal: Canal;
}

export interface CityOptions {
  seed: number;
  /** Points along the railway (every few metres): nothing is built near them. */
  rail: Vec2[];
  /** The main line's course, west to east: the canal and the districts beside it follow it. */
  line?: Vec2[];
  bounds?: Bounds;
}

/** Nothing built closer than this to a track centre line, m. */
export const RAIL_CLEARANCE = 16;
const CANAL_WIDTH = 14;
/** Nothing built closer than this to the canal's centre line, m: water, towpaths, wharf edge. */
export const CANAL_CLEARANCE = CANAL_WIDTH / 2 + 6;

const DEFAULT_BOUNDS: Bounds = { minX: -1300, maxX: 1300, minZ: -1000, maxZ: 1000 };

interface Style {
  blockLength: number;
  blockDepth: number;
  street: number;
}

const STYLES: Record<DistrictKind, Style> = {
  terraces: { blockLength: 115, blockDepth: 38, street: 9 },
  tenements: { blockLength: 95, blockDepth: 82, street: 15 },
  industrial: { blockLength: 125, blockDepth: 78, street: 12 },
  centre: { blockLength: 80, blockDepth: 62, street: 14 },
};

/** A block's own frame: centre, angle, and half sizes. */
interface Frame {
  x: number;
  z: number;
  angle: number;
  length: number;
  depth: number;
  district: number;
}

export function generateCity(options: CityOptions): City {
  const rng = mulberry32(options.seed);
  const bounds = options.bounds ?? DEFAULT_BOUNDS;

  const rail = new PointField(20);
  for (const p of options.rail) rail.add(p.x, p.z);

  const line = options.line && options.line.length > 1 ? options.line : null;
  const canal = layCanal(rng, bounds, line);
  const canalField = new PointField(20);
  for (let i = 0; i < canal.path.length - 1; i++) {
    const a = canal.path[i]!;
    const b = canal.path[i + 1]!;
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4);
    for (let k = 0; k < n; k++) canalField.add(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n);
  }

  const districts = placeDistricts(rng, bounds, rail, canalField, line, canal);
  const city: City = { seed: options.seed, bounds, districts, blocks: [], buildings: [], chimneys: [], gasholders: [], canal };

  const nearestDistrict = (x: number, z: number) => {
    let best = 0;
    let bestD = Infinity;
    districts.forEach((d, i) => {
      const dd = (d.x - x) ** 2 + (d.z - z) ** 2;
      if (dd < bestD) {
        bestD = dd;
        best = i;
      }
    });
    return best;
  };

  // Lay out each district's blocks on its own grid, keeping those that lie
  // wholly within the district and clear of the railway and canal.
  const frames: Frame[] = [];
  districts.forEach((d, di) => {
    const style = STYLES[d.kind];
    const pitchL = style.blockLength + style.street;
    const pitchD = style.blockDepth + style.street;
    const reach = 750;
    for (let i = -Math.ceil(reach / pitchL); i <= Math.ceil(reach / pitchL); i++) {
      for (let j = -Math.ceil(reach / pitchD); j <= Math.ceil(reach / pitchD); j++) {
        const c = toWorld(d, d.angle, i * pitchL, j * pitchD);
        const frame: Frame = { x: c.x, z: c.z, angle: d.angle, length: style.blockLength, depth: style.blockDepth, district: di };
        fitBlock(frame, 0, (f) => {
          const pts = samplePoints(f);
          if (!pts.every((p) => inBounds(p, bounds) && nearestDistrict(p.x, p.z) === di)) return 'outside';
          if (pts.some((p) => rail.near(p.x, p.z, RAIL_CLEARANCE) || canalField.near(p.x, p.z, CANAL_CLEARANCE))) return 'blocked';
          return 'ok';
        }).forEach((f) => frames.push(f));
      }
    }
  });

  // Landmarks: one church per residential district, a town hall in the
  // centre, and a gasworks or two among the industry.
  const special = new Map<Frame, 'church' | 'townHall' | 'gasworks'>();
  districts.forEach((d, di) => {
    const own = frames.filter((f) => f.district === di);
    if (own.length === 0) return;
    const nearest = own.reduce((a, b) => ((a.x - d.x) ** 2 + (a.z - d.z) ** 2 < (b.x - d.x) ** 2 + (b.z - d.z) ** 2 ? a : b));
    if (d.kind === 'terraces' || d.kind === 'tenements') special.set(nearest, 'church');
    if (d.kind === 'centre') special.set(nearest, 'townHall');
  });
  const bigIndustrial = frames.filter((f) => districts[f.district]!.kind === 'industrial' && f.length >= 100 && f.depth >= 70);
  for (let n = 0; n < 2 && bigIndustrial.length > 0; n++) {
    const f = bigIndustrial.splice(Math.floor(rng() * bigIndustrial.length), 1)[0]!;
    special.set(f, 'gasworks');
  }

  for (const f of frames) {
    city.blocks.push({ corners: blockCorners(f), district: f.district });
    const d = districts[f.district]!;
    const near = canalField.distance(f.x, f.z, 200) < 160;
    switch (special.get(f) ?? d.kind) {
      case 'church':
        church(rng, f, d, city);
        break;
      case 'townHall':
        townHall(rng, f, d, city);
        break;
      case 'gasworks':
        gasworks(rng, f, city);
        break;
      case 'terraces':
        terraces(rng, f, city);
        break;
      case 'tenements':
        tenements(rng, f, d, city);
        break;
      case 'industrial':
        industrial(rng, f, near, city);
        break;
      case 'centre':
        centre(rng, f, d, city);
        break;
    }
  }
  return city;
}

// ---- Districts, canal, blocks ----------------------------------------------

/** The canal: north of the railway, keeping company with it across the city, as they did. */
function layCanal(rng: Rng, b: Bounds, line: Vec2[] | null): Canal {
  const p1 = range(rng, 0, Math.PI * 2);
  const p2 = range(rng, 0, Math.PI * 2);
  const base = range(rng, -190, -160);
  const path: Vec2[] = [];
  for (let x = b.minX - 50; x <= b.maxX + 50; x += 20) {
    const railZ = line ? zAlong(line, x) : 0;
    path.push({ x, z: railZ + base + 50 * Math.sin(x / 260 + p1) + 22 * Math.sin(x / 97 + p2) });
  }
  return { path, width: CANAL_WIDTH };
}

function placeDistricts(rng: Rng, b: Bounds, rail: PointField, canal: PointField, line: Vec2[] | null, canalLine: Canal): District[] {
  const cols = Math.max(3, Math.round((b.maxX - b.minX) / 370));
  const rows = 5;
  const w = (b.maxX - b.minX) / cols;
  const h = (b.maxZ - b.minZ) / rows;
  const seeds: Vec2[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      seeds.push({ x: b.minX + (i + 0.5 + range(rng, -0.3, 0.3)) * w, z: b.minZ + (j + 0.5 + range(rng, -0.3, 0.3)) * h });
    }
  }
  // The centre: west of the yard, by the canal.
  const tx = range(rng, -800, -450);
  const target = { x: tx, z: zAlong(canalLine.path, tx) - range(rng, 140, 300) };
  const centre = seeds.reduce((a, s) => ((s.x - target.x) ** 2 + (s.z - target.z) ** 2 < (a.x - target.x) ** 2 + (a.z - target.z) ** 2 ? s : a));

  return seeds.map((s) => {
    const byLine = Math.min(rail.distance(s.x, s.z, 400), canal.distance(s.x, s.z, 400));
    let kind: DistrictKind;
    if (s === centre) kind = 'centre';
    else if (byLine < 260 && chance(rng, 0.85)) kind = 'industrial';
    // Glasgow to the east, Manchester to the west, with a little mixing.
    else if (s.x > 150 ? chance(rng, 0.8) : chance(rng, 0.12)) kind = 'tenements';
    else kind = 'terraces';
    // Districts by the railway follow its line; others wander a little.
    const along = line ? headingAlong(line, s.x) : 0;
    const angle = byLine < 260 ? along + range(rng, -0.06, 0.06) : range(rng, -0.4, 0.4);
    const stone: Material = kind === 'tenements' ? pick(rng, ['redSandstone', 'blondSandstone'] as const) : pick(rng, ['stone', 'redSandstone'] as const);
    return { ...s, kind, angle, stone };
  });
}

/** The z of a west-to-east line at x (held level beyond its ends). */
export function zAlong(line: Vec2[], x: number): number {
  const i = segmentAt(line, x);
  const a = line[i]!;
  const b = line[i + 1]!;
  const t = Math.min(1, Math.max(0, (x - a.x) / (b.x - a.x || 1)));
  return a.z + (b.z - a.z) * t;
}

function headingAlong(line: Vec2[], x: number): number {
  const i = segmentAt(line, x);
  const a = line[i]!;
  const b = line[i + 1]!;
  return Math.atan2(b.z - a.z, b.x - a.x);
}

function segmentAt(line: Vec2[], x: number): number {
  let i = 0;
  while (i < line.length - 2 && line[i + 1]!.x < x) i++;
  return i;
}

function toWorld(origin: Vec2, angle: number, lx: number, lz: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: origin.x + lx * c - lz * s, z: origin.z + lx * s + lz * c };
}

function blockCorners(f: Frame): [Vec2, Vec2, Vec2, Vec2] {
  const l = f.length / 2;
  const d = f.depth / 2;
  return [toWorld(f, f.angle, -l, -d), toWorld(f, f.angle, l, -d), toWorld(f, f.angle, l, d), toWorld(f, f.angle, -l, d)];
}

/** Points round the edge and across the inside of a block, for clearance tests. */
function samplePoints(f: Frame): Vec2[] {
  const pts: Vec2[] = [];
  const nl = Math.ceil(f.length / 8);
  const nd = Math.ceil(f.depth / 8);
  for (let i = 0; i <= nl; i++) {
    for (let j = 0; j <= nd; j++) {
      pts.push(toWorld(f, f.angle, -f.length / 2 + (f.length * i) / nl, -f.depth / 2 + (f.depth * j) / nd));
    }
  }
  return pts;
}

const inBounds = (p: Vec2, b: Bounds) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;

/**
 * Keep a block if it fits; if the railway or canal cuts it, try its halves
 * (twice over), so the city comes right up to the line.
 */
function fitBlock(f: Frame, depth: number, test: (f: Frame) => 'ok' | 'outside' | 'blocked'): Frame[] {
  const r = test(f);
  if (r === 'ok') return [f];
  if (r === 'outside' && depth > 1) return [];
  if (depth >= 3 || Math.max(f.length, f.depth) < 36) return [];
  const gap = 6;
  const alongLength = f.length >= f.depth;
  const half = ((alongLength ? f.length : f.depth) - gap) / 2;
  const shift = (half + gap) / 2;
  return [-1, 1].flatMap((sign) => {
    const c = alongLength ? toWorld(f, f.angle, sign * shift, 0) : toWorld(f, f.angle, 0, sign * shift);
    const child: Frame = { ...f, x: c.x, z: c.z, length: alongLength ? half : f.length, depth: alongLength ? f.depth : half };
    return fitBlock(child, depth + 1, test);
  });
}

// ---- Filling blocks ---------------------------------------------------------

/** Add a building placed in a block's own frame. */
function put(
  city: City,
  f: Frame,
  lx: number,
  lz: number,
  props: Omit<Building, 'x' | 'z' | 'angle'> & { turn?: boolean },
): void {
  const { turn, ...rest } = props;
  if (rest.length < 3 || rest.depth < 3) return;
  const c = toWorld(f, f.angle, lx, lz);
  city.buildings.push({ ...rest, x: c.x, z: c.z, angle: f.angle + (turn ? Math.PI / 2 : 0) });
}

function chimney(rng: Rng, city: City, f: Frame, lx: number, lz: number, tall: boolean): void {
  const c = toWorld(f, f.angle, lx, lz);
  const height = tall ? range(rng, 48, 72) : range(rng, 28, 40);
  city.chimneys.push({
    ...c,
    height,
    baseRadius: height * 0.055,
    topRadius: height * 0.03,
    smoking: chance(rng, tall ? 0.65 : 0.45),
  });
}

/** Rows of two-up two-down houses along both long sides, back to back across the yards. */
function terraces(rng: Rng, f: Frame, city: City): void {
  const depth = 8.5;
  const house = 5;
  // A shallow block (cut short by the railway) has room for one row only.
  const rows = f.depth >= 2 * depth + 4 ? [-1, 1] : f.depth >= depth + 1 ? [0] : [];
  for (const side of rows) {
    const lz = side * (f.depth / 2 - depth / 2);
    let x = -f.length / 2;
    while (x < f.length / 2 - house) {
      const pubHere = x === -f.length / 2 && chance(rng, 0.18);
      if (pubHere) {
        put(city, f, x + 5, lz, {
          kind: 'pub',
          length: 10,
          depth: depth + 1,
          height: 9.6,
          storeys: 3,
          roof: 'hipped',
          material: 'sootyBrick',
          tint: rng(),
        });
        x += 11.5;
        continue;
      }
      const houses = Math.min(intRange(rng, 6, 12), Math.floor((f.length / 2 - x) / house));
      if (houses < 2) break;
      const run = houses * house;
      put(city, f, x + run / 2, lz, {
        kind: 'terrace',
        length: run,
        depth,
        height: 6.6,
        storeys: 2,
        roof: 'pitched',
        material: 'redBrick',
        tint: rng(),
      });
      x += run + 1.5; // a ginnel between runs
    }
  }
}

/** Sandstone tenements round the edge of the block, a back court inside. */
function tenements(rng: Rng, f: Frame, d: District, city: City): void {
  const depth = 12;
  const storeys = chance(rng, 0.25) ? 5 : 4;
  const height = storeys * 3.5;
  const range_ = (length: number, place: (offset: number, len: number) => void) => {
    // Split each side into closes of differing tint.
    let at = -length / 2;
    while (at < length / 2 - 1) {
      const len = Math.min(length / 2 - at, range(rng, 16, 30));
      place(at + len / 2, len);
      at += len;
    }
  };
  const common = { kind: 'tenement' as const, depth, height, storeys, roof: 'pitched' as const, material: d.stone };
  if (f.depth < 2 * depth + 4) {
    // A shallow block: one range down the middle.
    if (f.depth >= depth + 1) range_(f.length, (o, len) => put(city, f, o, 0, { ...common, length: len, tint: rng() }));
    return;
  }
  for (const side of [-1, 1]) {
    range_(f.length, (o, len) => put(city, f, o, side * (f.depth / 2 - depth / 2), { ...common, length: len, tint: rng() }));
    range_(f.depth - 2 * depth, (o, len) =>
      put(city, f, side * (f.length / 2 - depth / 2), o, { ...common, length: len, tint: rng(), turn: true }),
    );
  }
}

/** Mills, warehouses or works, with their chimneys. */
function industrial(rng: Rng, f: Frame, byCanal: boolean, city: City): void {
  const kind = weighted(
    rng,
    byCanal
      ? ([['mill', 0.6], ['warehouse', 0.25], ['works', 0.15]] as const)
      : ([['works', 0.45], ['mill', 0.3], ['warehouse', 0.25]] as const),
  );
  if (kind === 'mill' && f.length >= 70 && f.depth >= 45) {
    const length = Math.min(f.length - 16, range(rng, 60, 105));
    const depth = Math.min(f.depth - 22, range(rng, 20, 28));
    const storeys = intRange(rng, 4, 7);
    const front = f.depth / 2 - depth / 2 - 3;
    put(city, f, 0, front, { kind: 'mill', length, depth, height: storeys * 3.8, storeys, roof: 'flat', material: 'millBrick', tint: rng() });
    // Engine house and chimney behind, in the mill yard.
    const behind = front - depth / 2 - 8;
    put(city, f, -length / 2 + 9, behind, { kind: 'engineHouse', length: 12, depth: 9, height: 11, storeys: 1, roof: 'pitched', material: 'millBrick', tint: rng(), turn: true });
    if (behind - 14 > -f.depth / 2 + 4) chimney(rng, city, f, -length / 2 + 9, behind - 12, true);
    // Along the back: a second, older mill, or warehouses and stores.
    const back = -f.depth / 2 + 10;
    const room = front - depth / 2 - (back + 9);
    const right = f.length / 2 - 4;
    const left = -length / 2 + 18; // clear of the engine house and chimney
    if (room > 4 && right - left > 25) {
      const storeys = chance(rng, 0.5) ? intRange(rng, 3, 5) : 2;
      put(city, f, (left + right) / 2, back - 1, {
        kind: storeys > 2 ? 'mill' : 'warehouse',
        length: right - left,
        depth: 16,
        height: storeys * 3.6,
        storeys,
        roof: 'pitched',
        material: storeys > 2 ? 'millBrick' : 'sootyBrick',
        tint: rng(),
      });
    }
    return;
  }
  if (kind === 'warehouse' || f.length < 40 || f.depth < 30) {
    const storeys = intRange(rng, 4, 6);
    const depth = Math.min(f.depth - 8, range(rng, 22, 32));
    put(city, f, 0, f.depth / 2 - depth / 2 - 3, {
      kind: 'warehouse',
      length: f.length - 10,
      depth,
      height: storeys * 3.5,
      storeys,
      roof: chance(rng, 0.5) ? 'flat' : 'hipped',
      material: 'sootyBrick',
      tint: rng(),
    });
    return;
  }
  // Works: a big north-light shed with an office range at the front.
  put(city, f, 0, -6, { kind: 'works', length: f.length - 10, depth: f.depth - 24, height: 7.5, storeys: 1, roof: 'sawtooth', material: 'sootyBrick', tint: rng() });
  put(city, f, 0, f.depth / 2 - 6, { kind: 'office', length: Math.min(40, f.length - 20), depth: 9, height: 7, storeys: 2, roof: 'pitched', material: 'redBrick', tint: rng() });
  // Chimney in the front corner, beside the offices (which stop 10 m short of the end).
  if (chance(rng, 0.5)) chimney(rng, city, f, f.length / 2 - 5.5, f.depth / 2 - 7, false);
}

function gasworks(rng: Rng, f: Frame, city: City): void {
  const count = f.length > 130 ? intRange(rng, 2, 3) : 1;
  const slot = (f.length - 10) / count;
  const radius = Math.min(slot / 2 - 4, f.depth / 2 - 22, range(rng, 16, 26));
  for (let i = 0; i < count; i++) {
    const c = toWorld(f, f.angle, -f.length / 2 + 5 + slot * (i + 0.5), -8);
    city.gasholders.push({ ...c, radius, height: range(rng, 16, 32) });
  }
  put(city, f, 0, f.depth / 2 - 8, { kind: 'retortHouse', length: Math.min(60, f.length - 20), depth: 12, height: 13, storeys: 2, roof: 'pitched', material: 'sootyBrick', tint: rng() });
  chimney(rng, city, f, f.length / 2 - 7, f.depth / 2 - 8, false);
}

function centre(rng: Rng, f: Frame, d: District, city: City): void {
  // Warehouses and offices round the block, palazzo-style, five or six storeys.
  const depth = Math.min(16, f.depth / 2 - 1);
  if (depth < 8) {
    // Too shallow to build round: one range down the middle.
    put(city, f, 0, 0, { kind: 'warehouse', length: f.length - 2, depth: f.depth - 2, height: 20, storeys: 5, roof: 'flat', material: 'sootyBrick', tint: rng() });
    return;
  }
  for (const side of [-1, 1]) {
    const pieces = intRange(rng, 1, 3);
    for (let i = 0; i < pieces; i++) {
      const len = f.length / pieces;
      const storeys = intRange(rng, 5, 6);
      put(city, f, -f.length / 2 + len * (i + 0.5), side * (f.depth / 2 - depth / 2), {
        kind: 'warehouse',
        length: len - 0.5,
        depth,
        height: storeys * 4,
        storeys,
        roof: chance(rng, 0.6) ? 'hipped' : 'flat',
        material: chance(rng, 0.5) ? d.stone : 'sootyBrick',
        tint: rng(),
      });
    }
    put(city, f, side * (f.length / 2 - depth / 2), 0, {
      kind: 'office',
      length: f.depth - 2 * depth - 0.5,
      depth,
      height: 18,
      storeys: 4,
      roof: 'flat',
      material: d.stone,
      tint: rng(),
      turn: true,
    });
  }
}

function church(rng: Rng, f: Frame, d: District, city: City): void {
  const length = Math.min(f.length - 20, 34);
  const depth = Math.min(f.depth - 8, 14);
  put(city, f, 0, 0, {
    kind: 'church',
    length,
    depth,
    height: 10,
    storeys: 1,
    roof: 'pitched',
    material: d.kind === 'tenements' ? d.stone : 'sootyBrick',
    tint: rng(),
    tower: { offset: -length / 2 + 3.5, size: Math.min(7, depth), height: range(rng, 22, 28), spire: chance(rng, 0.6) },
  });
}

function townHall(rng: Rng, f: Frame, d: District, city: City): void {
  put(city, f, 0, 0, {
    kind: 'townHall',
    length: f.length - 8,
    depth: f.depth - 8,
    height: 20,
    storeys: 4,
    roof: 'hipped',
    material: d.stone === 'stone' ? 'blondSandstone' : d.stone,
    tint: rng(),
    tower: { offset: 0, size: 11, height: range(rng, 62, 75), spire: true },
  });
}

/** Points every `step` metres along a track's centre lines, for keeping the city off the railway. */
export function sampleLines(lines: Vec2[][], step = 5): Vec2[] {
  const out: Vec2[] = [];
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
      for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    const last = line[line.length - 1];
    if (last) out.push(last);
  }
  return out;
}
