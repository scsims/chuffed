import { footballOf, theatresOf } from './venues';
import { atOnce, type Pieces } from './pieces';
import { chance, intRange, mulberry32, pick, range, weighted, type Rng } from './random';
import { PointField } from './PointField';
import { bridgeClearance, type Bridge } from './bridges';
import type { TownKind } from './network';
import { layDockArm, type CanalArm, type DockArmSite } from './dockArm';
import { OWNERS } from './moorings';

/**
 * A fictional northern industrial city, laid out from a seed.
 *
 * The city is split into districts (a Voronoi diagram of jittered seed
 * points), each with its own character, street grid and angle:
 *
 * - industrial: cotton mills five to seven storeys high with an engine
 *   house and a tall round chimney, and a gasworks or two; otherwise each
 *   block is split into plots, one firm to each: canal warehouses with
 *   their hoists, north-light ("sawtooth") roofed works, small factories,
 *   foundries under lanterned roofs, multi-span depots, a brewery with its
 *   maltings and kilns, chemical and dye works with their tanks, and open
 *   yards. Only some have a tall chimney. Close to the railway and the
 *   canal, as they were.
 * - terraces: Manchester's red-brick two-up two-down rows, back to back
 *   across a yard and back alley, with a pub on the odd corner and a church
 *   in each neighbourhood.
 * - tenements: Glasgow's four-storey sandstone tenements, red or blond, built
 *   round the edge of each block with a back court in the middle.
 * - centre: tall warehouses and offices, and a town hall with a clock tower.
 *
 * Across the town a slowly varying "character" (how old, how well off)
 * shifts the houses from block to block: wider or narrower, two storeys
 * or three, brighter or sootier brick. And small works are tucked in
 * among the houses, as they were.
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

/** (By the sea, there are cottages, on narrow streets, and boarding houses instead of works, terraces and tenements.) */
export type DistrictKind = 'industrial' | 'terraces' | 'tenements' | 'centre' | 'villas' | 'cottages' | 'boarding';
export type Material = 'redBrick' | 'sootyBrick' | 'millBrick' | 'redSandstone' | 'blondSandstone' | 'stone' | 'render';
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
  | 'station'
  | 'shop'
  | 'baths'
  | 'cinema'
  | 'theatre'
  | 'chapel'
  | 'club'
  | 'villa'
  | 'factory'
  | 'foundry'
  | 'depot'
  | 'brewhouse'
  | 'maltings'
  | 'kiln'
  | 'shed'
  | 'bank'
  | 'store'
  | 'cottage'
  | 'boarding'
  | 'hotel';
/**
 * pitched, hipped, flat (behind a parapet), sawtooth (north lights),
 * monitor (pitched, with a glazed lantern along the ridge) and ridged
 * (several pitched spans side by side, valley gutters between).
 */
export type Roof = 'pitched' | 'flat' | 'sawtooth' | 'hipped' | 'monitor' | 'ridged';
export type SignKind = 'shop' | 'pub' | 'cinema' | 'club' | 'baths' | 'theatre' | 'hall';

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
  /** Rendered walls' colourwash; white, left out. */
  wash?: number;
  /** Whose paint's on its window frames, 0–1: one firm's buildings share it (otherwise it's picked by `tint`). */
  paint?: number;
  /**
   * A painted front on the ground floor: a shop's fascia and windows, a
   * pub's tiled front and name board, a picture house's canopy. On the
   * side `front` (±1 across the depth) facing the street; `variant` picks
   * the name and colours.
   */
  sign?: { kind: SignKind; front: 1 | -1; variant: number };
  /** A tower within the footprint: church or town hall. `offset` is along the length from the centre. */
  tower?: { offset: number; size: number; height: number; spire: boolean };
  /** A square brick stack against the back wall, `offset` along the length, rising `height` above the ridge; `size` square, if not a works's. */
  stack?: { offset: number; height: number; size?: number };
  /** A warehouse's hoist (a lucam): a timber box jutting from the top of the street front, `offset` along the length. */
  lucam?: { offset: number };
  /** A ridged roof's number of spans. */
  spans?: number;
  /** Bay windows up the front, on the side `front` (±1 across the depth): one to each of `count` houses. */
  bays?: { count: number; front: 1 | -1 };
}

/** A works tank: vats, acid and the like, on a low brick base. */
export interface Tank {
  x: number;
  z: number;
  radius: number;
  height: number;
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

/** A heavy-industry structure that isn't a building: drawn by its own renderer. */
/**
 * Also, at the mineral branches' works: a colliery's screens and a quarry's
 * loading hopper, each on legs straddling the sidings; a conveyor rising
 * from the ground; a stockpile of coal, stone or spoil; and a brickworks's
 * stacks of finished bricks. And where a large works keeps its own engines,
 * their shed (its doors back along `angle`), and the staithe and tank they
 * coal and water at, the road on their left looking along `angle`.
 */
export type StructureKind = 'coolingTower' | 'blastFurnace' | 'stove' | 'headframe' | 'spoilHeap' | 'screens' | 'hopper' | 'conveyor' | 'stockpile' | 'bricks' | 'washery' | 'thickener' | 'tippler' | 'cokeOvens' | 'gantry' | 'meltingShop' | 'locoShed' | 'coalStaithe' | 'waterTank';

export interface Structure {
  kind: StructureKind;
  x: number;
  z: number;
  /** Which way it faces: a headframe's wheels turn in this plane, a furnace's incline climbs along it. */
  angle: number;
  height: number;
  /**
   * Base radius (a headframe's: half its footprint; a straddling
   * structure's, a stockpile's or a stack yard's: half its width across; a
   * conveyor's: its length along the ground).
   */
  radius: number;
  /** Length along `angle`, for what's longer than it's wide. */
  length?: number;
  /** A conveyor's carried clear between two buildings: how high it starts, m (otherwise at the ground, and it stands on trestles). */
  from?: number;
  /** And where along it it's held up between them, on trestles, m. */
  legs?: number[];
  /** A stockpile's: what it's a heap of. */
  tone?: 'coal' | 'stone' | 'spoil' | 'ash' | 'ore';
  /** An engine shed's: how far either side of its middle its roads are, m. */
  roads?: number[];
}

/** A line of pylons carrying the grid out of the city from the power station. */
export interface PowerLine {
  pylons: Array<Vec2 & { angle: number }>;
  /** Height of the pylons, m. */
  height: number;
}

/** Steam from cooling towers, fume from furnaces: a plume without a chimney under it. */
export interface Vent {
  x: number;
  z: number;
  y: number;
  radius: number;
  /** A cooling tower's steam; a furnace's fume; a hut's stove; a ship's funnel; or a wisp of waste steam from a pipe. */
  plume: 'steam' | 'fume' | 'stove' | 'funnel' | 'wisp';
}

export interface Gasholder {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface District extends Vec2 {
  /** Its cell on the grid the district centres are jittered from: its name for its random streams. */
  id: string;
  kind: DistrictKind;
  angle: number;
  /** Stone for tenements and grand buildings in this district. */
  stone: Material;
  /** The town's own centre (of its one or two centre districts), before the main station: the town hall's. */
  main?: true;
}

export interface Block {
  corners: [Vec2, Vec2, Vec2, Vec2];
  district: number;
  /** A football ground's, say: no gardens on it, wherever it is. */
  bare?: boolean;
  /**
   * How far the road runs out from the block's kerb, m: half the street,
   * less where the railway or canal comes close, so the setts stop short of
   * the ballast and the water.
   */
  road: number;
}

/** Allotments: a block given over to plots, each with its shed. */
export interface Allotments {
  corners: [Vec2, Vec2, Vec2, Vec2];
  /** Sheds, at the end of each plot. */
  sheds: Array<Vec2 & { angle: number; length: number; depth: number }>;
  /** The plots' direction: rows of crops run along it. */
  angle: number;
}

/** A recreation ground: grass and paths, trees round the railings, a bandstand. */
export interface Park {
  corners: [Vec2, Vec2, Vec2, Vec2];
  angle: number;
  bandstand: Vec2;
  /** A paved square in the centre, not a recreation ground: a monument where the bandstand would be. */
  paved?: boolean;
  /** A cemetery: headstones in rows either side of the path, its chapel at the gate (drawn with the buildings). */
  cemetery?: boolean;
  /** A football ground: a big club's, a small one's, or a pitch with a rope round it. */
  pitch?: 'stadium' | 'ground' | 'field' | 'cricket';
  /** At a resort: an open-air pool, or a funfair. */
  resort?: 'pool' | 'fair';
  /** The greens and courts laid out in a park, from its middle, along it and across, m. */
  games?: Array<{ kind: 'bowls' | 'tennis'; x: number; z: number; length: number; depth: number }>;
  /** The ground's height, if it isn't a town's, m. */
  y?: number;
}

export interface Canal {
  path: Vec2[];
  /** Water width, m; a towpath runs along each side. */
  width: number;
  /** Where a branch railway crosses it, on a girder bridge with the towpaths under. */
  underRail: CanalRailBridge[];
  /** The narrow boats on it: tied up along the towpath, or under way down the middle. */
  boats: NarrowBoat[];
  /** Where an arm leaves it, on its right: between these points of its path, and where the arm's walls meet its own. */
  mouth?: { from: number; to: number; arm: CanalArm; west: Vec2; east: Vec2 };
}

/** A railway's bridge over the canal: at x, z, the rails running along `angle`, `length` along them and `width` across. */
export interface CanalRailBridge extends Vec2 {
  angle: number;
  length: number;
  width: number;
}

export interface NarrowBoat extends Vec2 {
  angle: number;
  length: number;
  /** Whose it is: by index into the boats' owners. */
  owner: number;
  /** Laden down to her gunwales, or riding high and empty. */
  loaded: boolean;
}

/**
 * The canal's cutting: the water let down below the streets, so the
 * railways and roads cross it on bridges with room for a boat beneath, and
 * a towpath along each side at the foot of the walls.
 */
export const CANAL = {
  /** The water, m below the streets. */
  level: -4.2,
  /** The towpaths: their width, and how far they stand above the water, m. */
  towpath: 3,
  towpathAbove: 0.6,
  /** A railway's bridge over it: from the rails down to the girders' bottom flanges, m. */
  railDeck: 1.0,
};

/** The canal's cutting, wall to wall: its outline, anticlockwise, for letting it into the ground. */
export function canalOutline(canal: Canal): Vec2[] {
  const { left, right } = canalWalls(canal.path, (canal as Partial<CanalArm>).half);
  const { mouth } = canal;
  if (!mouth) return [...right, ...left.reverse()];
  // The arm's walls let in to the right-hand one: out along its west side, round its end and back.
  const { arm, west, east } = mouth;
  const u = { x: arm.path[1]!.x - arm.path[0]!.x, z: arm.path[1]!.z - arm.path[0]!.z };
  const len = Math.hypot(u.x, u.z);
  const out = (p: Vec2) => ((p.x - arm.path[0]!.x) * u.x + (p.z - arm.path[0]!.z) * u.z) / len;
  const along = (p: Vec2) => ((p.x - arm.path[0]!.x) * u.z - (p.z - arm.path[0]!.z) * u.x) / len;
  const from = arm.path.findIndex((p) => out(p) > Math.max(out(west), out(east)) + 1);
  const sides = canalWalls(arm.path, arm.half);
  return [
    ...right.filter((p) => along(p) < along(west) - 0.01),
    west,
    ...sides.right.slice(from),
    ...sides.left.slice(from).reverse(),
    east,
    ...right.filter((p) => along(p) > along(east) + 0.01),
    ...left.reverse(),
  ];
}

/** The canals' cuttings to let into the ground: an arm's is part of the canal's it leaves. */
export function canalCuts(canals: readonly Canal[]): Vec2[][] {
  return canals.filter((c) => !('lock' in c)).map(canalOutline);
}

function canalWalls(path: Vec2[], halves?: number[]): { left: Vec2[]; right: Vec2[] } {
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let i = 0; i < path.length; i++) {
    const half = halves?.[i] ?? CANAL_WIDTH / 2 + CANAL.towpath;
    const a = path[Math.max(0, i - 1)]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // Right of the way along: (-dz, dx).
    const rx = -(b.z - a.z) / len;
    const rz = (b.x - a.x) / len;
    const p = path[i]!;
    right.push({ x: p.x + rx * half, z: p.z + rz * half });
    left.push({ x: p.x - rx * half, z: p.z - rz * half });
  }
  return { left, right };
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
  /** Each town's own bounds: the city is these, with open country between. */
  areas: Bounds[];
  districts: District[];
  blocks: Block[];
  buildings: Building[];
  chimneys: Chimney[];
  gasholders: Gasholder[];
  tanks: Tank[];
  allotments: Allotments[];
  parks: Park[];
  /** The canals: one to each town, if it has one. */
  canals: Canal[];
  /** Hump-backed bridges carrying streets over the canal. */
  bridges: Bridge[];
  structures: Structure[];
  powerLines: PowerLine[];
  vents: Vent[];
}

export interface CityOptions {
  seed: number;
  /** Points along the railway (every few metres): nothing is built near them. */
  rail: Vec2[];
  /** The main line's course, west to east: the canal and the districts beside it follow it. */
  line?: Vec2[];
  bounds?: Bounds;
  /** Ground too steep or high to build on: the hills. */
  open?: Vec2[];
  /**
   * The town's main station: the middle of its front, and the way it faces
   * out on to the street. The centre is laid out before it.
   */
  station?: Vec2 & { angle: number };
  /** The fronts of the smaller stations out in the suburbs, which villas are built round. */
  suburbs?: Vec2[];
  /** What the town is: it sets the mix of its districts and what its works are. Left out, a city. */
  kind?: TownKind;
  /** The docks, if they're by the town: the canal has an arm to them. */
  docks?: DockArmSite;
  /** Points out on the sea (every 12 m), where it comes into the town: the canal ends short of it. */
  sea?: Vec2[];
  /** Points along the running lines (every few metres) the canal may pass under, on a bridge: the branches. */
  through?: Vec2[];
  /** A town in country with no heavy industry: colour-washed, and with no canal, works or colliery. */
  rural?: boolean;
  /** The edge of the land, west to east, with the sea all south of it, if the town's by the sea. */
  brink?: Vec2[];
  /** The middle of its harbour's quay, if it has one. */
  harbour?: Vec2;
}

/** Nothing built closer than this to a track centre line, m. */
export const RAIL_CLEARANCE = 16;
const CANAL_WIDTH = 14;
/** The canal's cutting ends at least this far short of the sea, m. */
const SEA_CLEARANCE = 40;
/** Nothing built closer than this to the canal's centre line, m: water, towpaths, wharf edge. */
export const CANAL_CLEARANCE = CANAL_WIDTH / 2 + 6;

const DEFAULT_BOUNDS: Bounds = { minX: -1300, maxX: 1300, minZ: -1000, maxZ: 1000 };

interface Style {
  blockLength: number;
  blockDepth: number;
  street: number;
}

const STYLES: Record<DistrictKind, Style> = {
  terraces: { blockLength: 115, blockDepth: 38, street: 8 },
  tenements: { blockLength: 95, blockDepth: 82, street: 12 },
  industrial: { blockLength: 125, blockDepth: 78, street: 10 },
  centre: { blockLength: 80, blockDepth: 62, street: 11 },
  villas: { blockLength: 130, blockDepth: 64, street: 10 },
  cottages: { blockLength: 56, blockDepth: 25, street: 5 },
  boarding: { blockLength: 100, blockDepth: 46, street: 11 },
};

type Special = 'hotel' | 'church' | 'townHall' | 'square' | 'principal' | 'housing' | 'cemetery' | 'tip' | 'gasworks' | 'powerStation' | 'ironworks' | 'colliery' | 'pumpingStation' | 'allotments' | 'park' | 'baths' | 'cinema' | 'chapel' | 'club' | 'theatre' | 'football' | 'cricket' | 'pool' | 'fair';

/** How many names each kind of painted front has to choose from (the renderer's atlas holds this many). */
export const SIGN_VARIANTS: Record<SignKind, number> = { shop: 12, pub: 8, cinema: 4, club: 4, baths: 4, theatre: 4, hall: 4 };

/** A block's own frame: centre, angle, and half sizes. */
interface Frame {
  x: number;
  z: number;
  angle: number;
  length: number;
  depth: number;
  district: number;
  /** Which district's grid it came from and where on it, and how it was cut to fit: its random stream's name. */
  id: string;
}

/** The town is filled in square tiles this size, m: what's in one depends only on the plan and the blocks within it. */
export const CITY_TILE = 320;

/**
 * The town laid out, before anything is built: its canal and bridges, its
 * districts, every block's frame, and the blocks set aside for landmarks
 * and the works the whole town has one of. Quick to make; the filling of
 * the blocks, the slow part, is done a tile at a time from it.
 */
export interface TownPlan {
  seed: number;
  bounds: Bounds;
  districts: District[];
  canal: Canal;
  /** The canal's arm to the docks, if it has one. */
  arm: CanalArm | null;
  bridges: Bridge[];
  /** What a block is given over to, by its frame's id, where it isn't its district's usual. */
  special: Map<string, Special>;
  frames: Frame[];
  rail: PointField;
  canalField: PointField;
  centre: District;
  /** The power line from the power station, if the town has one. */
  powerLine: PowerLine | null;
  kind: TownKind;
  rural: boolean;
}

/** Every part of the town contents a tile holds. */
export type CityTile = Pick<City, 'blocks' | 'buildings' | 'chimneys' | 'gasholders' | 'tanks' | 'allotments' | 'parks' | 'structures' | 'vents'>;

/** A random stream of its own for anything named, from the town's seed: the same wherever and whenever it's asked for. */
function streamFor(seed: number, name: string): Rng {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return mulberry32(h >>> 0);
}

export const planTown = (options: CityOptions): TownPlan => atOnce(planInPieces(options));

function* planInPieces(options: CityOptions): Pieces<TownPlan> {
  const rng = mulberry32(options.seed);
  const bounds = options.bounds ?? DEFAULT_BOUNDS;

  const rail = new PointField(20);
  for (const p of options.rail) rail.add(p.x, p.z);

  const open = new PointField(20);
  for (const p of options.open ?? []) open.add(p.x, p.z);

  const line = options.line && options.line.length > 1 ? options.line : null;
  const rural = options.rural ?? false;
  const laid: Canal = rural ? { path: [], width: CANAL_WIDTH, underRail: [], boats: [] } : clearOfRail(layCanal(rng, bounds, line), options.rail, options.through ?? [], options.sea ?? []);
  const withArm = options.docks ? layDockArm(laid, options.docks, options.rail, laid.width / 2 + CANAL.towpath) : null;
  const { canal, arm } = withArm ?? { canal: laid, arm: null };
  const canalField = new PointField(20);
  for (const { path } of arm ? [laid, arm] : [laid]) for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4);
    for (let k = 0; k < n; k++) canalField.add(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n);
  }

  // Bridges over the canal every few hundred metres, where it's clear of the
  // railway; the streets are kept off their approaches.
  const bridges: Bridge[] = [];
  const bridgeField = new PointField(20);
  const crossings: Array<{ path: Vec2[]; i: number }> = [];
  for (let i = 8; i < laid.path.length - 8; i += 16) if (!arm || Math.hypot(laid.path[i]!.x - arm.path[0]!.x, laid.path[i]!.z - arm.path[0]!.z) > 45) crossings.push({ path: laid.path, i });
  // And one over the arm, between the canal and the line, if there's the room.
  if (arm) {
    const i = arm.path.findIndex((p, k) => k > 0 && Math.hypot(p.x - arm.path[0]!.x, p.z - arm.path[0]!.z) > 48);
    crossings.push({ path: arm.path, i });
  }
  for (const { path, i } of crossings) {
    const a = path[i - 1]!;
    const b = path[i + 1]!;
    const p = path[i]!;
    if (!inBounds(p, bounds) || rail.near(p.x, p.z, 45)) continue;
    const bridge: Bridge = { kind: 'humpback', x: p.x, z: p.z, angle: Math.atan2(b.z - a.z, b.x - a.x) + Math.PI / 2, length: CANAL_WIDTH + 26, width: 7, waterLevel: CANAL.level, span: CANAL_WIDTH + 2 * CANAL.towpath };
    bridges.push(bridge);
    for (const q of bridgeClearance(bridge, 6, 6)) bridgeField.add(q.x, q.z);
  }
  if (!rural) canal.boats = mooredBoats(mulberry32((options.seed ^ 0xb0a7) >>> 0), laid, [...bridges, ...canal.underRail, ...(arm ? [arm.path[0]!] : [])]);
  if (arm) {
    // The docks' traffic, waiting its turn below the lock.
    const wide = { ...arm, path: arm.path.slice(0, arm.wide.to + 1) };
    arm.boats = mooredBoats(mulberry32((options.seed ^ 0xa4b0) >>> 0), wide, [...bridges, ...arm.underRail, arm.path[0]!], { every: [30, 55], ends: 26, clear: 24 });
  }

  const town = options.kind ?? 'city';
  const seaside: Seaside | null = rural ? { out: (p) => (options.brink ? zAlong(options.brink, p.x) - p.z : Infinity), ...(options.harbour ? { harbour: options.harbour } : {}) } : null;
  const districts = placeDistricts(options.seed, rng, bounds, rail, canalField, line, canal, options.station, options.suburbs ?? [], town, seaside);

  // Each centre lies within its own cell, jittered by at most 0.3 of it, so
  // the nearest to any point in the town is in its cell or one within two
  // of it: look only there.
  const cellKey = (i: number, j: number) => (i + 1000) * 2000 + (j + 1000);
  const byCell = new Map<number, number>();
  districts.forEach((d, i) => byCell.set(cellKey(Math.floor(d.x / DISTRICT_CELL.x), Math.floor(d.z / DISTRICT_CELL.z)), i));
  const nearestDistrict = (x: number, z: number) => {
    const ci = Math.floor(x / DISTRICT_CELL.x);
    const cj = Math.floor(z / DISTRICT_CELL.z);
    let best = -1;
    let bestD = Infinity;
    for (let i = ci - 2; i <= ci + 2; i++) {
      for (let j = cj - 2; j <= cj + 2; j++) {
        const k = byCell.get(cellKey(i, j));
        if (k === undefined) continue;
        const d = districts[k]!;
        const dd = (d.x - x) ** 2 + (d.z - z) ** 2;
        if (dd < bestD || (dd === bestD && k < best)) {
          bestD = dd;
          best = k;
        }
      }
    }
    return best;
  };
  // Whether a block centred at c, reaching r from it, lies wholly nearer
  // another district than di: then no part of it can be di's. (For any
  // point p of it, |p - d| ≥ |c - d| - r and |p - e| ≤ |c - e| + r.)
  const whollyElsewhere = (c: Vec2, r: number, di: number) => {
    const d = districts[di]!;
    const k = nearestDistrict(c.x, c.z);
    if (k === di || k < 0) return false;
    const e = districts[k]!;
    return Math.hypot(c.x - d.x, c.z - d.z) - Math.hypot(c.x - e.x, c.z - e.z) > 2 * r;
  };

  // Lay out each district's blocks on its own grid, keeping those that lie
  // wholly within the district and clear of the railway and canal.
  const frames: Frame[] = [];
  for (const [di, d] of districts.entries()) {
    yield;
    const style = STYLES[d.kind];
    const pitchL = style.blockLength + style.street;
    const pitchD = style.blockDepth + style.street;
    const reach = 750;
    for (let i = -Math.ceil(reach / pitchL); i <= Math.ceil(reach / pitchL); i++) {
      for (let j = -Math.ceil(reach / pitchD); j <= Math.ceil(reach / pitchD); j++) {
        const c = toWorld(d, d.angle, i * pitchL, j * pitchD);
        if (whollyElsewhere(c, Math.hypot(style.blockLength, style.blockDepth) / 2, di)) continue;
        const frame: Frame = { x: c.x, z: c.z, angle: d.angle, length: style.blockLength, depth: style.blockDepth, district: di, id: `${d.id} ${i},${j}` };
        fitBlock(frame, 0, (f) => {
          const pts = samplePoints(f);
          if (!pts.every((p) => inBounds(p, bounds) && nearestDistrict(p.x, p.z) === di)) return 'outside';
          if (pts.some((p) => rail.near(p.x, p.z, RAIL_CLEARANCE) || canalField.near(p.x, p.z, CANAL_CLEARANCE) || bridgeField.near(p.x, p.z, 4) || open.near(p.x, p.z, 8))) return 'blocked';
          return 'ok';
        }).forEach((f) => frames.push(f));
      }
      yield;
    }
  }

  // Infill: where districts meet, their grids leave ragged gaps. Fill them
  // with blocks (halved and quartered to fit) from whichever district's grid
  // is nearest, a street's width from any block already there.
  const placed = new FrameIndex();
  for (const f of frames) placed.add(f);
  for (const [di, d] of districts.entries()) {
    const style = STYLES[d.kind];
    const pitchL = style.blockLength + style.street;
    const pitchD = style.blockDepth + style.street;
    const reach = 750;
    for (let i = -Math.ceil(reach / pitchL); i <= Math.ceil(reach / pitchL); i++) {
      for (let j = -Math.ceil(reach / pitchD); j <= Math.ceil(reach / pitchD); j++) {
        const c = toWorld(d, d.angle, i * pitchL, j * pitchD);
        if (!inBounds(c, bounds) || nearestDistrict(c.x, c.z) !== di) continue;
        const frame: Frame = { x: c.x, z: c.z, angle: d.angle, length: style.blockLength, depth: style.blockDepth, district: di, id: `${d.id} ${i},${j} infill` };
        if (placed.has(frame)) continue;
        fitBlock(frame, 0, (f) => {
          const pts = samplePoints(f);
          if (!pts.every((p) => inBounds(p, bounds))) return 'blocked';
          if (pts.some((p) => rail.near(p.x, p.z, RAIL_CLEARANCE) || canalField.near(p.x, p.z, CANAL_CLEARANCE) || bridgeField.near(p.x, p.z, 4) || open.near(p.x, p.z, 8))) return 'blocked';
          if (pts.some((p) => placed.covers(p, style.street)) || placed.intrudes(f, style.street)) return 'blocked';
          return 'ok';
        }).forEach((f) => {
          frames.push(f);
          placed.add(f);
        });
      }
      yield;
    }
  }

  // Landmarks: one church per residential district, a town hall in the
  // centre. Each district chooses from its own stream.
  const special = new Map<string, Special>();
  districts.forEach((d, di) => {
    const own = frames.filter((f) => f.district === di);
    if (own.length === 0) return;
    const drng = streamFor(options.seed, `district ${d.id}`);
    const nearest = own.reduce((a, b) => ((a.x - d.x) ** 2 + (a.z - d.z) ** 2 < (b.x - d.x) ** 2 + (b.z - d.z) ** 2 ? a : b));
    if (seaside) {
      ruralLandmarks(d, own, nearest, special, drng, seaside);
      if (d.kind !== 'centre') return;
    }
    if (d.kind === 'terraces' || d.kind === 'tenements' || d.kind === 'villas') special.set(nearest.id, 'church');
    if (d.kind === 'centre') {
      const station = options.station;
      if (!d.main) {
        // The rest of the centre: the parish church, the town's oldest.
        special.set(nearest.id, 'church');
      } else if (station) {
        // Before the station, a square, and the town hall on the far side of it, facing the station across it.
        const front = { x: station.x + Math.cos(station.angle) * 40, z: station.z + Math.sin(station.angle) * 40 };
        const by = (p: Vec2) => (a: Frame, b: Frame) => (a.x - p.x) ** 2 + (a.z - p.z) ** 2 - ((b.x - p.x) ** 2 + (b.z - p.z) ** 2);
        const square = [...own].sort(by(front))[0]!;
        special.set(square.id, 'square');
        const beyond = { x: square.x + Math.cos(station.angle) * 90, z: square.z + Math.sin(station.angle) * 90 };
        const hall = own.filter((f) => f !== square && f.length >= 60 && f.depth >= 44).sort(by(beyond))[0];
        if (hall) special.set(hall.id, seaside ? 'church' : 'townHall');
      } else special.set(nearest.id, 'townHall');
    }
    if (d.kind !== 'terraces' && d.kind !== 'tenements') return;
    // Where people lived: allotments (by the railway, on land nobody else
    // wanted), a recreation ground, and the baths, picture house, chapel and
    // club the neighbourhood spent its evenings in.
    const free = own.filter((f) => !special.has(f.id) && f.length >= 50 && f.depth >= 30);
    const take = (f: Frame | undefined, what: Special) => {
      if (!f) return;
      special.set(f.id, what);
      free.splice(free.indexOf(f), 1);
    };
    if (free.length > 0 && chance(drng, d.kind === 'terraces' ? 0.9 : 0.5)) {
      take(free.reduce((a, b) => (rail.distance(a.x, a.z, 400) < rail.distance(b.x, b.z, 400) ? a : b)), 'allotments');
    }
    if (free.length > 3 && chance(drng, 0.75)) take(free[Math.floor(drng() * free.length)], 'park');
    const leisure: Special[] = ['baths', 'cinema', 'chapel', 'club'];
    for (let n = Math.min(free.length - 2, intRange(drng, 2, 3)); n > 0; n--) {
      const what = leisure.splice(Math.floor(drng() * leisure.length), 1)[0];
      if (what) take(free[Math.floor(drng() * free.length)], what);
    }
  });
  // Gasworks downwind, in the eastern half: nobody wanted to live by one.
  // Each industrial district there may have one, on a big block of its own,
  // chosen from its own stream; if none does, the easternmost has one.
  const middle = (bounds.minX + bounds.maxX) / 2;
  const big = (f: Frame) => districts[f.district]!.kind === 'industrial' && f.length >= 100 && f.depth >= 70 && f.x > middle && !special.has(f.id);
  const gasDistricts = districts.map((d, di) => ({ d, own: frames.filter((f) => f.district === di && big(f)) })).filter((g) => g.own.length > 0);
  let gas = 0;
  for (const { d, own } of gasDistricts) {
    const drng = streamFor(options.seed, `gasworks ${d.id}`);
    if (!chance(drng, 0.1 + 0.25 * ((d.x - middle) / (bounds.maxX - middle)))) continue;
    special.set(own[Math.floor(drng() * own.length)]!.id, 'gasworks');
    gas++;
  }
  if (gas === 0 && gasDistricts.length > 0) {
    const { d, own } = gasDistricts.reduce((a, g) => (g.d.x > a.d.x ? g : a));
    special.set(own[Math.floor(streamFor(options.seed, `gasworks ${d.id}`)() * own.length)]!.id, 'gasworks');
  }
  // Heavy industry, one of each: a power station on the canal for its
  // cooling water, an ironworks on the railway, a colliery out at the edge
  // of the town, and a waterworks pumping station by the canal.
  const centreDistrict = districts.find((d) => d.main) ?? districts[0]!;
  const heavy = frames.filter((f) => districts[f.district]!.kind === 'industrial' && !special.has(f.id) && f.length >= 100 && f.depth >= 66);
  const takeBest = (list: Frame[], score: (f: Frame) => number, what: Special) => {
    if (list.length === 0) return;
    const scores = list.map(score);
    const best = list[scores.reduce((a, v, i) => (v < scores[a]! ? i : a), 0)]!;
    list.splice(list.indexOf(best), 1);
    special.set(best.id, what);
  };
  takeBest(heavy, (f) => canalField.distance(f.x, f.z, 600), 'powerStation');
  takeBest(heavy, (f) => rail.distance(f.x, f.z, 600), 'ironworks');
  // The colliery as far out as can be, but not under the power line, which
  // runs from the power station out the way it faces from the centre.
  const powerId = [...special].find(([, w]) => w === 'powerStation')?.[0];
  const power = frames.find((f) => f.id === powerId);
  const underLine = (f: Frame) =>
    power !== undefined && Math.sign(f.z - centreDistrict.z) === Math.sign(power.z - centreDistrict.z) && Math.abs(f.x - power.x) < 160 + Math.abs(f.z - power.z) * 0.4;
  // Collieries sank their shafts where the coal measures came up under the hills: at the foot of one, if there are any.
  // Searched in a coarse field of its own: the hills may be kilometres off.
  const hills = new PointField(200);
  for (const p of options.open ?? []) hills.add(p.x, p.z);
  const hillFoot = (f: Frame) => (options.open?.length ? hills.distance(f.x, f.z, 3000) : -Math.hypot(f.x - centreDistrict.x, f.z - centreDistrict.z));
  takeBest(heavy, (f) => hillFoot(f) + (underLine(f) ? 1e5 : 0), 'colliery');
  if (!rural) takeBest(
    frames.filter((f) => !special.has(f.id) && districts[f.district]!.kind !== 'centre' && f.length >= 50 && f.depth >= 34),
    (f) => canalField.distance(f.x, f.z, 600) + (f.x < 0 ? 0 : 200),
    'pumpingStation',
  );

  // Each district's works first; then the cemetery and tips out at the edge; then the works's streets round what's left.
  worksAndStreets(options.seed, districts, frames, special, rail, canalField, 'works', town);
  graveyardAndTips(districts, frames, special, centreDistrict, town === 'steel' ? 2 : 1);
  worksAndStreets(options.seed, districts, frames, special, rail, canalField, 'streets', town);

  // The grid carried out from the power station, the way it faces from the
  // centre: planned now, so each tile can keep its own stretch clear.
  const powerLine = power
    ? planPowerLine({ x: power.x, z: power.z, radius: Math.hypot(power.length, power.depth) / 2 - 10 }, centreDistrict, bounds, rail, canalField)
    : null;

  // The theatres, in the middle of the town, near its hall.
  const roomy = frames.filter((f) => !special.has(f.id) && f.length >= 40 && f.depth >= 28);
  const central = roomy.filter((f) => districts[f.district]!.kind === 'centre');
  // (A small town's centre can be all taken up: then in the streets next to it.)
  const middling = central.length ? central : roomy;
  middling.sort((a, b) => Math.hypot(a.x - centreDistrict.x, a.z - centreDistrict.z) - Math.hypot(b.x - centreDistrict.x, b.z - centreDistrict.z));
  // (Not the very next block to it, nor side by side.)
  for (let k = 0; k < theatresOf(town); k++) {
    const f = middling[1 + 3 * k] ?? (k === 0 ? middling[0] : undefined);
    if (f) special.set(f.id, 'theatre');
  }
  const clearGround = (f: Frame): boolean =>
    samplePoints(f).every((p) => inBounds(p, bounds) && !rail.near(p.x, p.z, RAIL_CLEARANCE) && !canalField.near(p.x, p.z, CANAL_CLEARANCE) && !bridgeField.near(p.x, p.z, 4) && !open.near(p.x, p.z, 8)) &&
    !(powerLine && underWires(f, powerLine));
  layGround(frames, special, districts, centreDistrict, 'football', FOOTBALL[footballOf(town)], 110, clearGround, rail);
  moreLeisure(options.seed, frames, special, districts, centreDistrict, town, bounds, rail, seaside, clearGround);

  return { seed: options.seed, bounds, districts, canal, arm, bridges, special, frames, rail, canalField, centre: centreDistrict, powerLine, kind: town, rural };
}

/**
 * Build one tile of the town: the blocks whose centres fall in it, and
 * everything on them. Each block is filled from its own random stream, so
 * a tile comes out the same whatever else has been built.
 */
export function generateCityTile(plan: TownPlan, tx: number, tz: number): CityTile {
  character = characterField(plan.seed);
  const x0 = tx * CITY_TILE;
  const z0 = tz * CITY_TILE;
  const tile: CityTile = { blocks: [], buildings: [], chimneys: [], gasholders: [], tanks: [], allotments: [], parks: [], structures: [], vents: [] };
  // The fill functions add to a city; this one holds just the tile.
  const city = { ...tile, seed: plan.seed, bounds: plan.bounds, areas: [plan.bounds], districts: plan.districts, canals: townCanals(plan), bridges: plan.bridges, powerLines: [] } as City;
  const { districts, rail, canalField } = plan;
  for (const f of plan.frames) {
    if (f.x < x0 || f.x >= x0 + CITY_TILE || f.z < z0 || f.z >= z0 + CITY_TILE) continue;
    const rng = streamFor(plan.seed, f.id);
    const pts = samplePoints(f);
    const clear = Math.min(...pts.map((p) => Math.min(rail.distance(p.x, p.z, 60) - 4.5, canalField.distance(p.x, p.z, 60) - CANAL_WIDTH / 2 - CANAL.towpath - 0.5)));
    const street = STYLES[districts[f.district]!.kind].street;
    city.blocks.push({ corners: blockCorners(f), district: f.district, road: Math.max(0, Math.min(street / 2 + 0.5, clear)), ...(['football', 'cricket', 'pool', 'fair'].includes(plan.special.get(f.id) ?? '') ? { bare: true } : {}) });
    const d = districts[f.district]!;
    const near = canalField.distance(f.x, f.z, 200) < 160;
  switch (plan.special.get(f.id) ?? d.kind) {
    case 'hotel':
      hotel(rng, f, city);
      break;
    case 'cottages':
      cottages(rng, f, city);
      break;
    case 'boarding':
      boardingHouses(rng, f, city);
      break;
    case 'church':
      church(rng, f, d, city, plan.rural);
      break;
    case 'townHall':
      townHall(rng, f, d, city);
      break;
    case 'allotments':
      allotments(rng, f, city);
      break;
    case 'park':
      park(f, city, parkGames(f, plan.seed));
      break;
    case 'cricket':
      city.parks.push({ corners: blockCorners(f), angle: f.angle, bandstand: { x: f.x, z: f.z }, pitch: 'cricket' });
      break;
    case 'pool':
    case 'fair':
      city.parks.push({ corners: blockCorners(f), angle: f.angle, bandstand: { x: f.x, z: f.z }, resort: plan.special.get(f.id) as 'pool' | 'fair' });
      break;
    case 'football':
      city.parks.push({ corners: blockCorners(f), angle: f.angle, bandstand: { x: f.x, z: f.z }, pitch: footballOf(plan.kind) });
      break;
    case 'theatre': {
      const from = counts(city);
      theatre(rng, f, d, city, plan.rural);
      if (!plan.rural) fillYards(rng, f, city, from, 'centre');
      break;
    }
    case 'square':
      city.parks.push({ corners: blockCorners(f), angle: f.angle, bandstand: { x: f.x, z: f.z }, paved: true });
      break;
    case 'baths':
    case 'cinema':
    case 'chapel':
    case 'club': {
      const from = counts(city);
      leisure(rng, f, plan.special.get(f.id) as 'baths' | 'cinema' | 'chapel' | 'club', d, city, plan.rural);
      // Beside it, shops' back premises and stores, as anywhere in town.
      if (!plan.rural) fillYards(rng, f, city, from, 'centre');
      break;
    }
    case 'gasworks':
      gasworks(rng, f, city);
      break;
    case 'powerStation':
      powerStation(rng, f, city);
      break;
    case 'ironworks':
      ironworks(rng, f, city);
      break;
    case 'colliery':
      colliery(rng, f, city);
      break;
    case 'pumpingStation':
      pumpingStation(rng, f, d, city);
      break;
    case 'principal':
      principalWorks(rng, f, near, city, plan.kind);
      break;
    case 'cemetery':
      cemetery(rng, f, city);
      break;
    case 'tip': {
      // Two or three heaps of ash and cinders, grassing over at the edges.
      const n = f.length > 110 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const r = Math.min(f.depth / 2 - 6, (f.length / n) / 2 - 4) * range(rng, 0.7, 1);
        structure(city, f, -f.length / 2 + (k + 0.5) * (f.length / n), range(rng, -4, 4), 'spoilHeap', r * range(rng, 0.25, 0.4), r);
      }
      break;
    }
    case 'housing':
      terraces(rng, f, city);
      break;
    case 'terraces':
    case 'tenements':
      if (!mixedIn(rng, f, d, city)) {
        if (d.kind === 'terraces') terraces(rng, f, city);
        else tenements(rng, f, d, city);
      }
      break;
    case 'industrial': {
      const from = counts(city);
      industrial(rng, f, near, city);
      fillYards(rng, f, city, from, 'works');
      break;
    }
    case 'centre': {
      if (plan.rural) {
        highStreet(rng, f, city);
        break;
      }
      const from = counts(city);
      centre(rng, f, d, city);
      fillYards(rng, f, city, from, 'centre');
      break;
    }
    case 'villas':
      villas(rng, f, d, city, plan.rural);
      break;
  }
  }
  if (plan.powerLine) clearWayleave(city, plan.powerLine);
  return { blocks: city.blocks, buildings: city.buildings, chimneys: city.chimneys, gasholders: city.gasholders, tanks: city.tanks, allotments: city.allotments, parks: city.parks, structures: city.structures, vents: city.vents };
}

/** The tiles a town covers, west to east within each row, north row first. */
export function cityTiles(b: Bounds): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let tz = Math.floor(b.minZ / CITY_TILE); tz <= Math.floor(b.maxZ / CITY_TILE); tz++) {
    for (let tx = Math.floor(b.minX / CITY_TILE); tx <= Math.floor(b.maxX / CITY_TILE); tx++) out.push([tx, tz]);
  }
  return out;
}

/** A town's canal, and its arm to the docks. */
const townCanals = (plan: TownPlan): Canal[] => (plan.canal.path.length > 1 ? [plan.canal, ...(plan.arm ? [plan.arm] : [])] : []);

/** The whole town: its plan, and every tile of it. */
export function generateCity(options: CityOptions): City {
  return atOnce(cityInPieces(options));
}

/** The same, a piece at a time: whoever's making it can do something else between them. */
export function* cityInPieces(options: CityOptions): Pieces<City> {
  const plan = yield* planInPieces(options);
  const city: City = {
    seed: plan.seed,
    bounds: plan.bounds,
    areas: [plan.bounds],
    districts: plan.districts,
    blocks: [],
    buildings: [],
    chimneys: [],
    gasholders: [],
    tanks: [],
    allotments: [],
    parks: [],
    canals: townCanals(plan),
    bridges: plan.bridges,
    structures: [],
    powerLines: [],
    vents: [],
  };
  for (const [tx, tz] of cityTiles(plan.bounds)) {
    const t = generateCityTile(plan, tx, tz);
    for (const k of Object.keys(t) as Array<keyof CityTile>) (city[k] as unknown[]).push(...(t[k] as unknown[]));
    yield;
  }
  if (plan.powerLine) city.powerLines.push(plan.powerLine);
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
  return { path, width: CANAL_WIDTH, underRail: [], boats: [] };
}

/**
 * The canal keeps beside the main line. A branch going off across its
 * course crosses it on a bridge, the canal down in its cutting beneath; but
 * where it would run into a yard or a station, or out into the sea, it ends
 * short, as at a wharf. The longest stretch clear of those is kept.
 */
function clearOfRail(canal: Canal, rail: Vec2[], through: Vec2[], sea: Vec2[]): Canal {
  const lines = new PointField(20);
  for (const p of through) lines.add(p.x, p.z);
  const others = new PointField(20);
  for (const p of rail) if (lines.distance(p.x, p.z, 4) > 3) others.add(p.x, p.z);
  const water = new PointField(20);
  for (const p of sea) water.add(p.x, p.z);
  const blocked = (p: Vec2) => others.near(p.x, p.z, RAIL_CLEARANCE + canal.width) || water.near(p.x, p.z, SEA_CLEARANCE);
  const runs: Vec2[][] = [[]];
  for (const p of canal.path) {
    if (blocked(p)) {
      if (runs.at(-1)!.length > 0) runs.push([]);
    } else {
      runs.at(-1)!.push(p);
    }
  }
  const longest = runs.reduce((a, b) => (b.length > a.length ? b : a));
  let path = longest.length === canal.path.length ? canal.path : longest;
  // Square across each line, as the engineers bent it: a long skew bridge was dear. (Unless that brings it up against
  // a yard.)
  for (const i of crossings(path, lines).reverse()) {
    const axis = railAxis(path[i]!, through);
    if (!axis) continue;
    const bent = squareAcross(path, i, axis);
    if (!bent.some(blocked)) path = bent;
  }
  return { ...canal, path, underRail: crossings(path, lines).flatMap((i) => railBridge(path, i, canal.width, through)) };
}

/** Where the canal crosses the running lines: the nearest point of its course to them at each. */
function crossings(path: Vec2[], lines: PointField): number[] {
  const out: number[] = [];
  let best: { i: number; d: number } | null = null;
  path.forEach((p, i) => {
    const d = lines.distance(p.x, p.z, 40);
    if (d < 12) {
      if (!best || d < best.d) best = { i, d };
    } else if (best) {
      out.push(best.i);
      best = null;
    }
  });
  if (best) out.push((best as { i: number }).i);
  return out;
}

/** The rails' way about a point: the long axis of the running lines' points near it, and where it passes the point. */
function railAxis(p: Vec2, through: Vec2[]): { angle: number; u: Vec2; c: Vec2; near: Vec2[] } | null {
  const near = through.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 30);
  if (near.length < 4) return null;
  const mx = near.reduce((a, q) => a + q.x, 0) / near.length;
  const mz = near.reduce((a, q) => a + q.z, 0) / near.length;
  let sxx = 0;
  let sxz = 0;
  let szz = 0;
  for (const q of near) {
    sxx += (q.x - mx) ** 2;
    sxz += (q.x - mx) * (q.z - mz);
    szz += (q.z - mz) ** 2;
  }
  const angle = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const u = { x: Math.cos(angle), z: Math.sin(angle) };
  const t = (p.x - mx) * u.x + (p.z - mz) * u.z;
  return { angle, u, c: { x: mx + u.x * t, z: mz + u.z * t }, near };
}

/** The canal's course bent to cross the rails square at their axis: easing off its way and back on again either side. */
function squareAcross(path: Vec2[], i: number, axis: { u: Vec2; c: Vec2 }): Vec2[] {
  const W = 6;
  const a = Math.max(0, i - W);
  const b = Math.min(path.length - 1, i + W);
  if (b - a < 4) return path;
  const pa = path[a]!;
  const pb = path[b]!;
  // Across the rails, the way the canal goes.
  let n = { x: -axis.u.z, z: axis.u.x };
  if (n.x * (pb.x - pa.x) + n.z * (pb.z - pa.z) < 0) n = { x: -n.x, z: -n.z };
  const dir = (k: number) => {
    const p = path[Math.max(0, k - 1)]!;
    const q = path[Math.min(path.length - 1, k + 1)]!;
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    return { x: (q.x - p.x) / len, z: (q.z - p.z) / len };
  };
  const hermite = (p0: Vec2, t0: Vec2, p1: Vec2, t1: Vec2, steps: number): Vec2[] => {
    const k = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    return Array.from({ length: steps }, (_, j) => {
      const t = j / steps;
      const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
      const h10 = t ** 3 - 2 * t ** 2 + t;
      const h01 = -2 * t ** 3 + 3 * t ** 2;
      const h11 = t ** 3 - t ** 2;
      return { x: h00 * p0.x + h10 * k * t0.x + h01 * p1.x + h11 * k * t1.x, z: h00 * p0.z + h10 * k * t0.z + h01 * p1.z + h11 * k * t1.z };
    });
  };
  const first = hermite(pa, dir(a), axis.c, n, 2 * (i - a));
  const second = hermite(axis.c, n, pb, dir(b), 2 * (b - i));
  return [...path.slice(0, a), ...first, ...second, ...path.slice(b)];
}

/** The bridge where the running lines cross the canal at a point of its course: square to the rails, over the water and both towpaths. */
function railBridge(path: Vec2[], i: number, width: number, through: Vec2[]): CanalRailBridge[] {
  const p = path[i]!;
  const axis = railAxis(p, through);
  if (!axis) return [];
  const { u, near, angle } = axis;
  // Across: out over every track there, and a little more.
  const across = near.map((q) => -(q.x - p.x) * u.z + (q.z - p.z) * u.x);
  const lo = Math.min(...across);
  const hi = Math.max(...across);
  const mid = (lo + hi) / 2;
  const c = { x: p.x - u.z * mid, z: p.z + u.x * mid };
  const span = hi - lo + 4;
  // Along: from wall to wall of the cutting under the tracks, wherever they meet it, and the abutments behind.
  let reach = 0;
  const walls = canalOutline({ path: path.slice(Math.max(0, i - 12), i + 13), width, underRail: [], boats: [] });
  for (let k = 0; k < walls.length; k++) {
    const w0 = walls[k]!;
    const w1 = walls[(k + 1) % walls.length]!;
    const n = Math.max(1, Math.ceil(Math.hypot(w1.x - w0.x, w1.z - w0.z)));
    for (let m = 0; m <= n; m++) {
      const dx = w0.x + ((w1.x - w0.x) * m) / n - c.x;
      const dz = w0.z + ((w1.z - w0.z) * m) / n - c.z;
      if (Math.abs(-dx * u.z + dz * u.x) <= span / 2 + 0.5 && Math.abs(dx * u.x + dz * u.z) < 50) reach = Math.max(reach, Math.abs(dx * u.x + dz * u.z));
    }
  }
  return [{ ...c, angle, length: 2 * reach + 3, width: span }];
}

/** The boats: a pair or a few tied up along the towpath here and there, now and then one under way, clear of the bridges. */
function mooredBoats(rng: Rng, canal: Canal, bridges: Vec2[], { every, ends, clear }: { every: readonly [number, number]; ends: number; clear: number } = { every: [150, 420], ends: 60, clear: 50 }): NarrowBoat[] {
  const out: NarrowBoat[] = [];
  const path = canal.path;
  const LENGTH = 21;
  const BEAM = 2.1;
  // Along the canal by distance: each length's start.
  const starts = [0];
  for (let i = 1; i < path.length; i++) starts.push(starts[i - 1]! + Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z));
  const total = starts.at(-1)!;
  const at = (d: number) => {
    let i = 1;
    while (i < path.length - 1 && starts[i]! < d) i++;
    const a = path[i - 1]!;
    const b = path[i]!;
    const t = Math.max(0, Math.min(1, (d - starts[i - 1]!) / (starts[i]! - starts[i - 1]! || 1)));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, angle: Math.atan2(b.z - a.z, b.x - a.x) };
  };
  // A boat lies straight: on a bend, its ends would ride up on the towpath. Only where it keeps to the water.
  const fits = (x: number, z: number, angle: number) => {
    const f = { x: Math.cos(angle), z: Math.sin(angle) };
    return [-1, 1].every((u) =>
      [-1, 1].every((v) => {
        const p = { x: x + f.x * u * (LENGTH / 2) - f.z * v * (BEAM / 2), z: z + f.z * u * (LENGTH / 2) + f.x * v * (BEAM / 2) };
        return Math.min(...path.map((q) => Math.hypot(q.x - p.x, q.z - p.z))) < canal.width / 2 - 0.3;
      }),
    );
  };
  for (let d = range(rng, ends, ends + every[0] - 10); d < total - ends; d += range(rng, ...every)) {
    const underWay = rng() < 0.2;
    const side = rng() < 0.5 ? -1 : 1;
    const count = underWay ? 1 : 1 + Math.floor(rng() * 3);
    // Tied up nose to tail, the third abreast of the first; under way, in the middle, either way.
    for (let k = 0; k < count; k++) {
      const c = at(d + (underWay || k === 2 ? 0 : k * (LENGTH + 1.5)));
      if (bridges.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < clear)) continue;
      const off = underWay ? side * 1.6 : side * (canal.width / 2 - 1.3 - (k === 2 ? BEAM + 0.15 : 0));
      const x = c.x - Math.sin(c.angle) * off;
      const z = c.z + Math.cos(c.angle) * off;
      if (!fits(x, z, c.angle)) continue;
      out.push({ x, z, angle: c.angle + (rng() < 0.5 ? 0 : Math.PI), length: LENGTH, owner: Math.floor(rng() * OWNERS), loaded: rng() < 0.55 });
    }
  }
  return out;
}

/** The size of a cell of the grid the district centres are jittered from, m: fixed in the world, not fitted to the town. */
/**
 * Each industrial district built round its principal works: a big mill or
 * an engineering works, on a large block by the line or the canal; and,
 * furthest from them, the streets its hands lived in, close terraces back
 * to back, two to a block, with a pub or a shop on the corners and a chapel
 * among them. The works by the line are left as they were: firms of all
 * kinds.
 */
function worksAndStreets(seed: number, districts: District[], frames: Frame[], special: Map<string, Special>, rail: PointField, canal: PointField, part: 'works' | 'streets', town: TownKind): void {
  const fromLine = (f: Frame) => Math.min(rail.distance(f.x, f.z, 600), canal.distance(f.x, f.z, 600));
  if (part === 'works' && town === 'steel') {
    // (After the districts' works are chosen, below.) In a steel town, a few of them by the line are blast
    // furnaces, where the ore and coke come in; the rest are its rolling mills and engineering works.
    worksAndStreets(seed, districts, frames, special, rail, canal, 'works', 'city');
    const furnaces = frames
      .filter((f) => special.get(f.id) === 'principal' && fromLine(f) < FURNACES_WITHIN && f.length >= 100 && f.depth >= 66)
      .sort((a, b) => fromLine(a) - fromLine(b));
    const xs = frames.map((f) => f.x);
    for (const f of furnaces.slice(0, Math.max(2, Math.round((Math.max(...xs) - Math.min(...xs)) / 1500)))) special.set(f.id, 'ironworks');
    return;
  }
  districts.forEach((d, di) => {
    if (d.kind !== 'industrial') return;
    const own = frames.filter((f) => f.district === di && !special.has(f.id));
    if (own.length < 3) return;
    const drng = streamFor(seed, `works ${d.id}`);
    // The nearest the line of the big blocks; failing one, the biggest there is, if it's big enough.
    const big = own.filter((f) => f.length >= 100 && f.depth >= 60);
    const fit = own.filter((f) => f.length >= 70 && f.depth >= 50);
    const works = big.length > 0 ? big.reduce((a, f) => (fromLine(f) < fromLine(a) ? f : a)) : fit.reduce<Frame | undefined>((a, f) => (!a || f.length * f.depth > a.length * a.depth ? f : a), undefined);
    if (part === 'works') {
      if (works) special.set(works.id, 'principal');
      return;
    }
    // The streets: the blocks furthest out, near half of them, each cut in two along a back street if it's deep enough.
    const out = own.filter((f) => f.length >= 50 && f.depth >= 2 * HOUSE_ROWS && fromLine(f) > HOUSING_FROM).sort((a, b) => fromLine(b) - fromLine(a));
    const streets = out.slice(0, Math.ceil(own.length * HOUSING_SHARE));
    const chapel = streets.length > 1 ? Math.floor(drng() * streets.length) : -1;
    streets.forEach((f, k) => {
      if (f.depth < 2 * HOUSE_ROWS + STYLES.terraces.street) {
        special.set(f.id, k === chapel ? 'chapel' : 'housing');
        return;
      }
      frames.splice(frames.indexOf(f), 1);
      const half = (f.depth - STYLES.terraces.street) / 2;
      for (const side of [-1, 1]) {
        const c = toWorld(f, f.angle, 0, side * (STYLES.terraces.street + half) / 2);
        const child: Frame = { ...f, ...c, depth: half, id: `${f.id}/${side < 0 ? 'n' : 's'}` };
        frames.push(child);
        special.set(child.id, k === chapel && side < 0 ? 'chapel' : 'housing');
      }
    });
  });
}

/**
 * The town's cemetery, on a big block out towards its edge among the houses,
 * as far from the centre as can be; and a tip or two, on works blocks out
 * at the edge: ash, cinders and rubbish, tipped where nobody would build.
 */
function graveyardAndTips(districts: District[], frames: Frame[], special: Map<string, Special>, centre: District, tipping: number): void {
  const away = (f: Frame) => Math.hypot(f.x - centre.x, f.z - centre.z);
  const free = (f: Frame) => !special.has(f.id) && f.length >= 90 && f.depth >= 55;
  // Furthest first, each well apart from the last, none near the centre.
  const spread = (list: Frame[], wanted: number, apart: number, what: Special) => {
    const taken: Frame[] = [];
    for (const f of list.filter((f) => away(f) > 800).sort((a, b) => away(b) - away(a))) {
      if (taken.length >= wanted) break;
      if (taken.some((t) => Math.hypot(t.x - f.x, t.z - f.z) < apart)) continue;
      taken.push(f);
      special.set(f.id, what);
    }
  };
  const xs = frames.map((f) => f.x);
  const across = Math.max(...xs) - Math.min(...xs);
  // A cemetery to every few kilometres of town: a city had several. (A terrace block's shallow, but long enough.)
  spread(frames.filter((f) => !special.has(f.id) && f.length >= 90 && f.depth >= 36 && ['terraces', 'tenements', 'villas', 'boarding'].includes(districts[f.district]!.kind)), Math.max(1, Math.round(across / 4000)), 2500, 'cemetery');
  spread(frames.filter((f) => free(f) && districts[f.district]!.kind === 'industrial'), Math.max(tipping, Math.round((tipping * districts.filter((d) => d.kind === 'industrial').length) / 12)), 1500 / tipping, 'tip');
}

/** What a football ground takes up, with its stands, m; the next size down if there isn't the room. */
const FOOTBALL: Record<'stadium' | 'ground' | 'field', ReadonlyArray<readonly [number, number]>> = { stadium: [[158, 114], [132, 92]], ground: [[132, 92], [118, 78]], field: [[118, 78], [104, 66]] };

/**
 * The town's football ground, or its cricket ground, in among the houses where they'd make way for
 * it, and where it can be seen from the railway if possible: it takes the
 * place of whatever ordinary blocks it lies across.
 */
function layGround(frames: Frame[], special: Map<string, Special>, districts: District[], centre: District, what: 'football' | 'cricket', sizes: ReadonlyArray<readonly [number, number]>, offRail: number, clear: (f: Frame) => boolean, rail: PointField): void {
  const ordinary = (f: Frame) => !special.has(f.id) || special.get(f.id) === 'housing';
  const places = frames
    .filter((f) => districts[f.district]!.kind !== 'centre' && ordinary(f))
    .map((f) => ({ f, cost: Math.abs(rail.distance(f.x, f.z, 500) - offRail) + 0.25 * Math.max(0, Math.abs(Math.hypot(f.x - centre.x, f.z - centre.z) - 700)) }))
    .sort((a, b) => a.cost - b.cost);
  for (const [length, depth] of sizes) {
    for (const { f } of places) {
      const ground: Frame = { ...f, length, depth, id: `${f.id} ${what}` };
      const across = frames.filter((g) => Math.hypot(g.x - f.x, g.z - f.z) < 190 && overlap(ground, g, 5));
      if (!across.every(ordinary) || !clear(ground)) continue;
      for (const g of across) frames.splice(frames.indexOf(g), 1);
      frames.push(ground);
      special.set(ground.id, what);
      return;
    }
  }
}

/** Half the towns have a cricket ground, further out than the football; the great resort an open-air pool and a funfair near the front, and a lesser one a pool perhaps. */
function moreLeisure(seed: number, frames: Frame[], special: Map<string, Special>, districts: District[], centre: District, town: TownKind, bounds: { minX: number; maxX: number }, rail: PointField, sea: Seaside | null, clear: (f: Frame) => boolean): void {
  const rng = streamFor(seed, 'leisure');
  const [cricket, pool] = [rng(), rng()];
  if (town === 'resort' && sea) {
    const great = bounds.maxX - bounds.minX > 6000;
    const near = frames
      .filter((f) => !special.has(f.id) && districts[f.district]!.kind !== 'centre' && f.length >= 84 && f.depth >= 40 && sea.out(f) > 0 && sea.out(f) < 700)
      .sort((a, b) => sea.out(a) + 0.15 * Math.abs(a.x - centre.x) - sea.out(b) - 0.15 * Math.abs(b.x - centre.x));
    if (near[0] && (great || pool < 0.5)) special.set(near[0].id, 'pool');
    // (Not next door: there's enough noise.)
    const away = near.find((f) => f !== near[0] && Math.hypot(f.x - near[0]!.x, f.z - near[0]!.z) > 220);
    if (great && away) special.set(away.id, 'fair');
  }
  if (town !== 'port' && cricket < 0.5) layGround(frames, special, districts, centre, 'cricket', [[124, 104], [112, 92]], 160, clear, rail);
}

/** A few parks have a bowling green, or a tennis court or two: at the ends, clear of the bandstand. */
function parkGames(f: Frame, seed: number): NonNullable<Park['games']> {
  const rng = streamFor(seed, `${f.id} games`);
  const [bowls, tennis] = [rng() < 0.2, rng() < 0.2];
  const games: NonNullable<Park['games']> = [];
  if (f.length < 90) return games;
  const deep = f.depth > 70;
  if (bowls) {
    const size = Math.min(34, (deep ? f.depth / 2 : f.depth) - 13);
    games.push({ kind: 'bowls', x: f.length / 4 + 2, z: deep ? -f.depth / 4 : -1.5, length: size, depth: size });
  }
  if (tennis) for (const z of deep ? [f.depth / 4 - 8, f.depth / 4 + 9] : [0]) games.push({ kind: 'tennis', x: -f.length / 4 - 2, z, length: 34, depth: 15.5 });
  return games;
}

/** Whether two blocks come within `margin` of each other: parted along none of their own four ways. */
function overlap(a: Frame, b: Frame, margin: number): boolean {
  const [p, q] = [blockCorners(a), blockCorners(b)];
  return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].every((way) => {
    const reach = (c: Vec2[]) => c.map((k) => k.x * Math.cos(way) + k.z * Math.sin(way));
    const [u, v] = [reach(p), reach(q)];
    return Math.min(...u) < Math.max(...v) + margin && Math.min(...v) < Math.max(...u) + margin;
  });
}

/** Whether the grid's wires go over a block. */
function underWires(f: Frame, { pylons }: PowerLine): boolean {
  const reach = Math.hypot(f.length, f.depth) / 2 + 8;
  return pylons.slice(1).some((c, i) => {
    const a = pylons[i]!;
    const [ux, uz] = [c.x - a.x, c.z - a.z];
    const t = Math.max(0, Math.min(1, ((f.x - a.x) * ux + (f.z - a.z) * uz) / (ux * ux + uz * uz)));
    return Math.hypot(f.x - a.x - ux * t, f.z - a.z - uz * t) < reach;
  });
}

/** A steel town's blast furnaces are on blocks within this of the line, m. */
const FURNACES_WITHIN = 120;
/** A terrace block's rows want this depth each, house and yard, m. */
const HOUSE_ROWS = 15;
/** The works's streets begin this far from the line and the canal, m. */
const HOUSING_FROM = 40;
/** And take up to this share of an industrial district's blocks. */
const HOUSING_SHARE = 0.45;

const DISTRICT_CELL = { x: 370, z: 400 };
/** Districts centred within this of a suburban station are its villas, m. */
const SUBURB_REACH = 420;
/** How far out from the main station's front the centre district is centred, m. */
const CENTRE_OUT = 200;

function placeDistricts(
  seed: number,
  rng: Rng,
  b: Bounds,
  rail: PointField,
  canal: PointField,
  line: Vec2[] | null,
  canalLine: Canal,
  station: (Vec2 & { angle: number }) | undefined,
  suburbs: Vec2[],
  town: TownKind,
  seaside: Seaside | null,
): District[] {
  // One centre in each cell the town touches, jittered from its own stream,
  // so a district's place doesn't hang on how big the town is.
  const seeds: Array<Vec2 & { id: string; rng: Rng }> = [];
  for (let i = Math.floor(b.minX / DISTRICT_CELL.x); i <= Math.floor((b.maxX - 1) / DISTRICT_CELL.x); i++) {
    for (let j = Math.floor(b.minZ / DISTRICT_CELL.z); j <= Math.floor((b.maxZ - 1) / DISTRICT_CELL.z); j++) {
      const id = `${i},${j}`;
      const crng = streamFor(seed, `cell ${id}`);
      seeds.push({ id, rng: crng, x: (i + 0.5 + range(crng, -0.3, 0.3)) * DISTRICT_CELL.x, z: (j + 0.5 + range(crng, -0.3, 0.3)) * DISTRICT_CELL.z });
    }
  }
  // The centre: before the main station, out from its front; failing one, a little west of the middle of the town, by the canal.
  let target: Vec2;
  if (station) target = { x: station.x + Math.cos(station.angle) * CENTRE_OUT, z: station.z + Math.sin(station.angle) * CENTRE_OUT };
  else {
    const tx = (b.minX + b.maxX) / 2 + range(rng, -800, -450);
    target = { x: tx, z: zAlong(canalLine.path, tx) - range(rng, 140, 300) };
  }
  // Before a station, the district of the cell it's in is drawn to the very spot (it stays within its own cell,
  // so a district is still found near where it's looked for).
  const cell = station ? seeds.find((s) => s.id === `${Math.floor(target.x / DISTRICT_CELL.x)},${Math.floor(target.z / DISTRICT_CELL.z)}`) : undefined;
  if (cell) Object.assign(cell, target);
  const centre = cell ?? seeds.reduce((a, s) => ((s.x - target.x) ** 2 + (s.z - target.z) ** 2 < (a.x - target.x) ** 2 + (a.z - target.z) ** 2 ? s : a));

  // A second district beside the centre, if one's close: the commercial
  // quarter spreads.
  const second = seeds
    .filter((s) => s !== centre)
    .reduce((a, s) => ((s.x - centre.x) ** 2 + (s.z - centre.z) ** 2 < (a.x - centre.x) ** 2 + (a.z - centre.z) ** 2 ? s : a));
  const centres = new Set([centre, ...(Math.hypot(second.x - centre.x, second.z - centre.z) < 480 ? [second] : [])]);

  const works = town === 'mill' || town === 'steel';
  return seeds.map((s) => {
    const rng = s.rng;
    const byLine = Math.min(rail.distance(s.x, s.z, 600), canal.distance(s.x, s.z, 600));
    const fromCentre = Math.hypot(s.x - centre.x, s.z - centre.z);
    // 0 at the west edge, 1 at the east: the prevailing wind is westerly, so
    // the smoke drifts east, and the better-off live upwind.
    const east = (s.x - b.minX) / (b.maxX - b.minX);
    let kind: DistrictKind;
    if (seaside ? s === centre || (town === 'resort' && centres.has(s) && seaside.out(s) > FRONT_ROWS) : centres.has(s)) kind = 'centre';
    else if (seaside) kind = ruralDistrict(rng, s, fromCentre, seaside, town, suburbs);
    // Round a station out in the suburbs, the villas of those who went in to town by train.
    else if (suburbs.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < SUBURB_REACH)) kind = 'villas';
    // A mill or steel town: works along the line and well back from it, close terraces everywhere else, and
    // hardly a villa.
    else if (works) {
      if (byLine < 300 ? chance(rng, 0.92) : byLine < 650 && chance(rng, 0.45)) kind = 'industrial';
      else if (byLine > 600 && fromCentre > 700 && east < 0.3 && chance(rng, 0.3)) kind = 'villas';
      else kind = 'terraces';
    }
    // A market town: a few works by the line, more villas, and its own streets.
    else if (town === 'market') {
      if (byLine < 220 && chance(rng, 0.5)) kind = 'industrial';
      else if (byLine > 300 && fromCentre > 400 && chance(rng, 0.55)) kind = 'villas';
      else kind = chance(rng, 0.3) ? 'tenements' : 'terraces';
    }
    // Industry along the railway and canal, and spreading further from them downwind.
    else if (byLine < 260 && chance(rng, 0.85)) kind = 'industrial';
    else if (byLine < 420 && east > 0.6 && chance(rng, 0.5)) kind = 'industrial';
    // Villas: out of the smoke, upwind and well away from the works.
    else if (byLine > 420 && fromCentre > 500 && chance(rng, 1.1 - east * 1.6)) kind = 'villas';
    // Glasgow to the east, Manchester to the west, with a little mixing.
    else if (s.x > 150 ? chance(rng, 0.8) : chance(rng, 0.12)) kind = 'tenements';
    else kind = 'terraces';
    // Districts by the railway follow its line; others wander a little. The centre's streets are square to the station.
    const along = line ? headingAlong(line, s.x) : 0;
    const angle = s === centre && station ? station.angle + Math.PI / 2 : byLine < 260 || (seaside && seaside.out(s) < 420) ? along + range(rng, -0.06, 0.06) : range(rng, -0.4, 0.4);
    const stone: Material = seaside ? 'stone' : kind === 'tenements' ? pick(rng, ['redSandstone', 'blondSandstone'] as const) : pick(rng, ['stone', 'redSandstone'] as const);
    return { id: s.id, x: s.x, z: s.z, kind, angle, stone, ...(s === centre ? { main: true as const } : {}) };
  });
}

/** What a town by the sea, or among farms, is laid out round. */
interface Seaside {
  /** How far a point is from the edge of the land, m: Infinity with no sea by the town. */
  out(p: Vec2): number;
  harbour?: Vec2;
}

/** Districts centred within this of the sea are its front, m. */
const FRONT_ROWS = 240;
/** The old town's within this of its harbour, m. */
const OLD_TOWN = 620;
/** The front row: blocks this near the edge of the land look out over the promenade, m. */
const FRONT_ROW = 85;

/**
 * A district of a town with no industry: cottages round a harbour, where
 * the town began; boarding houses along the front, and a few streets behind
 * it; and villas out beyond.
 */
function ruralDistrict(rng: Rng, s: Vec2, fromCentre: number, sea: Seaside, town: TownKind, suburbs: Vec2[]): DistrictKind {
  const r = rng();
  if (sea.harbour && Math.hypot(sea.harbour.x - s.x, sea.harbour.z - s.z) < OLD_TOWN) return 'cottages';
  if (suburbs.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < SUBURB_REACH) && sea.out(s) > FRONT_ROWS) return 'villas';
  if (town === 'resort') {
    if (sea.out(s) < FRONT_ROWS) return 'boarding';
    if (fromCentre < 700) return r < 0.5 ? 'boarding' : r < 0.8 ? 'cottages' : 'villas';
    return r < 0.78 ? 'villas' : r < 0.86 ? 'cottages' : 'boarding';
  }
  if (sea.out(s) < FRONT_ROWS) return r < 0.6 ? 'boarding' : 'villas';
  return fromCentre < 600 ? (r < 0.7 ? 'cottages' : 'villas') : r < 0.2 ? 'cottages' : 'villas';
}

/** A rural district's church or chapel, its park and allotments and places of an evening, and on the front its hotels. */
function ruralLandmarks(d: District, own: Frame[], nearest: Frame, special: Map<string, Special>, rng: Rng, sea: Seaside): void {
  if (d.kind === 'centre') return;
  const free = own.filter((f) => f !== nearest && f.length >= 50 && f.depth >= 24);
  const take = (what: Special) => {
    const f = free.splice(Math.floor(rng() * free.length), 1)[0];
    if (f) special.set(f.id, what);
  };
  // (Between the line and the sea there may be hardly a block to spare: the front's for hotels.)
  if (d.kind === 'boarding') {
    const front = own.filter((f) => sea.out(f) < FRONT_ROW && f.length >= 90 && f.depth >= 40);
    front.forEach((f, i) => {
      if (i % 4 !== 1 || f === nearest) return;
      special.set(f.id, 'hotel');
      free.splice(free.indexOf(f), 1);
    });
  }
  if (d.kind === 'cottages' || chance(rng, 0.35)) special.set(nearest.id, chance(rng, 0.5) ? 'chapel' : 'church');
  if (free.length < 5) return;
  if (d.kind === 'boarding') {
    take('park');
    if (chance(rng, 0.6)) take(pick(rng, ['cinema', 'baths', 'club'] as const));
    if (chance(rng, 0.4)) take('chapel');
  }
  if (chance(rng, d.kind === 'cottages' ? 0.8 : 0.4)) take('allotments');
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

export function blockCorners(f: Frame): [Vec2, Vec2, Vec2, Vec2] {
  const l = f.length / 2;
  const d = f.depth / 2;
  return [toWorld(f, f.angle, -l, -d), toWorld(f, f.angle, l, -d), toWorld(f, f.angle, l, d), toWorld(f, f.angle, -l, d)];
}

/** The blocks laid so far, found by where they are. */
class FrameIndex {
  private readonly cells = new Map<string, Frame[]>();
  private readonly size = 160;

  add(f: Frame): void {
    // Registered wherever a point within a wide street of it might ask.
    const r = Math.hypot(f.length, f.depth) / 2 + 20;
    for (let cx = Math.floor((f.x - r) / this.size); cx <= Math.floor((f.x + r) / this.size); cx++) {
      for (let cz = Math.floor((f.z - r) / this.size); cz <= Math.floor((f.z + r) / this.size); cz++) {
        const key = `${cx},${cz}`;
        const list = this.cells.get(key);
        if (list) list.push(f);
        else this.cells.set(key, [f]);
      }
    }
  }

  /** Whether `p` lies within `margin` of any block. */
  covers(p: Vec2, margin: number): boolean {
    const list = this.cells.get(`${Math.floor(p.x / this.size)},${Math.floor(p.z / this.size)}`) ?? [];
    return list.some((f) => {
      const dx = p.x - f.x;
      const dz = p.z - f.z;
      const c = Math.cos(f.angle);
      const s = Math.sin(f.angle);
      return Math.abs(dx * c + dz * s) <= f.length / 2 + margin && Math.abs(-dx * s + dz * c) <= f.depth / 2 + margin;
    });
  }

  /**
   * Whether any block already laid near `f` has a corner within `margin` of
   * it: the other half of the test that `covers` makes from `f`'s own points,
   * which, being a few metres apart, can miss the corner of a block at
   * another angle poking in between them.
   */
  intrudes(f: Frame, margin: number): boolean {
    const near = new Set<Frame>();
    for (const p of samplePoints(f)) for (const g of this.cells.get(`${Math.floor(p.x / this.size)},${Math.floor(p.z / this.size)}`) ?? []) near.add(g);
    const c = Math.cos(f.angle);
    const s = Math.sin(f.angle);
    for (const g of near) {
      for (const p of blockCorners(g)) {
        const dx = p.x - f.x;
        const dz = p.z - f.z;
        if (Math.abs(dx * c + dz * s) <= f.length / 2 + margin && Math.abs(-dx * s + dz * c) <= f.depth / 2 + margin) return true;
      }
    }
    return false;
  }

  /** Whether this very block has already been laid. */
  has(f: Frame): boolean {
    const list = this.cells.get(`${Math.floor(f.x / this.size)},${Math.floor(f.z / this.size)}`) ?? [];
    return list.some((g) => Math.abs(g.x - f.x) < 0.01 && Math.abs(g.z - f.z) < 0.01);
  }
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
 * (and theirs, down to small blocks), so the city comes right up to the line
 * and fills the ragged ground where districts meet.
 */
function fitBlock(f: Frame, depth: number, test: (f: Frame) => 'ok' | 'outside' | 'blocked'): Frame[] {
  const r = test(f);
  if (r === 'ok') return [f];
  if (r === 'outside' && depth > 1) return [];
  if (depth >= 4 || Math.max(f.length, f.depth) < 24) return [];
  const gap = 4;
  const alongLength = f.length >= f.depth;
  const half = ((alongLength ? f.length : f.depth) - gap) / 2;
  const shift = (half + gap) / 2;
  return [-1, 1].flatMap((sign) => {
    const c = alongLength ? toWorld(f, f.angle, sign * shift, 0) : toWorld(f, f.angle, 0, sign * shift);
    const child: Frame = { ...f, id: `${f.id}/${sign < 0 ? 'a' : 'b'}`, x: c.x, z: c.z, length: alongLength ? half : f.length, depth: alongLength ? f.depth : half };
    return fitBlock(child, depth + 1, test);
  });
}

// ---- Filling blocks ---------------------------------------------------------

/**
 * The neighbourhood's character at a point, 0–1: low is old, poor and
 * sooty, high newer and better off. Smooth noise varying over a few
 * hundred metres, so neighbouring blocks are alike and distant ones not.
 * Set for each city as it's built.
 */
let character: (x: number, z: number) => number = () => 0.5;

function characterField(seed: number): (x: number, z: number) => number {
  const cell = 260;
  const hash = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x, z) => {
    const gx = x / cell;
    const gz = z / cell;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = smooth(gx - i);
    const fz = smooth(gz - j);
    const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * fx;
    const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * fx;
    return a + (b - a) * fz;
  };
}

/**
 * Small works among the houses: a factory, depot or yard taking one end of
 * a residential block, the houses on the rest. More of them in the older,
 * poorer streets. Whether it did.
 */
function mixedIn(rng: Rng, f: Frame, d: District, city: City): boolean {
  if (f.length < 75 || f.depth < 30) return false;
  if (!chance(rng, 0.05 + 0.2 * (1 - character(f.x, f.z)))) return false;
  const w = Math.min(f.length - 35, range(rng, 34, 52));
  const end = chance(rng, 0.5) ? 1 : -1;
  firm(rng, along(f, end * (f.length / 2 - w / 2), w), weighted(rng, [['factory', 0.4], ['depot', 0.2], ['yard', 0.25], ['works', 0.15]] as const), false, city);
  const rest = f.length - w - 4;
  const houses = along(f, -end * (f.length / 2 - rest / 2), rest);
  if (d.kind === 'terraces') terraces(rng, houses, city);
  else tenements(rng, houses, d, city);
  return true;
}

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
  // The streets differ with their age and who they were built for.
  const ch = character(f.x, f.z);
  const tall = ch > 0.72 && chance(rng, 0.6);
  const depth = tall ? 9.5 : 8.5;
  const house = ch > 0.65 ? range(rng, 5.4, 6.2) : ch < 0.3 ? range(rng, 4.3, 4.8) : range(rng, 4.8, 5.4);
  const height = tall ? 9.6 : range(rng, 6.2, 7);
  const material: Material = ch < 0.3 || chance(rng, 0.12) ? 'sootyBrick' : 'redBrick';
  // A shallow block (cut short by the railway) has room for one row only.
  const rows = f.depth >= 2 * depth + 4 ? [-1, 1] : f.depth >= depth + 1 ? [0] : [];
  for (const side of rows) {
    const lz = side * (f.depth / 2 - depth / 2);
    let x = -f.length / 2;
    while (x < f.length / 2 - house) {
      // On the corners: a pub, or a corner shop.
      const corner = x === -f.length / 2;
      const front = (side >= 0 ? 1 : -1) as 1 | -1;
      if (corner && chance(rng, 0.2)) {
        put(city, f, x + 5, lz, {
          kind: 'pub',
          length: 10,
          depth: depth + 1,
          height: 9.6,
          storeys: 3,
          roof: 'hipped',
          material: 'sootyBrick',
          tint: rng(),
          sign: { kind: 'pub', front, variant: intRange(rng, 0, SIGN_VARIANTS.pub - 1) },
        });
        x += 11.5;
        continue;
      }
      if (corner && chance(rng, 0.3)) {
        put(city, f, x + 3.5, lz, shop(rng, depth, front));
        x += 8.5;
        continue;
      }
      const houses = Math.min(intRange(rng, 6, 12), Math.floor((f.length / 2 - x) / house));
      if (houses < 2) {
        // The far corner: a shop if there's room.
        if (f.length / 2 - x >= 7.5 && chance(rng, 0.4)) put(city, f, x + 3.5, lz, shop(rng, depth, (side >= 0 ? 1 : -1) as 1 | -1));
        break;
      }
      const run = houses * house;
      put(city, f, x + run / 2, lz, {
        kind: 'terrace',
        length: run,
        depth,
        height,
        storeys: tall ? 3 : 2,
        roof: 'pitched',
        material,
        tint: rng(),
      });
      x += run + 1.5; // a ginnel between runs
      // Now and then a gap: a builder's yard, a bombed-out or never-built plot.
      if (chance(rng, 0.02)) x += range(rng, 6, 14);
    }
  }
}

/**
 * Villas: semi-detached pairs and the odd detached house, set back behind
 * front gardens, with long back gardens meeting down the middle of the block.
 */
function villas(rng: Rng, f: Frame, d: District, city: City, rural = false): void {
  const depth = 9;
  const setback = 6;
  const rows = f.depth >= 2 * (depth + setback) + 8 ? [-1, 1] : f.depth >= depth + setback + 2 ? [-1] : [];
  const material: Material = rural ? (chance(rng, 0.7) ? 'render' : 'stone') : chance(rng, 0.6) ? 'redBrick' : d.stone;
  for (const side of rows) {
    const lz = side * (f.depth / 2 - setback - depth / 2);
    let x = -f.length / 2 + 4;
    while (true) {
      const detached = chance(rng, 0.25);
      const length = detached ? range(rng, 11, 13) : 16;
      if (x + length > f.length / 2 - 4) break;
      put(city, f, x + length / 2, lz, {
        kind: 'villa',
        length,
        depth: detached ? range(rng, 10, 12) : depth,
        height: 6.8,
        storeys: 2,
        roof: 'hipped',
        material,
        tint: rng(),
        ...(rural ? { wash: pick(rng, SOBER_WASHES) } : {}),
      });
      x += length + range(rng, 5, 8);
    }
  }
}

/** The colours rendered walls are washed: mostly white, and lime tinted with whatever there was. */
const COTTAGE_WASHES = [0xffffff, 0xffffff, 0xfbf9f2, 0xfaf7ee, 0xf6ecd2, 0xf3d8c8, 0xd3e2ea, 0xf2dfae, 0xd8e4ce, 0xeec3b4] as const;
const SOBER_WASHES = [0xfffdf8, 0xf8f3e4, 0xffffff, 0xf4ebd4] as const;

/**
 * Fishermen's and farm workers' cottages: short rows on narrow streets, no
 * two the same height or colour, some of bare stone, with a shop or a pub on
 * the odd corner and nets drying behind.
 */
function cottages(rng: Rng, f: Frame, city: City): void {
  const rows = f.depth >= 20 ? [-1, 1] : f.depth >= 8 ? [0] : [];
  for (const side of rows) {
    const front = (side >= 0 ? 1 : -1) as 1 | -1;
    let x = -f.length / 2;
    while (f.length / 2 - x > 5) {
      const corner = x === -f.length / 2;
      const room = f.length / 2 - x;
      const r = rng();
      const wash = { material: chance(rng, 0.72) ? ('render' as const) : ('stone' as const), wash: pick(rng, COTTAGE_WASHES), tint: rng() };
      const depth = range(rng, 5.8, 7);
      const lz = side * (f.depth / 2 - depth / 2 - range(rng, 0, 0.6));
      if (corner && room > 12 && r < 0.17) {
        const pub = r < 0.07;
        const length = pub ? 10 : 7;
        put(city, f, x + length / 2, lz, {
          kind: pub ? 'pub' : 'shop', length, depth, height: pub ? 6.2 : 5.6, storeys: 2, roof: 'pitched', ...wash, material: 'render',
          sign: { kind: pub ? 'pub' : 'shop', front, variant: intRange(rng, 0, SIGN_VARIANTS[pub ? 'pub' : 'shop'] - 1) },
        });
        x += length + 0.2;
        continue;
      }
      const length = Math.min(room, intRange(rng, 1, 5) * range(rng, 4.8, 5.6));
      put(city, f, x + length / 2, lz, { kind: 'cottage', length: length - 0.1, depth, height: range(rng, 4.5, 5.7), storeys: 2, roof: 'pitched', ...wash });
      x += length + (chance(rng, 0.25) ? range(rng, 1.2, 3) : 0);
    }
  }
}

/** Boarding houses: tall bay-windowed terraces, cream and white, each with its strip of garden before it. */
function boardingHouses(rng: Rng, f: Frame, city: City): void {
  const depth = 10;
  const rows = f.depth >= 2 * depth + 8 ? [-1, 1] : f.depth >= depth + 4 ? [0] : [];
  const house = range(rng, 5.8, 6.6);
  for (const side of rows) {
    const front = (side >= 0 ? 1 : -1) as 1 | -1;
    const lz = side * (f.depth / 2 - depth / 2 - 2.4);
    const storeys = chance(rng, 0.45) ? 4 : 3;
    const material: Material = chance(rng, 0.75) ? 'render' : chance(rng, 0.5) ? 'stone' : 'redBrick';
    let x = -f.length / 2;
    while (f.length / 2 - x >= 2 * house) {
      if (x === -f.length / 2 && chance(rng, 0.2)) {
        put(city, f, x + 3.5, lz, { ...shop(rng, depth, front), height: 6.8, material: 'render', wash: pick(rng, SOBER_WASHES) });
        x += 7.5;
        continue;
      }
      const houses = Math.min(intRange(rng, 3, 7), Math.floor((f.length / 2 - x) / house));
      const length = houses * house;
      put(city, f, x + length / 2, lz, { kind: 'boarding', length, depth, height: storeys * 3.1, storeys, roof: 'pitched', material, wash: pick(rng, SOBER_WASHES), tint: rng(), bays: { count: houses, front } });
      x += length + 1.6;
    }
  }
}

/** A grand hotel: a long white front of five storeys, a turret at each end. */
function hotel(rng: Rng, f: Frame, city: City): void {
  const length = Math.min(f.length - 12, range(rng, 62, 80));
  const depth = Math.min(f.depth - 12, 20);
  const storeys = intRange(rng, 4, 5);
  const height = storeys * 3.4;
  const wash = { material: 'render' as const, wash: pick(rng, SOBER_WASHES), tint: rng() };
  put(city, f, 0, 0, { kind: 'hotel', length: length - 14, depth: depth - 3, height, storeys, roof: 'hipped', ...wash, bays: { count: Math.round((length - 14) / 8), front: 1 } });
  for (const e of [-1, 1]) put(city, f, e * (length / 2 - 3.5), 0, { kind: 'hotel', length: 7, depth, height: height + 1.6, storeys, roof: 'hipped', ...wash });
}

/** A country town's high street: shops with rooms over them, two or three storeys, a bank and an inn among them. */
function highStreet(rng: Rng, f: Frame, city: City): void {
  const depth = Math.min(10, f.depth / 2 - 2);
  if (depth < 6) {
    cottages(rng, f, city);
    return;
  }
  for (const side of [-1, 1] as const) {
    let x = -f.length / 2;
    while (f.length / 2 - x >= 6) {
      const length = Math.min(f.length / 2 - x, range(rng, 6.5, 11));
      const storeys = chance(rng, 0.45) ? 3 : 2;
      const r = rng();
      const kind = r < 0.09 ? ('bank' as const) : r < 0.2 ? ('pub' as const) : ('shop' as const);
      put(city, f, x + length / 2, side * (f.depth / 2 - depth / 2), {
        kind,
        length: length - 0.15,
        depth,
        height: storeys * 3.2 + range(rng, 0, 0.7),
        storeys,
        roof: kind === 'bank' ? 'hipped' : 'pitched',
        material: kind === 'bank' ? 'stone' : weighted(rng, [['render', 0.65], ['stone', 0.2], ['redBrick', 0.15]] as const),
        wash: pick(rng, COTTAGE_WASHES),
        tint: rng(),
        ...(kind === 'bank' ? {} : { sign: { kind, front: side, variant: intRange(rng, 0, SIGN_VARIANTS[kind] - 1) } }),
      });
      x += length;
    }
  }
}

/** A corner shop: the house over it, the shop on the ground floor with its front to the street. */
function shop(rng: Rng, depth: number, front: 1 | -1): Omit<Building, 'x' | 'z' | 'angle'> {
  return {
    kind: 'shop',
    length: 7,
    depth,
    height: 7.2,
    storeys: 2,
    roof: 'pitched',
    material: 'redBrick',
    tint: rng(),
    sign: { kind: 'shop', front, variant: intRange(rng, 0, SIGN_VARIANTS.shop - 1) },
  };
}

/** Allotments: plots in rows across the block, each with a shed at its end. */
function allotments(rng: Rng, f: Frame, city: City): void {
  const sheds: Allotments['sheds'] = [];
  const plot = 9;
  const n = Math.floor((f.length - 4) / plot);
  for (let i = 0; i < n; i++) {
    for (const side of [-1, 1]) {
      if (chance(rng, 0.25)) continue; // not everyone has a shed
      const lx = -f.length / 2 + 2 + (i + 0.5) * plot + range(rng, -1.5, 1.5);
      const lz = side * (f.depth / 2 - 3);
      const c = toWorld(f, f.angle, lx, lz);
      sheds.push({ ...c, angle: f.angle + range(rng, -0.08, 0.08), length: range(rng, 2, 3.2), depth: range(rng, 1.6, 2.2) });
    }
  }
  city.allotments.push({ corners: blockCorners(f), sheds, angle: f.angle + Math.PI / 2 });
}

/** A cemetery: its chapel by the gate at one end, the graves beyond (drawn with the parks). */
function cemetery(rng: Rng, f: Frame, city: City): void {
  put(city, f, -f.length / 2 + 12, f.depth / 2 - 10, {
    kind: 'chapel',
    length: 16,
    depth: 9,
    height: 7,
    storeys: 1,
    roof: 'pitched',
    material: 'stone',
    tint: rng(),
    tower: { offset: -5, size: 3.5, height: 13, spire: true },
  });
  city.parks.push({ corners: blockCorners(f), angle: f.angle, bandstand: { x: f.x, z: f.z }, cemetery: true });
}

/** A recreation ground: grass, paths across, a bandstand in the middle. */
function park(f: Frame, city: City, games: NonNullable<Park['games']>): void {
  city.parks.push({ corners: blockCorners(f), angle: f.angle, bandstand: { x: f.x, z: f.z }, ...(games.length ? { games } : {}) });
}

/** A block with a public building on one street and a terrace row on the other. */
function leisure(rng: Rng, f: Frame, what: 'baths' | 'cinema' | 'chapel' | 'club', d: District, city: City, rural = false): void {
  const spec: Record<typeof what, { length: number; depth: number; height: number; storeys: number; roof: Roof; material: Material }> = {
    baths: { length: Math.min(f.length - 10, 48), depth: 20, height: 12, storeys: 2, roof: 'pitched', material: 'redBrick' },
    cinema: { length: Math.min(f.length - 10, 30), depth: 22, height: 13, storeys: 2, roof: 'flat', material: d.kind === 'tenements' ? d.stone : 'stone' },
    chapel: { length: Math.min(f.length - 10, 22), depth: 15, height: 10.5, storeys: 2, roof: 'pitched', material: d.kind === 'tenements' ? d.stone : 'stone' },
    club: { length: Math.min(f.length - 10, 20), depth: 12, height: 7.5, storeys: 2, roof: 'hipped', material: 'redBrick' },
  };
  const s = spec[what];
  const depth = Math.min(s.depth, f.depth - (f.depth >= 30 ? 10 : 2));
  put(city, f, 0, -(f.depth / 2 - depth / 2), {
    kind: what,
    ...s,
    ...(rural ? { material: what === 'chapel' ? ('stone' as const) : ('render' as const), wash: SOBER_WASHES[1] } : {}),
    depth,
    tint: rng(),
    // A chapel's name is carved in its stone, not painted.
    sign: what === 'chapel' ? undefined : { kind: what, front: -1, variant: intRange(rng, 0, SIGN_VARIANTS[what] - 1) },
  });
  // Houses along the far side, if there's room.
  const rest = f.depth - depth - 4;
  if (rest >= 9) {
    const back: Frame = { ...f, ...toWorld(f, f.angle, 0, f.depth / 2 - rest / 2), depth: rest };
    if (rural) cottages(rng, back, city);
    else terraces(rng, back, city);
  }
}

/**
 * A theatre, or a music hall: its front on one street, the auditorium
 * behind, and over the stage at the back the fly tower, where the scenery's
 * hauled up out of sight. The rest of the block's the centre's usual.
 */
function theatre(rng: Rng, f: Frame, d: District, city: City, rural: boolean): void {
  const front = rural ? 24 : 30;
  const whole = Math.min(f.depth - 4, 46);
  // The stage takes the last of it, under the fly tower.
  const stage = Math.min(12, whole * 0.35);
  const depth = whole - stage;
  const height = rural ? 11 : 15;
  const lx = -f.length / 2 + front / 2;
  put(city, f, lx, -(f.depth - depth) / 2, {
    kind: 'theatre',
    length: front,
    depth,
    height,
    storeys: 3,
    roof: 'hipped',
    material: rural ? 'render' : d.stone === 'stone' ? 'blondSandstone' : d.stone,
    ...(rural ? { wash: SOBER_WASHES[1] } : {}),
    tint: rng(),
    sign: { kind: 'theatre', front: -1, variant: intRange(rng, 0, SIGN_VARIANTS.theatre - 1) },
  });
  put(city, f, lx, -f.depth / 2 + depth + stage / 2, { kind: 'theatre', length: front - 6, depth: stage - 0.1, height: height + (rural ? 5 : 9), storeys: 1, roof: 'flat', material: rural ? 'render' : 'sootyBrick', tint: rng() });
  const rest = along(f, front / 2 + 1, f.length - front - 2);
  if (rural) highStreet(rng, rest, city);
  else centre(rng, rest, d, city);
}

/** Sandstone tenements round the edge of the block, a back court inside. */
function tenements(rng: Rng, f: Frame, d: District, city: City): void {
  const depth = 12;
  const ch = character(f.x, f.z);
  const storeys = chance(rng, 0.1 + 0.4 * ch) ? 5 : ch < 0.25 && chance(rng, 0.5) ? 3 : 4;
  const height = storeys * 3.5;
  // Red sandstone or blond, by the street, and the oldest black with soot.
  const stone: Material = d.stone === 'stone' ? 'stone' : ch > 0.62 ? 'blondSandstone' : ch < 0.38 ? 'redSandstone' : d.stone;
  const range_ = (length: number, place: (offset: number, len: number) => void) => {
    // Split each side into closes of differing tint.
    let at = -length / 2;
    while (at < length / 2 - 1) {
      const len = Math.min(length / 2 - at, range(rng, 16, 30));
      place(at + len / 2, len);
      at += len;
    }
  };
  const common = { kind: 'tenement' as const, depth, height, storeys, roof: 'pitched' as const, material: ch < 0.15 ? ('sootyBrick' as Material) : stone };
  if (f.depth < 2 * depth + 4 || f.length < 2 * depth + 4) {
    // A shallow or narrow block: one range down the middle, the long way.
    if (f.length >= f.depth) {
      if (f.depth >= depth + 1) range_(f.length, (o, len) => put(city, f, o, 0, { ...common, length: len, tint: rng() }));
    } else if (f.length >= depth + 1) range_(f.depth, (o, len) => put(city, f, 0, o, { ...common, length: len, tint: rng(), turn: true }));
    return;
  }
  for (const side of [-1, 1]) {
    range_(f.length, (o, len) => put(city, f, o, side * (f.depth / 2 - depth / 2), { ...common, length: len, tint: rng() }));
    range_(f.depth - 2 * depth, (o, len) =>
      put(city, f, side * (f.length / 2 - depth / 2), o, { ...common, length: len, tint: rng(), turn: true }),
    );
  }
}

/**
 * An industrial block: a cotton mill on its own, or split into plots
 * along its length, a different firm on each.
 */
function industrial(rng: Rng, f: Frame, byCanal: boolean, city: City): void {
  if (f.length >= 70 && f.depth >= 45 && chance(rng, byCanal ? 0.5 : 0.2)) {
    mill(rng, f, city);
    return;
  }
  if (f.length < 40 || f.depth < 30) {
    firm(rng, f, 'warehouse', byCanal, city);
    return;
  }
  const kinds: ReadonlyArray<readonly [Firm, number]> = byCanal
    ? [['warehouse', 0.35], ['works', 0.1], ['factory', 0.15], ['foundry', 0.08], ['depot', 0.08], ['brewery', 0.08], ['chemical', 0.08], ['yard', 0.03]]
    : [['warehouse', 0.15], ['works', 0.18], ['factory', 0.2], ['foundry', 0.12], ['depot', 0.1], ['brewery', 0.06], ['chemical', 0.09], ['yard', 0.04]];
  for (const [offset, length] of plots(rng, f.length, 30, 62)) firm(rng, along(f, offset, length - 3), weighted(rng, kinds), byCanal, city);
}

/** How many of each thing the city has so far: where a block's own begin. */
function counts(city: City) {
  return { buildings: city.buildings.length, chimneys: city.chimneys.length, tanks: city.tanks.length, gasholders: city.gasholders.length };
}

/**
 * Yards built over. Behind and beside a works' main buildings grew sheds,
 * stores and workshops, year by year, until little of the plot was left
 * open; in the middle of town, the back premises of the shops and offices
 * did the same. Fill a block's spare ground with them (whatever it already
 * holds, since `from`), to about half or more of it built on, keeping the
 * odd yard open for carts and a passage round each building.
 */
function fillYards(rng: Rng, f: Frame, city: City, from: ReturnType<typeof counts>, kind: 'works' | 'centre'): void {
  const c = Math.cos(f.angle);
  const s = Math.sin(f.angle);
  type Box = { x0: number; x1: number; z0: number; z1: number };
  const boxes: Box[] = [];
  // Each thing already there, as a box in the block's frame round its corners.
  const add = (x: number, z: number, length: number, depth: number, angle: number) => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const xs: number[] = [];
    const zs: number[] = [];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const wx = x + (u * length * ca) / 2 - (v * depth * sa) / 2 - f.x;
      const wz = z + (u * length * sa) / 2 + (v * depth * ca) / 2 - f.z;
      xs.push(wx * c + wz * s);
      zs.push(-wx * s + wz * c);
    }
    boxes.push({ x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
  };
  for (const b of city.buildings.slice(from.buildings)) add(b.x, b.z, b.length, b.depth, b.angle);
  for (const ch of city.chimneys.slice(from.chimneys)) add(ch.x, ch.z, ch.baseRadius * 2 + 2, ch.baseRadius * 2 + 2, 0);
  for (const t of city.tanks.slice(from.tanks)) add(t.x, t.z, t.radius * 2 + 2, t.radius * 2 + 2, 0);
  for (const g of city.gasholders.slice(from.gasholders)) add(g.x, g.z, g.radius * 2 + 4, g.radius * 2 + 4, 0);

  const L = f.length / 2 - 1;
  const D = f.depth / 2 - 1;
  const area = (b: Box) => (Math.min(b.x1, L) - Math.max(b.x0, -L)) * (Math.min(b.z1, D) - Math.max(b.z0, -D));
  let built = boxes.reduce((n, b) => n + Math.max(0, area(b)), 0);
  const target = f.length * f.depth * range(rng, 0.5, 0.62);
  const passage = 3;
  const fits = (b: Box) =>
    b.x0 >= -L && b.x1 <= L && b.z0 >= -D && b.z1 <= D && boxes.every((o) => b.x1 + passage <= o.x0 || b.x0 >= o.x1 + passage || b.z1 + passage <= o.z0 || b.z0 >= o.z1 + passage);
  for (let tries = 0; tries < 260 && built < target; tries++) {
    // Big first, smaller as the ground fills.
    const shrink = 1 - (tries / 260) * 0.6;
    const length = range(rng, 10, 34) * shrink + 4;
    const depth = range(rng, 7, 16) * shrink + 3;
    if (length > 2 * L || depth > 2 * D) continue;
    // Snug against an edge of the block, as they were built along the boundary walls, or anywhere.
    const edge = rng();
    let x = range(rng, -L + length / 2, L - length / 2);
    let z = range(rng, -D + depth / 2, D - depth / 2);
    if (edge < 0.3) z = (rng() < 0.5 ? -1 : 1) * (D - depth / 2);
    else if (edge < 0.45) x = (rng() < 0.5 ? -1 : 1) * (L - length / 2);
    const box = { x0: x - length / 2, x1: x + length / 2, z0: z - depth / 2, z1: z + depth / 2 };
    if (!fits(box)) continue;
    boxes.push(box);
    built += length * depth;
    const storeys = kind === 'centre' ? intRange(rng, 2, 3) : chance(rng, 0.6) ? 1 : intRange(rng, 2, 3);
    const material: Material = chance(rng, 0.6) ? 'sootyBrick' : 'redBrick';
    const what: BuildingKind = storeys === 1 ? 'shed' : kind === 'centre' ? 'store' : chance(rng, 0.5) ? 'store' : 'works';
    const roof: Roof = storeys === 1 ? (depth > 11 && chance(rng, 0.4) ? 'sawtooth' : chance(rng, 0.5) ? 'ridged' : 'pitched') : chance(rng, 0.5) ? 'flat' : 'pitched';
    put(city, f, x, z, { kind: what, length, depth, height: storeys === 1 ? range(rng, 4.2, 6.5) : storeys * 3.5, storeys, roof, spans: roof === 'ridged' ? 2 : undefined, material, tint: rng() });
  }
}

/** Split a length into plots between `min` and `max` long: their centres (from the middle) and lengths. */
function plots(rng: Rng, total: number, min: number, max: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let x = -total / 2;
  while (x < total / 2 - 0.5) {
    let w = range(rng, min, max);
    if (total / 2 - x - w < min) w = total / 2 - x;
    out.push([x + w / 2, w]);
    x += w;
  }
  return out;
}

/** Part of a block: `length` long, centred `offset` along it, the full depth. */
function along(f: Frame, offset: number, length: number): Frame {
  return { ...f, ...toWorld(f, f.angle, offset, 0), length };
}

/** A cotton mill: the mill itself on the street, its engine house and chimney in the yard behind, and an older mill or stores at the back. */
function mill(rng: Rng, f: Frame, city: City): void {
    const length = Math.min(f.length - 16, range(rng, 60, 105));
    const depth = Math.min(f.depth - 22, range(rng, 20, 28));
    const storeys = intRange(rng, 4, 7);
    const front = f.depth / 2 - depth / 2 - 3;
    put(city, f, 0, front, { kind: 'mill', length, depth, height: storeys * 3.8, storeys, roof: 'flat', material: 'millBrick', tint: rng() });
    // Engine house and chimney behind, in the mill yard.
    const behind = front - depth / 2 - 8;
    put(city, f, -length / 2 + 9, behind, { kind: 'engineHouse', length: 12, depth: 9, height: 11, storeys: 1, roof: 'pitched', material: 'millBrick', tint: rng(), turn: true });
    // Most still steamed, with their chimney; a few had gone over to the grid.
    if (behind - 14 > -f.depth / 2 + 4 && chance(rng, 0.8)) chimney(rng, city, f, -length / 2 + 9, behind - 12, true);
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
}

/**
 * A district's principal works, the whole block: a cotton mill of the
 * largest kind, double, its engine house between and its chimney the
 * tallest in the street; or an engineering works, an erecting shop under
 * its lantern, machine shops in north-light sheds, the office range on the
 * street and a tall chimney over the boilers.
 */
function principalWorks(rng: Rng, f: Frame, byCanal: boolean, city: City, town: TownKind): void {
  // A mill town's are mills; a steel town's, back from the line, its engineering works.
  if (town === 'mill' || (town !== 'steel' && chance(rng, byCanal ? 0.6 : 0.4))) {
    mill(rng, f, city);
    return;
  }
  const L = f.length;
  const D = f.depth;
  const shop = Math.min(D - 30, range(rng, 26, 34));
  put(city, f, 0, -D / 2 + shop / 2 + 3, { kind: 'foundry', length: L - 6, depth: shop, height: range(rng, 14, 18), storeys: 1, roof: 'monitor', material: 'sootyBrick', tint: rng() });
  const sheds = D - shop - 26;
  if (sheds >= 10) put(city, f, 6, -D / 2 + shop + 5 + sheds / 2, { kind: 'works', length: L - 20, depth: sheds, height: range(rng, 7, 9), storeys: 1, roof: 'sawtooth', material: 'sootyBrick', tint: rng() });
  put(city, f, 0, D / 2 - 6, { kind: 'office', length: Math.min(60, L - 20), depth: 10, height: 10.5, storeys: 3, roof: 'hipped', material: 'redBrick', tint: rng() });
  chimney(rng, city, f, -L / 2 + 6, D / 2 - 16, true);
}

type Firm = 'warehouse' | 'works' | 'factory' | 'foundry' | 'depot' | 'brewery' | 'chemical' | 'yard';

/** One firm's premises on a plot, its front to the street (+depth). */
function firm(rng: Rng, f: Frame, kind: Firm, byCanal: boolean, city: City): void {
  const L = f.length;
  const D = f.depth;
  const front = (depth: number, set = 2) => D / 2 - depth / 2 - set;
  const brick = (): Material => weighted(rng, [['sootyBrick', 0.5], ['redBrick', 0.35], ['millBrick', 0.15]] as const);
  switch (kind) {
    case 'warehouse': {
      // Four to six storeys of stores, a hoist on the street, perhaps a second range behind.
      const storeys = intRange(rng, 3, 6);
      const depth = Math.min(D - 8, range(rng, 18, 28));
      const length = L - 2;
      put(city, f, 0, front(depth), {
        kind: 'warehouse',
        length,
        depth,
        height: storeys * 3.4,
        storeys,
        roof: weighted(rng, [['flat', 0.35], ['hipped', 0.3], ['pitched', 0.35]] as const),
        material: brick(),
        tint: rng(),
        lucam: byCanal || chance(rng, 0.5) ? { offset: range(rng, -length / 4, length / 4) } : undefined,
      });
      const rest = D - depth - 14;
      if (rest >= 10 && chance(rng, 0.6)) {
        const s2 = intRange(rng, 2, 4);
        put(city, f, range(rng, -3, 3), -D / 2 + rest / 2 + 1, { kind: 'warehouse', length: L - range(rng, 6, 16), depth: rest, height: s2 * 3.3, storeys: s2, roof: 'pitched', material: brick(), tint: rng() });
      }
      return;
    }
    case 'works': {
      // A north-light shed behind an office range, its boiler chimney beside.
      put(city, f, 0, -6, { kind: 'works', length: L - 4, depth: D - 24, height: range(rng, 6.5, 8.5), storeys: 1, roof: 'sawtooth', material: 'sootyBrick', tint: rng() });
      // The office range in the middle of the front, or towards one end, but never past it.
      const office = Math.min(36, L - 16);
      const off = chance(rng, 0.5) ? 0 : -Math.min(L / 4, (L - office) / 2 - 1);
      put(city, f, off, D / 2 - 6, { kind: 'office', length: office, depth: 9, height: 7, storeys: 2, roof: 'pitched', material: 'redBrick', tint: rng() });
      if (chance(rng, 0.3)) chimney(rng, city, f, L / 2 - 3, D / 2 - 7, false);
      return;
    }
    case 'factory': {
      // Two to four storeys on the street, a single-storey shop behind, a square stack.
      const storeys = intRange(rng, 2, 4);
      const depth = Math.min(D - 20, range(rng, 13, 20));
      const height = storeys * 3.6;
      const roof = weighted(rng, [['pitched', 0.45], ['ridged', 0.25], ['flat', 0.3]] as const);
      put(city, f, 0, front(depth), {
        kind: 'factory',
        length: L - 2,
        depth,
        height,
        storeys,
        roof,
        spans: roof === 'ridged' ? 2 : undefined,
        material: brick(),
        tint: rng(),
        stack: chance(rng, 0.6) ? { offset: range(rng, -L / 3, L / 3), height: range(rng, 5, 10) } : undefined,
      });
      const rest = D - depth - 10;
      if (rest >= 10) put(city, f, 0, -D / 2 + rest / 2 + 2, { kind: 'shed', length: L - range(rng, 4, 14), depth: rest, height: range(rng, 4.5, 6), storeys: 1, roof: chance(rng, 0.5) ? 'sawtooth' : 'ridged', spans: 2, material: 'sootyBrick', tint: rng() });
      return;
    }
    case 'foundry': {
      // A tall casting shop under a lanterned roof, a pattern shop and office on the street.
      const depth = Math.min(D - 16, range(rng, 22, 30));
      put(city, f, 0, -D / 2 + depth / 2 + 3, {
        kind: 'foundry',
        length: L - 4,
        depth,
        height: range(rng, 9, 13),
        storeys: 1,
        roof: 'monitor',
        material: 'sootyBrick',
        tint: rng(),
        stack: chance(rng, 0.6) ? { offset: range(rng, -L / 3, L / 3), height: range(rng, 6, 12) } : undefined,
      });
      put(city, f, -L / 2 + 10, D / 2 - 5, { kind: 'office', length: Math.min(18, L - 8), depth: 8, height: 6.8, storeys: 2, roof: 'hipped', material: 'redBrick', tint: rng() });
      if (chance(rng, 0.15)) chimney(rng, city, f, L / 2 - 5, D / 2 - 6, false);
      return;
    }
    case 'depot': {
      // A carrier's or tramway depot: wide sheds of several spans, the office on the corner.
      const spans = intRange(rng, 3, 5);
      put(city, f, 0, -4, { kind: 'depot', length: L - 4, depth: D - 16, height: range(rng, 5.5, 7.5), storeys: 1, roof: 'ridged', spans, material: brick(), tint: rng() });
      put(city, f, L / 2 - 7, D / 2 - 5, { kind: 'office', length: 12, depth: 8, height: 7, storeys: 2, roof: 'pitched', material: 'redBrick', tint: rng() });
      return;
    }
    case 'brewery': {
      if (L < 45 || D < 44) return firm(rng, f, 'factory', byCanal, city);
      // The brewhouse tower at one end; the maltings along the back with their kilns; offices on the street.
      const end = chance(rng, 0.5) ? 1 : -1;
      const bh = 18;
      const storeys = intRange(rng, 4, 5);
      put(city, f, end * (L / 2 - bh / 2 - 1), D / 2 - bh / 2 - 2, {
        kind: 'brewhouse',
        length: bh,
        depth: bh,
        height: storeys * 4,
        storeys,
        roof: 'hipped',
        material: 'redBrick',
        tint: rng(),
        tower: { offset: 0, size: 7, height: storeys * 4 + range(rng, 6, 10), spire: false },
      });
      const kilns = L >= 70 ? 2 : 1;
      const mLength = L - kilns * 11 - 4;
      const mz = -D / 2 + 7;
      put(city, f, -end * (L / 2 - mLength / 2 - 1), mz, { kind: 'maltings', length: mLength, depth: 12, height: 9.5, storeys: 3, roof: 'pitched', material: 'sootyBrick', tint: rng() });
      for (let k = 0; k < kilns; k++) {
        put(city, f, end * (L / 2 - 6 - k * 11), mz, { kind: 'kiln', length: 10, depth: 10, height: 10, storeys: 2, roof: 'hipped', material: 'sootyBrick', tint: rng() });
      }
      put(city, f, -end * (L / 2 - 12), D / 2 - 5, { kind: 'office', length: 20, depth: 8, height: 7.2, storeys: 2, roof: 'hipped', material: 'redBrick', tint: rng() });
      if (chance(rng, 0.5)) chimney(rng, city, f, 0, 2, false);
      return;
    }
    case 'chemical': {
      // Dye or chemical works: sheds, tanks in the yard, a chimney for the fumes.
      const depth = Math.min(D - 20, 16);
      // The range stops short, leaving the chimney a corner of its own.
      put(city, f, -3, D / 2 - depth / 2 - 2, { kind: 'works', length: L - 10, depth, height: range(rng, 6, 9), storeys: 2, roof: 'pitched', material: 'sootyBrick', tint: rng() });
      const n = Math.max(1, Math.min(5, Math.floor((L - 8) / 11)));
      const r = range(rng, 3, 4.5);
      for (let k = 0; k < n; k++) {
        const c = toWorld(f, f.angle, -L / 2 + 6 + r + k * ((L - 12 - 2 * r) / Math.max(1, n - 1)), -D / 2 + r + 5);
        city.tanks.push({ ...c, radius: r * range(rng, 0.8, 1), height: range(rng, 4, 8) });
      }
      if (chance(rng, 0.55)) chimney(rng, city, f, L / 2 - 2.5, 1, false);
      return;
    }
    case 'yard': {
      // A coal merchant's or builder's yard: a house and office on the corner, open sheds round the back, the rest open ground.
      const end = chance(rng, 0.5) ? 1 : -1;
      put(city, f, end * (L / 2 - 5), D / 2 - 5, { kind: 'office', length: 9, depth: 8, height: 6.6, storeys: 2, roof: 'pitched', material: 'redBrick', tint: rng() });
      const sheds = intRange(rng, 1, 3);
      for (let k = 0; k < sheds; k++) {
        const len = Math.min(L / sheds - 2, range(rng, 10, 20));
        if (len < 5) break;
        put(city, f, -L / 2 + (k + 0.5) * (L / sheds), -D / 2 + 5, { kind: 'shed', length: len, depth: 7, height: range(rng, 3.2, 4.2), storeys: 1, roof: 'pitched', material: 'sootyBrick', tint: rng() });
      }
      return;
    }
  }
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

function structure(city: City, f: Frame, lx: number, lz: number, kind: StructureKind, height: number, radius: number, turn = 0): void {
  city.structures.push({ kind, ...toWorld(f, f.angle, lx, lz), angle: f.angle + turn, height, radius });
}

/**
 * A coal-fired power station: the boiler house and its chimneys, the
 * turbine hall in front, and cooling towers at the end, steaming.
 */
function powerStation(rng: Rng, f: Frame, city: City): void {
  const r = Math.min(15, (f.depth - 10) / 4);
  const towers = f.depth >= 4 * r + 10 ? [-(r + 2), r + 2] : [0];
  const tx = f.length / 2 - r - 4;
  for (const lz of towers) {
    const height = r * 3.1;
    structure(city, f, tx, lz, 'coolingTower', height, r);
    city.vents.push({ ...toWorld(f, f.angle, tx, lz), y: height, radius: r * 0.65, plume: 'steam' });
  }
  const left = -f.length / 2 + 4;
  const right = tx - r - 6;
  const length = right - left;
  put(city, f, (left + right) / 2, f.depth / 2 - 10, { kind: 'engineHouse', length, depth: 16, height: 17, storeys: 3, roof: 'pitched', material: 'redBrick', tint: rng() });
  put(city, f, (left + right) / 2, f.depth / 2 - 31, { kind: 'works', length: length * 0.8, depth: 24, height: 27, storeys: 1, roof: 'flat', material: 'sootyBrick', tint: rng() });
  for (const t of [0.3, 0.7]) {
    const c = toWorld(f, f.angle, left + length * t, f.depth / 2 - 52);
    const height = range(rng, 70, 82);
    city.chimneys.push({ ...c, height, baseRadius: height * 0.05, topRadius: height * 0.028, smoking: true });
  }
}

/** An ironworks on the railway: blast furnaces, each with its hot-blast stoves and casting house. */
function ironworks(rng: Rng, f: Frame, city: City): void {
  const count = f.length >= 120 ? 3 : 2;
  const pitch = (f.length - 20) / count;
  for (let i = 0; i < count; i++) {
    const lx = -f.length / 2 + 10 + pitch * (i + 0.5);
    const height = range(rng, 26, 32);
    structure(city, f, lx, -2, 'blastFurnace', height, 5);
    city.vents.push({ ...toWorld(f, f.angle, lx, -2), y: height + 1, radius: 2.5, plume: 'fume' });
    for (let k = 0; k < 3; k++) structure(city, f, lx - 8 + k * 8, -18, 'stove', height - 2, 3.6);
    put(city, f, lx, 14, { kind: 'works', length: Math.min(pitch - 4, 26), depth: 14, height: 9, storeys: 1, roof: 'pitched', material: 'sootyBrick', tint: rng() });
  }
  put(city, f, 0, f.depth / 2 - 5, { kind: 'office', length: Math.min(36, f.length - 30), depth: 7, height: 7, storeys: 2, roof: 'pitched', material: 'redBrick', tint: rng() });
  chimney(rng, city, f, f.length / 2 - 6, -f.depth / 2 + 6, true);
}

/** A colliery: two headframes over the shafts, their winding engine houses, the screens and the spoil heap. */
function colliery(rng: Rng, f: Frame, city: City): void {
  const heap = Math.min(f.depth / 2 - 4, 32);
  structure(city, f, f.length / 2 - heap - 2, 0, 'spoilHeap', heap * range(rng, 0.55, 0.7), heap);
  const right = f.length / 2 - 2 * heap - 6;
  for (const [i, lz] of [-14, 12].entries()) {
    const lx = -f.length / 2 + 34 + i * 18;
    if (lx > right) break;
    structure(city, f, lx, lz, 'headframe', range(rng, 20, 26), 2.2);
    // The winding engine house stands back from the headframe, in line with the ropes.
    put(city, f, lx - 20, lz, { kind: 'engineHouse', length: 12, depth: 10, height: 10, storeys: 2, roof: 'pitched', material: 'redBrick', tint: rng() });
  }
  const left = -f.length / 2 + 4;
  put(city, f, Math.min(right, left + 70) / 2 + left / 2 + 10, f.depth / 2 - 7, { kind: 'works', length: Math.max(20, Math.min(40, right - left - 20)), depth: 12, height: 12, storeys: 2, roof: 'pitched', material: 'sootyBrick', tint: rng() });
  chimney(rng, city, f, -f.length / 2 + 8, -f.depth / 2 + 8, false);
}

/** A waterworks pumping station: a tall, proud engine house, its boiler house and an ornamental chimney. */
function pumpingStation(rng: Rng, f: Frame, d: District, city: City): void {
  put(city, f, -6, 0, { kind: 'engineHouse', length: 22, depth: 15, height: 15, storeys: 3, roof: 'hipped', material: chance(rng, 0.5) ? 'redBrick' : d.stone, tint: rng() });
  put(city, f, 14, 0, { kind: 'works', length: 16, depth: 13, height: 7, storeys: 1, roof: 'pitched', material: 'sootyBrick', tint: rng() });
  const c = toWorld(f, f.angle, 14, -f.depth / 2 + 7);
  const height = range(rng, 40, 50);
  city.chimneys.push({ ...c, height, baseRadius: height * 0.06, topRadius: height * 0.035, smoking: chance(rng, 0.5) });
}

/**
 * The grid line out of the power station: pylons every 250 m or so, straight
 * out to the nearer edge of the town and on beyond it. The wayleave is kept
 * clear: whatever stood under the wires was never built.
 */
/** The power line's course, from the power station out across the town's edge, clear of the railway and canal. */
function planPowerLine(from: Vec2 & { radius: number }, centre: Vec2, b: Bounds, rail: PointField, canal: PointField): PowerLine | null {
  // Away from the centre, towards the nearer of north or south.
  const dz = from.z - centre.z >= 0 ? 1 : -1;
  const edge = dz > 0 ? b.maxZ + 400 : b.minZ - 400;
  const start = { x: from.x, z: from.z + dz * (from.radius + 30) };
  const heading = Math.atan2(edge - start.z, (from.x > centre.x ? 1 : -1) * Math.abs(edge - start.z) * 0.35);
  const total = Math.abs(edge - start.z) / Math.abs(Math.sin(heading));
  const pylons: PowerLine['pylons'] = [];
  for (let t = 0; t <= total; t += 240) {
    let p = { x: start.x + Math.cos(heading) * t, z: start.z + Math.sin(heading) * t };
    // Step along until clear of the railway and the canal.
    for (let k = 0; k < 10 && (rail.near(p.x, p.z, 14) || canal.near(p.x, p.z, 14)); k++) p = { x: p.x + Math.cos(heading) * 12, z: p.z + Math.sin(heading) * 12 };
    pylons.push({ ...p, angle: heading });
  }
  if (pylons.length < 2) return null;
  return { pylons, height: 30 };
}

/** Clear the power line's wayleave in what's built:: nothing tall within the swing of the wires, nothing at all at the pylons' feet. */
function clearWayleave(city: CityTile, line: PowerLine): void {
  const { pylons } = line;
  const near = (p: Vec2, reach: number) => {
    for (let i = 0; i < pylons.length - 1; i++) {
      const a = pylons[i]!;
      const c = pylons[i + 1]!;
      const ux = c.x - a.x;
      const uz = c.z - a.z;
      const len2 = ux * ux + uz * uz;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * ux + (p.z - a.z) * uz) / len2));
      if (Math.hypot(p.x - a.x - ux * t, p.z - a.z - uz * t) < reach) return true;
    }
    return false;
  };
  const footprint = (bl: Building) => Math.hypot(bl.length, bl.depth) / 2;
  city.buildings = city.buildings.filter((bl) => !near(bl, footprint(bl) + (bl.height > 14 ? 10 : 0)) && !pylons.some((p) => Math.hypot(p.x - bl.x, p.z - bl.z) < footprint(bl) + 8));
  city.chimneys = city.chimneys.filter((c) => !near(c, 14));
  const cleared = city.structures.filter((s) => s.kind !== 'coolingTower' && near(s, s.radius + 10));
  city.structures = city.structures.filter((s) => !cleared.includes(s));
  city.vents = city.vents.filter((v) => !cleared.some((s) => Math.hypot(s.x - v.x, s.z - v.z) < 1));
}

function centre(rng: Rng, f: Frame, d: District, city: City): void {
  // Round the block, plot by plot: warehouses palazzo-style, offices,
  // banks and a department store, each built when and how its owner chose.
  const depth = Math.min(16, f.depth / 2 - 1);
  if (depth < 8) {
    // Too shallow to build round: one range down the middle.
    put(city, f, 0, 0, { kind: 'warehouse', length: f.length - 2, depth: f.depth - 2, height: 20, storeys: 5, roof: 'flat', material: 'sootyBrick', tint: rng() });
    return;
  }
  const material = (): Material => weighted(rng, [[d.stone, 0.3], ['sootyBrick', 0.25], ['redBrick', 0.2], ['blondSandstone', 0.1], ['stone', 0.15]] as const);
  for (const side of [-1, 1]) {
    const list = plots(rng, f.length, 12, 30);
    list.forEach(([offset, len], i) => {
      const kind = weighted(rng, len > 24 ? ([['warehouse', 0.4], ['office', 0.2], ['store', 0.3], ['bank', 0.1]] as const) : ([['warehouse', 0.45], ['office', 0.35], ['bank', 0.2]] as const));
      const storeys = kind === 'bank' ? intRange(rng, 2, 3) : kind === 'store' ? intRange(rng, 4, 6) : kind === 'office' ? intRange(rng, 3, 6) : intRange(rng, 4, 7);
      const height = storeys * (kind === 'bank' ? 5 : kind === 'warehouse' ? 3.8 : 4);
      const corner = i === 0 || i === list.length - 1;
      const tower = corner && chance(rng, 0.25) ? { offset: (i === 0 ? -1 : 1) * (len / 2 - 3.5), size: 6.5, height: height + range(rng, 5, 10), spire: chance(rng, 0.5) } : undefined;
      put(city, f, offset, side * (f.depth / 2 - depth / 2), {
        kind,
        length: len - 0.3,
        depth: kind === 'bank' ? depth : depth - (chance(rng, 0.3) ? 2 : 0),
        height,
        storeys,
        roof: kind === 'bank' ? 'hipped' : weighted(rng, [['hipped', 0.4], ['flat', 0.4], ['pitched', 0.2]] as const),
        material: kind === 'bank' ? (d.stone === 'stone' ? 'stone' : 'blondSandstone') : material(),
        tint: rng(),
        tower,
      });
    });
    // The ends: offices, one or two.
    const span = f.depth - 2 * depth - 0.5;
    const pieces = span > 24 && chance(rng, 0.5) ? 2 : 1;
    for (let k = 0; k < pieces; k++) {
      const storeys = intRange(rng, 3, 5);
      put(city, f, side * (f.length / 2 - depth / 2), -span / 2 + (k + 0.5) * (span / pieces), {
        kind: 'office',
        length: span / pieces - 0.3,
        depth,
        height: storeys * 4,
        storeys,
        roof: chance(rng, 0.5) ? 'flat' : 'hipped',
        material: material(),
        tint: rng(),
        turn: true,
      });
    }
  }
}

function church(rng: Rng, f: Frame, d: District, city: City, rural = false): void {
  const length = Math.min(f.length - 20, 34);
  const depth = Math.min(f.depth - 8, 14);
  put(city, f, 0, 0, {
    kind: 'church',
    length,
    depth,
    height: 10,
    storeys: 1,
    roof: 'pitched',
    material: rural ? 'stone' : d.kind === 'tenements' ? d.stone : 'sootyBrick',
    ...(rural ? { wash: SOBER_WASHES[0] } : {}),
    tint: rng(),
    // (In the country, a low square tower oftener than a spire.)
    tower: { offset: -length / 2 + 3.5, size: Math.min(rural ? 5.5 : 7, depth), height: range(rng, 22, 28) * (rural ? 0.68 : 1), spire: chance(rng, rural ? 0.3 : 0.6) },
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

/**
 * Several towns as one: their contents together, each block's district
 * numbered among all the towns' districts.
 */
export function mergeCities(cities: City[]): City {
  if (cities.length === 1) return cities[0]!;
  const out: City = {
    seed: cities[0]!.seed,
    bounds: {
      minX: Math.min(...cities.map((c) => c.bounds.minX)),
      maxX: Math.max(...cities.map((c) => c.bounds.maxX)),
      minZ: Math.min(...cities.map((c) => c.bounds.minZ)),
      maxZ: Math.max(...cities.map((c) => c.bounds.maxZ)),
    },
    areas: cities.flatMap((c) => c.areas),
    districts: [],
    blocks: [],
    buildings: [],
    chimneys: [],
    gasholders: [],
    tanks: [],
    allotments: [],
    parks: [],
    canals: [],
    bridges: [],
    structures: [],
    powerLines: [],
    vents: [],
  };
  for (const c of cities) {
    const offset = out.districts.length;
    out.districts.push(...c.districts);
    out.blocks.push(...c.blocks.map((b) => ({ ...b, district: b.district + offset })));
    out.buildings.push(...c.buildings);
    out.chimneys.push(...c.chimneys);
    out.gasholders.push(...c.gasholders);
    out.tanks.push(...c.tanks);
    out.allotments.push(...c.allotments);
    out.parks.push(...c.parks);
    out.canals.push(...c.canals);
    out.bridges.push(...c.bridges);
    out.structures.push(...c.structures);
    out.powerLines.push(...c.powerLines);
    out.vents.push(...c.vents);
  }
  return out;
}
