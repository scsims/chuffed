import {
  BRANCH_ANGLE,
  BRANCH_DISTANT,
  BRANCH_HOME,
  curveOntoBranch,
  FACING_POINTS_LENGTH,
  FACING_STUB,
  JUNCTION_SIGNAL_OFFSETS,
  JUNCTION_TURNOUT,
  layFacingPoints,
  trailingToeAhead,
  type DoubleJunction,
  layYard,
  poseAlong,
  radToDeg,
  Track,
  TrackCursor,
  type InternalRoad,
  YARD_LENGTH_BEFORE_TOE,
  YARD_ROAD_SPACING,
  MARSHALLING_YARD,
  yardLengthBeforeToe,
  UP_SIGNAL_OFFSETS,
  YARD_TURNOUT,
  SMALL_YARD,
  yardGround,
  yardSignals,
  yardToWorld,
  type Direction,
  type EndRef,
  type Pose,
  type SegmentId,
  type LaidYard,
  type PointsId,
  type QuayJunction,
  type StationThroat,
  type SmallYard,
  type SwingBridgeLayout,
  type TrackPosition,
  type WaterColumn,
  type TerminusCrossovers,
  type Company,
} from '../sim';
import type { Building, City, Park, Vec2 } from './city';
import { planRacecourse, type Racecourse } from './racecourse';
import { branchTownBounds, townBounds } from './townBounds';
import { DOCK, dockToWorld, planDocks, type Docks } from './docks';
import { planCoast, Shore } from './coast';
import { besideWall, bySea, coastTownKinds, countrified, planSeaside, wallAt, type SeaFront } from './seaside';
import { FISH_QUAY, HARBOUR_SIDING, quayName, type FishQuay } from './fishQuay';
import { harbourToWorld, planHarbour, signedDistance, type Harbour } from './harbour';
import { deadEnd, place, placeId, roadOf, toBuffers, type Place } from './places';
import { OPENING, bridgeClearance, type Bridge } from './bridges';
import { CUTTING_HALF_WIDTH, LineFrame, planCountry, planHills, Terrain, type Cut, type Knoll } from './terrain';
import { planUpland } from './dale';
import { REGIONS, type Region, type RegionKind } from './regions';
import { chance, intRange, mulberry32, pick, range, type Rng } from './random';
import { planAshPlant, planSecondPit, planSteelPlant, planWorks, TIPPLER_ALONG, type WorksKind, type WorksSite } from './works';
import { planOutbuildings } from './outbuildings';
import { planStabling, type Stabling, type StablingSite } from './stabling';
import { planPrivateWorks, PRIVATE_WORKS_NAME, type PrivateWorks } from './yardKinds';
import { crossingGround, planLevelCrossing, type LevelCrossing } from './levelCrossings';

/**
 * The railway, laid out from a seed.
 *
 * A double-track main line runs from west to east in long straights and
 * easy curves: across the city from its terminus, out through open country
 * to a small town, and on across more country to a second large town,
 * some 30 km in all. Trains keep left: the Down line carries
 * eastbound trains on the north side, the Up line westbound trains on the
 * south. Along it stand:
 *
 * - goods yards, each beside the Down line on a level straight, joined to it
 *   by a trailing connection and worked by its own signal box;
 * - passenger stations with a platform for each line, some at street level
 *   and some up on brick viaducts, as the lines came into Manchester;
 * - the docks, low down on the south side, where a branch off the Up line
 *   fans out along the quays of a basin opening on to the river. The river
 *   keeps the railway company across the city, a little to the south;
 * - a double junction, where a branch leaves to the north: some ten
 *   kilometres across country of its own, by a village's station, to a town
 *   or a fishing port with a small terminus, where engines run round.
 *
 * Between them the line climbs and falls at up to 1 in 70 to change level. Each
 * running line is laid against its traffic, so every connection's toe comes
 * first and is trailing for trains running the right way.
 *
 * Chainage is distance along the centre line from the west end, metres.
 */

/** Between the running lines' centres, m. */
export const TRACK_SPACING = 3.6;
const HALF = TRACK_SPACING / 2;
/** Height of the lines carried on viaducts, m. */
export const VIADUCT_HEIGHT = 6.5;
/**
 * Metres along the centre line per metre of rise: 1 in 72, so that the line
 * on the inside of a curve (a little shorter) is no steeper than 1 in 70.
 */
const RAMP = 72;
/** The level at a summit, and the least run on the flat before the climb to it, m. */
const SUMMIT_LEVEL = 200;
const UPLAND_FOOT = 250;
/** A yard's straight: the yard alongside, then P5's toe, then room for its leg. */
/**
 * The crossover beyond each yard's junction: the toe of its Down end, metres
 * east of the yard connection's toe (clear of it, and with the Up end clear
 * of the Up starter); its diagonal; and the chainage from one toe to the
 * other. A turnout's leg runs `radius·sin α` along and `radius·(1 − cos α)`
 * across, α = length / radius.
 */
const CROSSOVER = (() => {
  const { radius, length } = YARD_TURNOUT;
  const alpha = length / radius;
  const diagonal = (TRACK_SPACING - 2 * radius * (1 - Math.cos(alpha))) / Math.sin(alpha);
  return { down: 45, diagonal, span: 2 * radius * Math.sin(alpha) + diagonal * Math.cos(alpha), discBeyond: 8, upDiscShort: 4, path: 2 * length + diagonal };
})();
/** The Down starter on the line's yards, m beyond the junction's toe: room for the longest goods between it and the crossover. */
const DOWN_STARTER_OUT = 260;
/** The level straight a yard stands on: up to its junction, and on past the crossover. */
const YARD_STRAIGHT = YARD_LENGTH_BEFORE_TOE + 70;
/** A marshalling yard's straight, likewise. */
const MARSHALLING_STRAIGHT = yardLengthBeforeToe(MARSHALLING_YARD) + 70;
const STATION_STRAIGHT = 260;
/** A large station's building on its front, m. */
const LARGE_STATION = { length: 64, depth: 16 };
export const PLATFORM_LENGTH = 180;
/** From a running line's centre to its platform's edge, and the platform's width, m. */
export const PLATFORM_EDGE = 1.55;
export const PLATFORM_WIDTH = 4.5;
/** Height of a platform above the rails' formation, m. */
export const PLATFORM_HEIGHT = 0.9;
/** A stopping train's front stands this far short of the platform's end, m. */
const STOP_SHORT = 6;
/** Chainage from each end of the line where trains come on, m. */
const START_IN = 25;
/** A junction's level straight, and P1's toe on it. */
const JUNCTION_STRAIGHT = 480;
const JUNCTION_TOE = 200;
/** Plain line before a junction, for its Down distant to stand clear of whatever's in rear, m. */
const JUNCTION_LINK = 900;
/**
 * The branch terminus, in metres on from the end of the branch's route:
 * the throat crossover's Up end, the platforms, the release crossover's Up
 * end, and the buffer stops. Platform 1 (on the Down road) takes arrivals,
 * Platform 2 (the Up road) departures; an engine runs round its train by
 * the two crossovers.
 */
const BRANCH_TERMINUS = { throat: 20, platformFrom: 90, platformTo: 240, release: 250, buffers: 340 } as const;

/**
 * What a goods yard is for, which shapes what's built in it and what traffic
 * it takes:
 * - `depot`: the city's goods depot beside the terminus, its goods made up
 *   and broken up there: a goods shed, coal staithes and a yard crane;
 * - `town`: a town's yard: a goods shed, and coal staithes for its merchants;
 * - `coal`: a coal yard, its cart road lined with merchants' staithes;
 * - `country`: a small town's yard: a cattle dock and pens, a lock-up goods
 *   shed, and a little coal.
 */
export type YardKind = 'depot' | 'town' | 'coal' | 'country' | 'marshalling';

export interface NetworkYard {
  name: string;
  kind: YardKind;
  layout: SmallYard;
  /** The works its private siding serves, in a town yard. */
  works?: PrivateWorks;
}

/** Every goods yard there is: the main line's, west to east, then the branch's. */
export const allYards = (network: Pick<Network, 'yards' | 'branches'>): NetworkYard[] => [...network.yards, ...network.branches.map((b) => b.yard)];

export interface NetworkJunction {
  /** 'Thornley Junction': the box's name too. */
  name: string;
  /** Chainage of P1's toe (on a branch, as its place's: the junction's it leaves the main at, and the distance on out). */
  chainage: number;
  /** The branch it's on, if it isn't on the main. */
  branch?: string;
  layout: DoubleJunction;
}

export interface NetworkBranch {
  /** Its terminus's name, which names the branch. */
  name: string;
  /** The junction it leaves the main at. */
  junction: string;
  /** The branch's centre line from the end of the junction's curves out to the buffer stops, every 5 m, with distance along it. */
  centreline: Array<Pose & { chainage: number }>;
  /** The terminus's crossovers, for an engine to run round its train: at its throat, and the release by the buffers. */
  crossovers: TerminusCrossovers;
  /** The terminus's two platforms, either side of its roads (from and to are metres along the branch). */
  terminus: Station;
  /** The stations on its way, a village round each, nearest the junction first (from and to as the terminus's). */
  stations: Station[];
  /** The goods yard on the edge of that town, off its Down line, and its points' toe, metres along the branch. */
  yard: NetworkYard & { toe: number };
  /** The town at its end (c0 and c1 are metres along the branch). */
  town: Town;
  /** The open country it crosses, metres along it, and the ground in it the villages stand on. */
  country: [number, number];
  /** The part of it that's over the hills. */
  upland: [number, number];
  /** Where its gradient changes, and what it is before and after there: the metres it climbs one in, going out (negative: falls), 0 on the level. */
  grades: Array<{ c: number; before: number; after: number }>;
  villages: VillageGround[];
  /** Where a train leaving the terminus stands: its rear in Platform 2, facing the way it runs. */
  start: TrackPosition;
}

/** A village's green, and the pitch on it if it has a team. */
export interface VillageGround extends Vec2 {
  r: number;
  pitch?: Park;
}

/**
 * A line across the country from the branch, just short of its terminus, to
 * the main by the last town: between the two towns without going by the
 * city. Its Down line runs from the branch to the main, and is the main's
 * Down from there.
 */
export interface CrossCountryLine {
  /** 'Hollinhill and Blackburn line'. */
  name: string;
  /** The junctions at its ends: off the branch, and on to the main. */
  junctions: { branch: string; main: string };
  /** How its trains are described to the junctions' signalmen. */
  description: string;
  /** Its centre line between the junctions' curves, every 5 m, with distance along it from the branch. */
  centreline: Array<Pose & { chainage: number }>;
  length: number;
  /** The stations on its way, a village round each (from and to are metres along it). */
  stations: Station[];
  country: [number, number];
  villages: VillageGround[];
  /** Where its rails lie by the junctions, every few metres: the ground there belongs to the lines it joins. */
  leads: Vec2[];
}

/** What a mineral branch serves. */
export type { WorksKind };
const WORKS_SUFFIX: Record<WorksKind, string> = { colliery: 'Colliery', powerStation: 'Power Station', brickworks: 'Brickworks', quarry: 'Quarry', steelworks: 'Steelworks' };

/**
 * A mineral branch: a single line from a single lead off the main, out
 * across the country to a works, worked as one engine in steam.
 */
export interface NetworkMineral {
  /** The works: 'Hollinwood Colliery'. */
  name: string;
  kind: WorksKind;
  /** The junction's box: 'Hollinwood Junction'. */
  junction: string;
  /** Chainage of P1's toe. */
  chainage: number;
  layout: DoubleJunction;
  /** How a train for the works is described to the junction's signalman: on the main till its own junction. */
  description: string;
  /** The branch's centre line from the lead out to the works's far end, every 5 m, with distance along it. */
  centreline: Array<Pose & { chainage: number }>;
  /** The works's frame: where the single line reaches it, heading on out; x along, z to the right. */
  works: Pose;
  /** The run-round loop's hand points: the near end's, Road 3's off Road 2, the far end's. */
  exchange: { west: string; road3: string; east: string };
  /** The branch's length, junction to works, m. */
  length: number;
  /** A power station's wagon tippler, on works siding 1: where a wagon's middle comes to be tipped. */
  tippler?: TrackPosition;
  /** A large works's own railway, beyond its sidings. */
  internal?: WorksRailway;
  /** A steelworks's two lines, either side of its sidings: the furnaces', and the mills'. */
  steelworks?: { iron: WorksRailway; steel: WorksRailway };
}

/** A large works's own railway: a line on from its sidings, with roads off it, all opening back the way it came. */
export interface WorksRailway {
  roads: InternalRoad[];
  /** How far out along the works's frame it all reaches, m. */
  length: number;
  /** Where its engine's kept, coaled and watered. */
  stabling?: Stabling;
}

export interface Station {
  name: string;
  /** Chainage of the platform ends. */
  from: number;
  to: number;
  height: number;
  /** Centre line poses along the platforms, every 5 m. */
  path: Pose[];
  /** Where a stopping train's front comes to rest on each line, facing the way it runs. */
  stops: { down: TrackPosition; up: TrackPosition };
  /**
   * A through town's main station: its platforms under an overall roof, a
   * grand building on its front, and the expresses call.
   */
  large?: boolean;
}

/**
 * The terminus at the west end of the line, and its engine shed. Everything
 * is placed in the terminus's own frame: x is chainage (0 at the buffer
 * stops, increasing east along the line), z the offset to the right of the
 * centre line looking east (negative to the north).
 */
export interface Terminus {
  name: string;
  /** The centre line at the buffer stops, heading east. */
  origin: Pose;
  /** Offsets of the station's roads from the centre line, m. */
  roads: { down: number; up: number; bay: number; siding: number };
  /** Platforms: from z0 to z1 across, from x0 to x1 along. */
  platforms: Array<{ z0: number; z1: number; x0: number; x1: number }>;
  /** The trainshed: a single arched span between side walls. */
  shed: { x0: number; x1: number; z0: number; z1: number; springing: number; rise: number };
  /** The headhouse across the end of the station, beyond the concourse. */
  headhouse: { x0: number; x1: number };
  /** Where an Up train's front comes to rest at the end of its run. */
  stop: TrackPosition;
  /** The bay road beside the island platform, and the carriage siding beyond it. */
  bay: SegmentId;
  siding: SegmentId;
  /** Where coaches are put away for the day, by the sea. */
  throat?: StationThroat;
  engineShed: {
    /** Offsets of the shed's three roads, m. */
    roads: number[];
    /** The shed building, along the line. */
    x0: number;
    x1: number;
    /** The coaling stage, beside the first road. */
    coal: { x0: number; x1: number; z0: number; z1: number };
  };
}

export interface Network {
  seed: number;
  region: RegionKind;
  /** Whose engines and coaches work it: the LMS's, if not said. */
  company?: Company;
  track: Track;
  /** The hills north of the line, and its cuttings and tunnels through them. */
  terrain: Terrain;
  yards: NetworkYard[];
  /** Where branches leave the main, each with its box. */
  junctions: NetworkJunction[];
  branches: NetworkBranch[];
  /** The line across the country from the branch to the main by the last town, if there's a way for one. */
  crossCountry?: CrossCountryLine;
  /** The mineral branches, west to east, each with its junction's box. */
  minerals: NetworkMineral[];
  stations: Station[];
  terminus: Terminus;
  /** The city's docks, off the river along the line. Not every region has them; without them there's no river along it either. */
  docks?: Docks;
  /** On some seeds, the branch runs out to a fishing harbour on the coast. */
  harbour?: Harbour;
  /** The coast along the line, in a region by the sea. */
  shore?: Shore;
  /** The fishing ports' sidings down to their quays. */
  fishQuays?: FishQuay[];
  /** A river across the open country, and the bridge carrying the line over it. */
  river?: RiverCrossing;
  /** Road bridges over the river. */
  bridges: Bridge[];
  /** A level crossing short of each goods yard, west to east, the branch's last: the road its carts come by. */
  levelCrossings: LevelCrossing[];
  /** Water columns at the terminus platform ends, the shed and each yard's headshunt. */
  waterColumns: WaterColumn[];
  /** The tank that feeds the shed's column, on a brick tower: its centre and footprint, m. */
  waterTower: { x: number; y: number; z: number; heading: number; length: number; width: number; height: number };
  /** Ground to keep the city off besides the track itself: the terminus and its headhouse, the docks, the river. */
  reserved: Array<{ x: number; z: number }>;
  /** The racecourse, if there's level ground for one. */
  racecourse?: Racecourse;
  /** The villages' football pitches, on their greens. */
  pitches: Park[];
  /** Where trains start their run on each line: the rear of the train, facing the way it runs. */
  starts: { down: TrackPosition; up: TrackPosition };
  /** Poses along the centre line between the running lines every 5 m, at formation height, with chainage. */
  centreline: Array<Pose & { chainage: number }>;
  length: number;
  /** Station buildings, and the works's at the end of the mineral branches, for the city to draw. */
  buildings: Building[];
  /** The works's structures, chimneys, steam and grid lines, for the city to draw with its own. */
  industry: Pick<City, 'structures' | 'chimneys' | 'vents' | 'powerLines'>;
  /** Everywhere a train can be booked to, west to east: see `places.ts`. */
  places: Place[];
  /** The towns the line runs through, west to east, and the open country between them, chainage. */
  towns: Town[];
  country: Array<[number, number]>;
}

/** A railway that has docks. */
export type WithDocks = Network & { docks: Docks };
export const hasDocks = (n: Network): n is WithDocks => n.docks !== undefined;

/** From the buffers of the docks' headshunt to their engine's tank filler, as she stands there (8 m short of them, as `toBuffers`), m. */
const DOCK_FILLER = 13.9;

interface Piece {
  c0: number;
  length: number;
  /** Signed: positive turns right. */
  curvature: number;
  start: Pose;
}

interface Section extends Piece {
  h0: number;
  h1: number;
}

type Feature =
  | { kind: 'yard'; c0: number; toe: number; name: string; marshalling?: boolean }
  | { kind: 'station'; c0: number; height: number; name: string }
  | { kind: 'docks'; c0: number; name: string }
  | { kind: 'junction'; c0: number; toe: number; name: string };

/**
 * What a town is: the city with its terminus; a market town, a small place
 * with a station and a country yard; a through town, a large town on the
 * main line; or a mill town or a steel town, mostly works and the houses of
 * those who worked in them. By the sea, a resort or a fishing port.
 */
export type TownKind = 'city' | 'market' | 'through' | 'mill' | 'steel' | 'resort' | 'port';

/** A town along the line: the stretch of it between open country, chainage. */
export interface Town {
  name: string;
  size: 'large' | 'small';
  c0: number;
  c1: number;
  /** Chosen for each seed when the line is laid. */
  kind?: TownKind;
}

/**
 * Each town's kind, from a stream of its own: the first is the city; a small
 * town is a market town, a mill town or a steel town; a large one a through
 * town, a mill town or a steel town.
 */
export function chooseTownKinds(seed: number, towns: Town[]): void {
  const rng = mulberry32((seed ^ 0x70a1c3) >>> 0);
  towns.forEach((t, i) => {
    const r = rng();
    t.kind = i === 0 ? 'city' : t.size === 'small' ? (r < 0.4 ? 'market' : r < 0.72 ? 'mill' : 'steel') : r < 0.45 ? 'through' : r < 0.75 ? 'mill' : 'steel';
  });
}

export interface Plan {
  pieces: Piece[];
  length: number;
  profile: Array<{ c: number; h: number }>;
  features: Feature[];
  /** The towns along the route, in order, and the open country between them (from, to). */
  towns: Town[];
  country: Array<[number, number]>;
  /** The terminus at the start of the route, if it has one. */
  terminus?: string;
}

export type FeatureKind = Feature['kind'];
/** Open country, this many metres of it, and then a town of this size. */
export interface CountrySpec {
  country: number;
  /** How high the line climbs to a summit half way across it, m; none if it keeps to the valley floor. */
  summit?: number;
  town: Town['size'];
  /** It's a mill town, away from the sea, named as they are. */
  mills?: true;
}

/** What a route is to be: where it starts and (perhaps) ends, and what lies along it. */
export interface RouteSpec {
  /** Where the route starts, heading along it. */
  start: Pose;
  /**
   * Where it ends, heading the way it arrives. Without one the route runs
   * on out past its last feature and is centred on the origin: the line
   * across the city.
   */
  end?: Pose;
  /** A terminus and its engine shed at the start. */
  terminus: boolean;
  /** All on the level, with no station up on a viaduct. */
  level?: boolean;
  /** Along the route, in order; open country between towns. */
  /** A marshalling yard is laid as a yard, larger. */
  features: Array<FeatureKind | 'marshalling' | CountrySpec>;
  /** With an end: the least run on to it after the last feature, m. */
  outro?: number;
  /** Place names already taken (and their initials), shared between routes so all differ. */
  used?: Set<string>;
}

/** Radius of the curves that bring a route round on to its end pose, m. */
const FINISH_RADIUS = 1000;

/**
 * The terminus's layout, in chainage from the buffer stops and offsets from
 * the centre line (negative north). The Down main runs to the buffers past
 * an island platform, with the bay road on the island's other face and a
 * carriage siding beyond; the Up main arrives at the wide south platform.
 * The engine shed's roads leave the Up main further out, to the south.
 */
const TERMINUS = {
  straight: 820,
  /** Toe of the points into the bay road and siding, on the Down main. */
  throat: 300,
  bay: -HALF - 9.1,
  siding: -HALF - 13.6,
  platformFrom: -2,
  platformTo: 175,
  shed: { x0: -14, x1: 150, z0: -19.5, z1: 13.2, springing: 9, rise: 8.5 },
  headhouse: { x0: -32, x1: -14 },
  /** Toe of the shed's points, on the Up main; its roads; its building; the coal stage. */
  shedToe: 420,
  shedRoads: [HALF + 12, HALF + 16.5, HALF + 21],
  shedX: [690, 762] as const,
  coal: { x0: 588, x1: 614, z0: 6, z1: 10.6 },
} as const;
/**
 * By the sea, where trains stand all day for their passengers to come back:
 * a crossover from the Up main to the Down beyond the throat, and carriage
 * roads off the Down to the north, joined again at their far end, with a
 * headshunt beyond for an engine to run round. (Chainages of the points'
 * toes, and the roads' offsets from the Down main.)
 *
 *     ═ bay ══P1═╗                    ╔═Q══ Carriage road 1 ══╗
 *     ═ Down ════╩═══════X═══════C════╝  ╚═ Carriage road 2 ══╩R══ headshunt
 *     ═ Up ══════════X══════P3═══════════════════════
 *                            ╚══ shed roads
 */
const CARRIAGES = {
  crossover: 361,
  toe: 366,
  roads: [5.2, 9.7],
  far: 776,
  end: 814,
  /** The Up home and its distant, and the Down starter off the platform's end. */
  signals: { upHome: 470, upDistant: 1150, downStarter: 262 },
  /** The box, on the south side by the throat. */
  box: { x: 338, z: 8 },
} as const;
const TERMINUS_SUFFIX = ['Central', 'Exchange', 'Low Level', 'Victoria'];

const geometry = (start: Pose, length: number, curvature: number) => ({
  start,
  shape: curvature === 0 ? ({ kind: 'straight', length } as const) : ({ kind: 'arc', length, curvature } as const),
  grade: 0,
});
const rightOf = (heading: number) => ({ x: -Math.sin(heading), z: Math.cos(heading) });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The railway for a seed in a region. The mill region's always has docks. */
export function generateNetwork(seed: number, kind?: 'mill'): Network & { docks: Docks };
export function generateNetwork(seed: number, kind: RegionKind | Region): Network;
export function generateNetwork(seed: number, kind: RegionKind | Region = 'mill'): Network {
  const region = typeof kind === 'string' ? REGIONS[kind] : kind;
  // A stream of its own, so the railway and the city don't share one.
  const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const names = () => (region.coast ? new CoastNames() : new Set<string>());
  const used = names();
  const plan = planLine(rng, used, region);
  try {
    return layNetwork(seed, region, rng, plan, used);
  } catch (e) {
    if (!(e instanceof NoWayAcross)) throw e;
    // Nowhere for the line across the country: the same railway without it.
    const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
    const used = names();
    return layNetwork(seed, region, rng, planLine(rng, used, region), used, false);
  }
}

/** How a train for the line across the country is described: on the main at any other junction. */
const CROSS_COUNTRY = 'main:cross-country';

/**
 * Lay the railway planned for a line with a terminus at its start: both
 * running lines, the terminus and shed, each yard, station and the docks,
 * with their signals, water and buildings, and the ground about them.
 */
function layNetwork(seed: number, region: Region, rng: Rng, plan: Plan, used: Set<string>, across = true): Network {
  const terminusName = plan.terminus;
  if (!terminusName) throw new Error('The line needs a terminus at its start');
  // The open country's lie, known before the line's laid: the mineral branches are sited where they'll cut least into it.
  const coast = region.coast ? planCoast(plan.country, mulberry32((seed ^ 0xc0a57) >>> 0), plan.towns.at(-1)!.kind === 'mill') : null;
  const country = coast?.country ?? planCountry(plan.country, mulberry32(seed ^ 0xc0a7));
  const level = [...plan.profile];
  const named = [...used];
  // The line's levels with a river across the country, raised to bridge it, and the mineral branches sited clear of it.
  const survey = (plans: () => CrossingPlan | null) => {
    plan.profile = [...level];
    used.clear();
    for (const name of named) used.add(name);
    const riverCrossing = plans();
    const heightAt = profileFunction(plan.profile);
    const centreline: Network['centreline'] = [];
    for (let c = 0; c <= plan.length; c += 5) centreline.push({ ...centreAt(plan.pieces, c), y: heightAt(c), chainage: c });
    const frame = new LineFrame(centreline);
    const mineralSites = planMinerals(plan, new Terrain([], frame, country), mulberry32((seed ^ 0x6d1e7a) >>> 0), used, riverCrossing, coast ? COAST_WORKS : MILL_WORKS, coast?.inland);
    // And a steelworks besides, where there's room: named from a stream of its own, so that the rest are as they were.
    const steel = coast ? null : planSteelworks(plan, frame, new Terrain([], frame, country), mineralSites, riverCrossing);
    if (steel) {
      const base = placeName(mulberry32((seed ^ 0x57ee1) >>> 0), used);
      mineralSites.push({ ...steel, base, name: `${base} ${WORKS_SUFFIX.steelworks}` });
      mineralSites.sort((a, b) => a.toe - b.toe);
    }
    return { riverCrossing, heightAt, centreline, frame, mineralSites, ground: new Terrain([], frame, country) };
  };
  // Rarely, the river's a wide estuary, and the bridge a great one; but neither crowds out the mineral branches.
  const greatRng = mulberry32((seed ^ 0x3a5f0c) >>> 0);
  const ordinary = () => planCrossing(plan, mulberry32((seed ^ 0x7e1d9a) >>> 0), CROSSING);
  // (A river across the country runs down into the one along the line: without that, it has nowhere to go.)
  let surveyed = !plan.features.some((f) => f.kind === 'docks') ? survey(() => null) : survey(greatRng() < GREAT_CROSSING.chance ? () => planCrossing(plan, greatRng, GREAT_CROSSING) ?? ordinary() : ordinary);
  if (surveyed.mineralSites.length < 2 && surveyed.riverCrossing?.great) surveyed = survey(ordinary);
  if (surveyed.mineralSites.length < 2 && surveyed.riverCrossing) surveyed = survey(() => null);
  const { riverCrossing, heightAt, centreline, frame, mineralSites, ground } = surveyed;
  const sections = splitAtGrades(plan);
  const track = new Track();

  // The Down line, laid from the east, with each yard's junction on the way.
  const laid: Array<{ name: string; yard: ReturnType<typeof layYard>['yard'] }> = [];
  const yards = plan.features.filter((f): f is Extract<Feature, { kind: 'yard' }> => f.kind === 'yard');
  if (coast) coastTownKinds(seed, plan.towns, (t) => yards.some((y) => !y.marshalling && y.toe >= t.c0 && y.toe <= t.c1));
  else chooseTownKinds(seed, plan.towns);
  // Each yard's kind, by its town, west to east: the city's first is its depot; a small town's is a country yard;
  // the rest are coal yards and town yards, one of each in a large town with two. A town yard has a works's siding.
  const yardKinds = new Map<string, YardKind>();
  {
    const kindRng = mulberry32(seed ^ 0x7a2d);
    const townOf = (c: number) => plan.towns.find((t) => c >= t.c0 && c <= (t.c1 || Infinity));
    yards.forEach((f, i) => {
      if (f.marshalling) {
        yardKinds.set(f.name, 'marshalling');
        return;
      }
      const town = townOf(f.toe);
      const earlier = yards.slice(1, i).find((o) => townOf(o.toe) === town && !o.marshalling);
      // A mill or steel town's first yard serves its works; a market town's is a country yard.
      const works = town?.kind === 'mill' || town?.kind === 'steel';
      let kind: YardKind;
      if (i === 0) kind = 'depot';
      else if (town?.kind === 'market' || (bySea(town?.kind) && town?.size === 'small')) kind = 'country';
      else if (earlier) kind = yardKinds.get(earlier.name) === 'coal' ? 'town' : 'coal';
      else if (works) kind = 'town';
      else kind = kindRng() < 0.5 ? 'coal' : 'town';
      yardKinds.set(f.name, kind);
    });
  }
  const worksRng = mulberry32(seed ^ 0x3b17);
  const hooks: Hook[] = yards.map((y) => ({
    c: y.toe,
    consumed: YARD_TURNOUT.length,
    lay: (cursor) => {
      const r = layYard(cursor, { prefix: `${initials(y.name)} `, boxOffset: TRACK_SPACING + 7, works: yardKinds.get(y.name) === 'town', ...(y.marshalling ? { size: MARSHALLING_YARD } : {}) });
      laid.push({ name: y.name, yard: r.yard });
      return r.main;
    },
  }));
  // Beyond each yard's junction, a trailing crossover from the Down main to
  // the Up: an engine out of the yard draws forward past it and sets back on
  // to the Up, to go west. The Down end is laid here, its diagonal left open
  // for the Up end to join when the Up main is laid.
  const crossovers = yards.map((y) => yardCrossover(y));
  hooks.push(...crossovers.map((x) => x.down));
  // The terminus's frame: the centre line at the buffers, heading east.
  const origin: Pose = { ...centreAt(plan.pieces, 0), y: 0 };
  const along = (p: Pose) => (p.x - origin.x) * Math.cos(origin.heading) + (p.z - origin.z) * Math.sin(origin.heading);
  // Initials from the place's own name, before "Central" or the like.
  const prefix = `${initials(terminusName.split(' ')[0]!)} `;
  const { radius, length: legLength } = YARD_TURNOUT;
  const crossing = radToDeg(legLength / radius);
  /** From a turnout's toe: the diverging leg, a diagonal and a curve back, `offset` metres over; hand 'right' turns right. */
  const crossOver = (cursor: TrackCursor, offset: number, hand: 'left' | 'right', name: string) => {
    const diagonal = (offset - 2 * radius * (1 - Math.cos(legLength / radius))) / Math.sin(legLength / radius);
    return cursor.straight(diagonal, { name }).curve(radius, hand === 'right' ? -crossing : crossing, { name });
  };
  let bay = -1;
  let siding = -1;
  /** The carriage roads' points: the crossover's two ends, the way in, the fan and the far end. */
  const throatPoints = { down: `${prefix}P6`, up: `${prefix}P7`, toe: `${prefix}P8`, fan: `${prefix}P9`, far: `${prefix}P10` };
  let carriageRoads = null as SegmentId[] | null;
  const throatCrossover = coast ? crossoverHooks(throatPoints, CARRIAGES.crossover) : null;
  if (throatCrossover) hooks.push(throatCrossover.down, {
    c: CARRIAGES.toe + legLength,
    consumed: legLength + FACING_STUB,
    lay: (cursor) => {
      const turnout = { hand: 'left' as const, ...YARD_TURNOUT };
      const into = layFacingPoints(cursor, throatPoints.toe, turnout, 'Down main');
      const [z1, z2] = CARRIAGES.roads;
      const fan = crossOver(into.leg, z1, 'left', 'Carriage road').straight(4, { name: 'Carriage road' }).points(throatPoints.fan, turnout);
      const two = crossOver(fan.reverse, z2 - z1, 'left', 'Carriage road 2');
      const long = two.straight(CARRIAGES.far - legLength - along(two.pose), { name: 'Carriage road 2' });
      const far = layFacingPoints(long, throatPoints.far, turnout, 'Carriage headshunt');
      const shunt = far.line.straight(CARRIAGES.end - along(far.line.pose), { name: 'Carriage headshunt' });
      const back = crossOver(far.leg, z2 - z1, 'left', 'Carriage road 1 far end');
      const one = fan.normal.straight(along(back.pose) - along(fan.normal.pose), { name: 'Carriage road 1' });
      track.connect(one.openEnd!, back.openEnd!);
      carriageRoads = [one.openEnd!.seg, long.openEnd!.seg, shunt.openEnd!.seg];
      return into.line;
    },
  });
  hooks.push({
    c: TERMINUS.throat,
    consumed: legLength,
    // Laid westwards: the bay road and siding turn off to the right (north).
    lay: (cursor) => {
      const p = cursor.points(`${prefix}P1`, { hand: 'right', ...YARD_TURNOUT });
      const a = crossOver(p.reverse, -HALF - TERMINUS.bay, 'right', 'Bay road');
      const q = a.straight(4, { name: 'Bay road' }).points(`${prefix}P2`, { hand: 'right', ...YARD_TURNOUT });
      const b = crossOver(q.reverse, TERMINUS.bay - TERMINUS.siding, 'right', 'Carriage siding');
      siding = b.straight(along(b.pose), { name: 'Carriage siding' }).openEnd!.seg;
      bay = q.normal.straight(along(q.normal.pose), { name: 'Bay road' }).openEnd!.seg;
      return p.normal;
    },
  });
  const shedHooks: Hook[] = [
    ...crossovers.map((x) => x.up),
    ...(throatCrossover ? [throatCrossover.up] : []),
    {
      c: TERMINUS.shedToe,
      consumed: legLength,
      // Laid eastwards: the shed roads turn off to the right (south).
      lay: (cursor) => {
        const [r1, r2, r3] = TERMINUS.shedRoads;
        const p = cursor.points(`${prefix}P3`, { hand: 'right', ...YARD_TURNOUT });
        const road1 = crossOver(p.reverse, r1 - HALF, 'right', 'Shed road 1').straight(10, { name: 'Shed road 1' });
        const toEnd = (c: TrackCursor, name: string) => c.straight(TERMINUS.shedX[1] + 3 - along(c.pose), { name });
        const q = road1.points(`${prefix}P4`, { hand: 'right', ...YARD_TURNOUT });
        toEnd(crossOver(q.reverse, r3 - r1, 'right', 'Shed road 3'), 'Shed road 3');
        const s = q.normal.straight(40 - legLength, { name: 'Shed road 1' }).points(`${prefix}P5`, { hand: 'right', ...YARD_TURNOUT });
        toEnd(crossOver(s.reverse, r2 - r1, 'right', 'Shed road 2'), 'Shed road 2');
        toEnd(s.normal, 'Shed road 1');
        return p.normal;
      },
    },
  ];
  // The dock branch: off the Up main to the south, a trailing connection for Up trains.
  const dockFeature = plan.features.find((f): f is Extract<Feature, { kind: 'docks' }> => f.kind === 'docks');
  // (These are for the docks only: without any, nothing uses them.)
  const dockOrigin: Pose = { ...centreAt(plan.pieces, dockFeature?.c0 ?? 0), y: 0 };
  const dockAlong = (p: Pose) => (p.x - dockOrigin.x) * Math.cos(dockOrigin.heading) + (p.z - dockOrigin.z) * Math.sin(dockOrigin.heading);
  const dockPrefix = dockFeature ? `${initials(dockFeature.name)} ` : '';
  let basinX0 = 0;
  const quays = { north: -1, warehouse: -1, south: -1, headshunt: -1 };
  /** The dock branch's first segment off the main. */
  let dockBranch = -1;
  /**
   * From a turnout's diverging leg (or a plain straight, `fromLeg` false): on
   * round a curve to `angle`°, along a diagonal and back, ending `offset`
   * metres over from the line the toe was on, heading the same way.
   */
  const swing = (cursor: TrackCursor, offset: number, hand: 'left' | 'right', name: string, angle: number, fromLeg = true) => {
    const a0 = fromLeg ? legLength / radius : 0;
    const a = (angle * Math.PI) / 180;
    const R = DOCK.curveRadius;
    const legLateral = fromLeg ? radius * (1 - Math.cos(a0)) : 0;
    const diagonal = (offset - legLateral - R * (Math.cos(a0) - Math.cos(a)) - R * (1 - Math.cos(a))) / Math.sin(a);
    if (diagonal < 0) throw new Error(`${name}: too steep a swing for ${offset} m`);
    const turn = hand === 'right' ? 1 : -1;
    return cursor
      .curve(R, turn * (angle - radToDeg(a0)), { name })
      .straight(diagonal, { name })
      .curve(R, -turn * angle, { name });
  };
  if (dockFeature) shedHooks.push({
    c: dockFeature.c0 + DOCK.toe,
    consumed: legLength,
    lay: (cursor) => {
      const p = cursor.points(`${dockPrefix}P1`, { hand: 'right', ...YARD_TURNOUT });
      dockBranch = track.segments.length;
      const line = swing(p.reverse, DOCK.roads.line - HALF, 'right', 'Dock branch', 30).straight(15, { name: 'Dock branch' });
      // The fan: the north quay off to the left, the south quay to the right, a headshunt between.
      const a = line.points(`${dockPrefix}P2`, { hand: 'left', ...YARD_TURNOUT });
      const north = swing(a.reverse, DOCK.roads.line - DOCK.roads.north, 'left', 'North quay', 20);
      const b = a.normal.straight(10, { name: 'Dock headshunt' }).points(`${dockPrefix}P3`, { hand: 'right', ...YARD_TURNOUT });
      const south = swing(b.reverse, DOCK.roads.south - DOCK.roads.line, 'right', 'South quay', 20);
      basinX0 = Math.max(dockAlong(north.pose), dockAlong(south.pose)) + 6;
      const basinX1 = basinX0 + DOCK.basinLength;
      quays.headshunt = b.normal.straight(basinX0 - 5 - dockAlong(b.normal.pose), { name: 'Dock headshunt' }).openEnd!.seg;
      // The warehouse siding behind the north quay road.
      const q = north.straight(10, { name: 'North quay' }).points(`${dockPrefix}P4`, { hand: 'left', ...YARD_TURNOUT });
      const w = crossOver(q.reverse, DOCK.roads.north - DOCK.roads.warehouse, 'left', 'Warehouse siding');
      quays.warehouse = w.straight(basinX1 - 6 - dockAlong(w.pose), { name: 'Warehouse siding' }).openEnd!.seg;
      quays.north = q.normal.straight(basinX1 - 4 - dockAlong(q.normal.pose), { name: 'North quay' }).openEnd!.seg;
      quays.south = south.straight(basinX1 - DOCK.channelWidth - DOCK.corner - 2 - dockAlong(south.pose), { name: 'South quay' }).openEnd!.seg;
      return p.normal;
    },
  });
  // The junction: P1 facing on the Down main, laid from beyond it; P2 trailing on the Up.
  // Both branch lines turn off to the left (north) and on round to the branch's angle.
  const junction = plan.features.find((f): f is Extract<Feature, { kind: 'junction' }> => f.kind === 'junction');
  const legs: { down?: TrackCursor; up?: TrackCursor } = {};
  if (junction) {
    const pre = `${initials(junction.name)} `;
    hooks.push({
      c: junction.toe + JUNCTION_TURNOUT.length,
      consumed: FACING_POINTS_LENGTH,
      lay: (cursor) => {
        const r = layFacingPoints(cursor, `${pre}P1`, { hand: 'left', ...JUNCTION_TURNOUT }, 'Down main');
        legs.down = curveOntoBranch(r.leg, 'left', 'Branch Down');
        return r.line;
      },
    });
    shedHooks.push({
      c: junction.toe + trailingToeAhead(TRACK_SPACING),
      consumed: JUNCTION_TURNOUT.length,
      lay: (cursor) => {
        const p = cursor.points(`${pre}P2`, { hand: 'left', ...JUNCTION_TURNOUT });
        legs.up = curveOntoBranch(p.reverse, 'left', 'Branch Up');
        return p.normal;
      },
    });
  }
  // Each mineral branch's single lead: P1 and P2 as at a double junction, the branch's two lines brought together beyond.
  const mineralLegs = mineralSites.map(() => ({}) as { down?: TrackCursor; up?: TrackCursor });
  mineralSites.forEach((m, i) => {
    const pre = `${initials(m.base)} `;
    const legName = `${m.name} branch`;
    hooks.push({
      c: m.toe + JUNCTION_TURNOUT.length,
      consumed: FACING_POINTS_LENGTH,
      lay: (cursor) => {
        const r = layFacingPoints(cursor, `${pre}P1`, { hand: 'left', ...JUNCTION_TURNOUT }, 'Down main');
        mineralLegs[i]!.down = curveOntoBranch(r.leg, 'left', legName);
        return r.line;
      },
    });
    shedHooks.push({
      c: m.toe + trailingToeAhead(TRACK_SPACING),
      consumed: JUNCTION_TURNOUT.length,
      lay: (cursor) => {
        const p = cursor.points(`${pre}P2`, { hand: 'left', ...JUNCTION_TURNOUT });
        mineralLegs[i]!.up = curveOntoBranch(p.reverse, 'left', legName);
        return p.normal;
      },
    });
  });
  // The junction with the line across the country, by the last town: the same turned about, and its mirror image. Its
  // facing points are on the Up main, its trailing ones on the Down, and its lines turn off to the north-west.
  const crossSite = across ? planCrossSite(plan) : null;
  const crossLegs: { down?: TrackCursor; up?: TrackCursor } = {};
  const crossJunction = crossSite === null ? '' : placeName(mulberry32((seed ^ 0x5e2b97) >>> 0), used);
  if (crossSite !== null) {
    const pre = `${initials(crossJunction)} `;
    const toe = crossSite - trailingToeAhead(TRACK_SPACING);
    shedHooks.push({
      c: toe - JUNCTION_TURNOUT.length,
      consumed: FACING_POINTS_LENGTH,
      lay: (cursor) => {
        const r = layFacingPoints(cursor, `${pre}P1`, { hand: 'right', ...JUNCTION_TURNOUT }, 'Up main');
        crossLegs.up = curveOntoBranch(r.leg, 'right', 'Branch Up');
        return r.line;
      },
    });
    hooks.push({
      c: crossSite,
      consumed: JUNCTION_TURNOUT.length,
      lay: (cursor) => {
        const p = cursor.points(`${pre}P2`, { hand: 'right', ...JUNCTION_TURNOUT });
        crossLegs.down = curveOntoBranch(p.reverse, 'right', 'Branch Down');
        return p.normal;
      },
    });
  }
  // The towns' main stations, and the ports' quays, a little along from them.
  const stationsAt = plan.features.flatMap((g) => (g.kind === 'station' ? [g.c0 + (STATION_STRAIGHT - PLATFORM_LENGTH) / 2] : []));
  const centres = plan.towns.map((t, k) => (k === 0 ? 180 : (stationsAt.find((from) => from >= t.c0 && from <= t.c1) ?? t.c0) + 100));
  const quayRng = mulberry32((seed ^ 0x40a7b0) >>> 0);
  const harbours = new Map(plan.towns.flatMap((t, k): Array<[Town, number]> => (t.kind === 'port' ? [[t, clamp(centres[k]! + range(quayRng, -80, 160), k === 0 ? 200 : t.c0 + 60, t.c1 - 60)]] : [])));
  // Each port's quay siding: its points facing on the Up main, and a crossover to the Down. (The rest's laid once the coast is.)
  const quaySidings: Array<{ town: Town; toe: number; points: PointsId; crossover: { down: PointsId; up: PointsId }; leg?: TrackCursor }> = [];
  for (const [town, quay] of harbours) {
    const toe = quaySidingToe(plan, quay, [...mineralSites.map((m) => m.toe), ...(crossSite === null ? [] : [crossSite])]);
    if (toe === null) continue;
    const pre = `${initials(town.name)} Q`;
    const siding: (typeof quaySidings)[number] = { town, toe, points: `${pre}1`, crossover: { down: `${pre}3`, up: `${pre}2` } };
    quaySidings.push(siding);
    const x = crossoverHooks(siding.crossover, toe + FISH_QUAY.crossover + CROSSOVER.span);
    hooks.push(x.down);
    shedHooks.push(x.up, {
      c: toe - JUNCTION_TURNOUT.length,
      consumed: FACING_POINTS_LENGTH,
      lay: (cursor) => {
        const p = layFacingPoints(cursor, siding.points, { hand: 'left', ...JUNCTION_TURNOUT }, 'Up main');
        siding.leg = p.leg;
        return p.line;
      },
    });
  }
  const down = layLine(track, sections, -HALF, 'Down main', 'backward', hooks).at;
  const up = layLine(track, sections, HALF, 'Up main', 'forward', shedHooks).at;

  const crossingRiver = riverCrossing && riverCourse(centreline, riverCrossing, mulberry32((seed ^ 0x21f3) >>> 0), dockFeature?.c0 ?? 0);

  // The branch and its junction's signals.
  const junctions: NetworkJunction[] = [];
  const branches: NetworkBranch[] = [];
  const branchPlaces: Place[] = [];
  const branchBuildings: Building[] = [];
  const branchReserved: Vec2[] = [];
  const branchWater: WaterColumn[] = [];
  let branchLaid: ReturnType<typeof layBranch> | null = null;
  if (junction) {
    const name = `${junction.name} Junction`;
    const upCurve = legs.up!.openEnd!.seg;
    // The two lines come out parallel, but one a little ahead of the other: bring the other up abreast.
    const h = legs.down!.pose.heading;
    const lag = (legs.up!.pose.x - legs.down!.pose.x) * Math.cos(h) + (legs.up!.pose.z - legs.down!.pose.z) * Math.sin(h);
    if (lag < 0) legs.up = legs.up!.straight(-lag, { name: 'Branch Up' });
    else if (lag > 0) legs.down = legs.down!.straight(lag, { name: 'Branch Down' });
    const branch = layBranch(track, mulberry32((seed ^ 0x2545f491) >>> 0), used, { down: legs.down!, up: legs.up! }, centreline, plan.country, crossingRiver && [...crossingRiver.west, ...[...crossingRiver.east].reverse()], name);
    branchLaid = branch;
    const curveLength = track.segment(upCurve).length + JUNCTION_TURNOUT.length;
    /** A spot on plain line near chainage c, clear of any points. */
    const plain = (line: typeof down, c: number, facing: Direction) => {
      for (const d of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100]) {
        try {
          return line(c + d, facing);
        } catch {
          // Points there: try a little further.
        }
      }
      throw new Error(`${name}: no plain line near ${c.toFixed(0)}`);
    };
    const o = JUNCTION_SIGNAL_OFFSETS;
    const t = junction.toe;
    const mid = centreAt(plan.pieces, t + 40);
    const side = rightOf(mid.heading);
    const layout: DoubleJunction = {
      points: { facing: `${initials(junction.name)} P1`, trailing: `${initials(junction.name)} P2` },
      sites: {
        downDistant: plain(down, t + o.downDistant, 1),
        downHome: down(t + o.downHome, 1),
        upHome: up(t + o.upHome, -1),
        upDistant: plain(up, t + o.upDistant, -1),
        // Out along the branch Up: on the junction's curve, clear beyond the diamond; and on the branch itself.
        branchHome: { seg: upCurve, s: BRANCH_HOME - JUNCTION_TURNOUT.length, dir: -1 },
        branchDistant: branch.up(BRANCH_DISTANT - curveLength, -1),
      },
      // Beside the Up main, across from where the branch leaves.
      box: { x: mid.x + side.x * (HALF + 7), z: mid.z + side.z * (HALF + 7), heading: mid.heading },
    };
    junctions.push({ name, chainage: t, layout });
    branches.push(branch.branch);
    const along = (d: number) => t + curveLength + d;
    branchPlaces.push(
      place(name, 'junction', t, [
        { name: 'Down main', at: down(t - 20, 1) },
        { name: 'Branch Up', at: layout.sites.branchHome },
      ]),
      ...branch.branch.stations.map((st) =>
        place(st.name, 'station', along(st.from), [
          { name: 'Down platform', at: st.stops.down },
          { name: 'Up platform', at: st.stops.up },
        ], branch.branch.name),
      ),
      place(`${branch.branch.yard.name} Sidings`, 'yard', along(branch.branch.yard.toe), yardRoads(track, branch.branch.yard, branch.branch.yard.toe, branch.down, branch.up), branch.branch.name),
      place(branch.branch.name, 'terminus', along(branch.branch.terminus.from), [
        { name: 'Down platform', at: branch.branch.terminus.stops.down },
        { name: 'Up platform', at: branch.branch.terminus.stops.up },
      ], branch.branch.name),
    );
    branchBuildings.push(...branch.buildings);
    branchReserved.push(...branch.reserved);
    branchWater.push(branch.water);
  }

  // The towns at the branches' ends: small places, each of a kind of its own.
  const endRng = mulberry32((seed ^ 0x19d3b7) >>> 0);
  for (const b of branches) b.town.kind = coast ? 'market' : pick(endRng, ['market', 'market', 'mill', 'steel'] as const);

  // The mineral branches: laid after the passenger branch, so that its names are as they were.
  const minerals: NetworkMineral[] = [];
  const mineralPlaces: Place[] = [];
  const mineralBuildings: Building[] = [];
  const industry: Network['industry'] = { structures: [], chimneys: [], vents: [], powerLines: [] };
  const knolls: Knoll[] = [];
  const worksCuts: Cut[][] = [];
  const cuts: Cut[] = [];
  const routeRng = mulberry32((seed ^ 0x3c79ab) >>> 0);
  mineralSites.forEach((m, i) => {
    const own = OWN_LINES[m.kind];
    const large = m.kind === 'steelworks' || (own !== undefined && roomForLine(own.length, plan, frame, ground, m, mineralSites[i + 1], riverCrossing, branches.map((b) => b.centreline)));
    const r = layMineral(track, m.kind === 'steelworks' ? mulberry32((seed ^ 0x2be11f) >>> 0) : routeRng, used, m, mineralLegs[i]!, plan, frame, down, up, large);
    minerals.push(r.mineral);
    mineralPlaces.push(...r.places);
    mineralBuildings.push(...r.works.buildings);
    industry.structures.push(...r.works.structures);
    industry.chimneys.push(...r.works.chimneys);
    industry.vents.push(...r.works.vents);
    industry.powerLines.push(...r.works.powerLines);
    knolls.push(...r.works.knolls);
    worksCuts.push(r.works.cuts);
    cuts.push(...r.cuts);
  });

  // The line across the country, from the branch just short of its town to the main by the last one.
  let crossCountry: CrossCountryLine | undefined;
  if (branchLaid && crossSite !== null) {
    const { branch, junction: off } = branchLaid;
    const branchLine = new LineFrame(branch.centreline);
    // (The side of the main's valley opens for it: it comes down by a side valley.)
    const probe = new Terrain([], frame);
    probe.addValley({ line: branchLine, c0: branch.country[0], c1: branch.country[1], villages: branch.villages, towns: [], upland: uplandOf(seed, branch) });
    for (const k of knolls) probe.addKnoll(k);
    const name = `${branch.name} and ${plan.towns.at(-1)!.name} line`;
    const r = layCrossCountry(track, mulberry32((seed ^ 0x4c6f21) >>> 0), used, {
      name,
      from: off.legs,
      to: { down: crossLegs.down!, up: crossLegs.up! },
      probe,
      main: frame,
      /** The main's only come near by the last town. */
      mainFrom: plan.country.at(-1)![1] - CROSS_COUNTRY_LINE.bySite,
      branch: branchLine,
      keepOff: minerals.map((m) => m.centreline.filter((_, i) => i % 20 === 0)),
      water: crossingRiver ? [[...crossingRiver.west, ...[...crossingRiver.east].reverse()]] : [],
    });
    cuts.push(...r.cuts);
    const onBranch = branches[0]!;
    const offName = `${off.name} Junction`;
    const onName = `${crossJunction} Junction`;
    const T = off.toe;
    const t = crossSite;
    const offLayout = junctionLayout(track, {
      name: offName, prefix: `${initials(off.name)} `, toe: T, way: -1, right: false,
      facing: branchLaid.up, trailing: branchLaid.down, centre: (c) => onBranch.centreline[Math.round(c / 5)]!,
      curve: r.ends.offUp, line: (d) => r.up(d, -1),
    });
    const onLayout = junctionLayout(track, {
      name: onName, prefix: `${initials(crossJunction)} `, toe: t, way: -1, right: true,
      facing: up, trailing: down, centre: (c) => centreAt(plan.pieces, c),
      curve: r.ends.onDown, line: (d) => r.down(r.length - d, 1),
    });
    const junctionC = junctions[0]!.chainage;
    // How far out the terminus's station is, as its place has it, less the way back to the junction.
    const from = branchPlaces.find((p) => p.kind === 'terminus')!.chainage - (onBranch.terminus.from - T);
    junctions.push({ name: offName, chainage: from, branch: onBranch.name, layout: offLayout }, { name: onName, chainage: t, layout: onLayout });
    if (from < junctionC) throw new Error(`${offName}: nearer than ${junctions[0]!.name}`);
    branchPlaces.push(
      place(offName, 'junction', from, [
        { name: 'Branch Down', at: branchLaid.down(T - 60, 1) },
        { name: 'Branch Up', at: branchLaid.up(T + 20, -1) },
        { name: 'Up line', at: offLayout.sites.branchHome },
      ], onBranch.name),
      ...r.stations.map((s) => place(s.name, 'station', from + r.ends.length + s.from, [
        { name: 'Down platform', at: s.stops.down },
        { name: 'Up platform', at: s.stops.up },
      ], name)),
      place(onName, 'junction', t, [
        { name: 'Down line', at: onLayout.sites.branchHome },
        { name: 'Up main', at: up(t + 20, -1) },
      ]),
    );
    branchBuildings.push(...r.buildings);
    branchReserved.push(...r.reserved);
    crossCountry = {
      name,
      junctions: { branch: offName, main: onName },
      description: CROSS_COUNTRY,
      centreline: r.centreline,
      length: r.length,
      stations: r.stations,
      country: [0, r.length],
      villages: r.villages,
      leads: r.leads,
    };
  }

  const stations: Station[] = [];
  const buildings: Building[] = [];
  /** A large station's building and forecourt, kept clear of the town. */
  const stationGround: Vec2[] = [];
  for (const f of plan.features) {
    if (f.kind !== 'station') continue;
    const from = f.c0 + (STATION_STRAIGHT - PLATFORM_LENGTH) / 2;
    const to = from + PLATFORM_LENGTH;
    const path: Pose[] = [];
    for (let c = from; c <= to + 1e-6; c += 5) path.push({ ...centreAt(plan.pieces, c), y: f.height });
    // A through town's own station, named for it (or its first), is its large one.
    const town = plan.towns.find((t) => f.c0 >= t.c0 && f.c0 <= (t.c1 || Infinity));
    const inTown = plan.features.filter((g): g is Extract<Feature, { kind: 'station' }> => g.kind === 'station' && town !== undefined && g.c0 >= town.c0 && g.c0 <= (town.c1 || Infinity));
    const large = town?.kind === 'through' && f === (inTown.find((g) => g.name.startsWith(town.name)) ?? inTown[0]);
    stations.push({
      name: f.name,
      from,
      to,
      height: f.height,
      path,
      // Trains draw up to the far end of the platform: east on the Down, west on the Up.
      stops: { down: down(to - STOP_SHORT, 1), up: up(from + STOP_SHORT, -1) },
      ...(large ? { large: true } : {}),
    });
    // The booking office at street level, behind the Down platform; a large station's, a grand building with a
    // clock tower over its entrance.
    const mid = centreAt(plan.pieces, (from + to) / 2);
    const r = rightOf(mid.heading);
    const depth = large ? LARGE_STATION.depth : 9;
    const out = -(HALF + PLATFORM_EDGE + PLATFORM_WIDTH + 0.5 + depth / 2);
    const material = chance(rng, 0.5) ? 'stone' : 'redBrick';
    const tint = rng();
    buildings.push({
      kind: 'station',
      x: mid.x + r.x * out,
      z: mid.z + r.z * out,
      length: large ? LARGE_STATION.length : 32,
      depth,
      angle: mid.heading,
      height: large ? 13 : 8,
      storeys: large ? 3 : 2,
      roof: 'hipped',
      material: large ? (material === 'stone' ? 'blondSandstone' : 'redSandstone') : material,
      tint,
      ...(large ? { tower: { offset: 0, size: 7, height: 30, spire: false } } : {}),
    });
    if (large) {
      const f0 = { x: Math.cos(mid.heading), z: Math.sin(mid.heading) };
      for (let a = -LARGE_STATION.length / 2 - 4; a <= LARGE_STATION.length / 2 + 4; a += 4) {
        for (let b = out - depth / 2 - 2; b <= out + depth / 2; b += 4) stationGround.push({ x: mid.x + f0.x * a + r.x * b, z: mid.z + f0.z * a + r.z * b });
      }
    }
  }

  const t = TERMINUS;
  const stationThroat = (roads: SegmentId[]): StationThroat => {
    const { signals, box } = CARRIAGES;
    const r = rightOf(origin.heading);
    return {
      origin: { x: origin.x, z: origin.z, heading: origin.heading },
      crossover: { up: throatPoints.up, down: throatPoints.down },
      carriages: { toe: throatPoints.toe, fan: throatPoints.fan, far: throatPoints.far },
      bay: { toe: `${prefix}P1`, fan: `${prefix}P2` },
      shed: { toe: `${prefix}P3`, roads: [`${prefix}P4`, `${prefix}P5`] },
      roads: { one: roads[0]!, two: roads[1]!, headshunt: roads[2]! },
      platform: { down: down(100, 1).seg, up: up(100, -1).seg },
      x: {
        crossoverUp: CARRIAGES.crossover - CROSSOVER.span,
        carriages: CARRIAGES.toe,
        fan: along(track.endPoseOutward(track.points(throatPoints.fan).toe)),
        far: CARRIAGES.far,
        column: t.shedX[0] - 12,
        shedToe: t.shedToe,
      },
      signals: { upDistant: up(signals.upDistant, -1), upHome: up(signals.upHome, -1), downStarter: down(signals.downStarter, 1) },
      box: { x: origin.x + Math.cos(origin.heading) * box.x + r.x * box.z, z: origin.z + Math.sin(origin.heading) * box.x + r.z * box.z, heading: origin.heading },
    };
  };
  const terminus: Terminus = {
    name: terminusName,
    origin,
    roads: { down: -HALF, up: HALF, bay: t.bay, siding: t.siding },
    platforms: [
      // The island, between the Down main and the bay road; the Up platform, wide enough for cabs.
      { z0: t.bay + PLATFORM_EDGE, z1: -HALF - PLATFORM_EDGE, x0: t.platformFrom, x1: t.platformTo },
      { z0: HALF + PLATFORM_EDGE, z1: t.shed.z1 - 0.7, x0: t.platformFrom, x1: t.platformTo },
    ],
    shed: { ...t.shed },
    headhouse: { ...t.headhouse },
    // The Up train's front draws up a few metres short of the buffers.
    stop: up(STOP_SHORT + 2, -1),
    bay,
    siding,
    ...(carriageRoads ? { throat: stationThroat(carriageRoads) } : {}),
    engineShed: { roads: [...t.shedRoads], x0: t.shedX[0], x1: t.shedX[1], coal: { ...t.coal } },
  };
  if (crossingRiver?.great) {
    // Homes up on the level of the viaducts, just short of the trusses, so a goods held for a ship hasn't to start
    // again with all its weight on the climb; still well short of the span. The distants the usual way out.
    const { w0, w1 } = crossingRiver;
    const plain = (line: LaidLine['at'], c: number, facing: Direction) => {
      for (const d of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100]) {
        try {
          return line(c + d, facing);
        } catch {
          // Points there: try a little further.
        }
      }
      throw new Error(`The swing bridge: no plain line near ${c.toFixed(0)}`);
    };
    const [down0, up0] = [w0 - 12, w1 + 12];
    const out = JUNCTION_SIGNAL_OFFSETS.downHome - JUNCTION_SIGNAL_OFFSETS.downDistant;
    const cabin = centreAt(plan.pieces, crossingRiver.great.swing.pivot);
    crossingRiver.great.signals = {
      sites: { downDistant: plain(down, down0 - out, 1), downHome: down(down0, 1), upHome: up(up0, -1), upDistant: plain(up, up0 + out, -1) },
      between: up0 - down0,
      box: { x: cabin.x, z: cabin.z, heading: cabin.heading },
    };
  }
  /** The docks' connection: its signals on the Up main and the branch; and its roads, for a train that calls. */
  const dockJunction = (dockFeature: Extract<Feature, { kind: 'docks' }>) => {
    const toe = dockFeature.c0 + DOCK.toe;
    // The exit signal stands at the foot of the curve off the main, on the straight down to the quays.
    const diagonal = track.segments.slice(dockBranch).find((s) => s.name === 'Dock branch' && s.geometry.shape.kind === 'straight')!;
    const curves = track.segments.slice(dockBranch, diagonal.id).reduce((sum, s) => sum + s.length, 0);
    const exit: TrackPosition = { seg: diagonal.id, s: Math.min(8, diagonal.length / 2), dir: -1 };
    const at = centreAt(plan.pieces, toe + DOCK.box.x);
    const r = rightOf(at.heading);
    const P = (n: number) => `${dockPrefix}P${n}`;
    /** Facing the buffers, abreast of the basin's middle: a train's rear stands there. */
    const stand = (seg: SegmentId): TrackPosition => {
      const a = dockAlong(track.poseAt({ seg, s: 0, dir: 1 }));
      return { seg, s: basinX0 + DOCK.stand - a, dir: 1 };
    };
    return {
      junction: {
        points: P(1),
        sites: { upDistant: up(toe + DOCK.signals.distant, -1), upHome: up(toe + DOCK.signals.home, -1), disc: up(toe - DOCK.signals.disc, 1), exit },
        exitToToe: legLength + curves + exit.s,
        toeToDisc: DOCK.signals.disc,
        box: { x: at.x + r.x * DOCK.box.z, z: at.z + r.z * DOCK.box.z, heading: at.heading + Math.PI },
      },
      working: {
        type: 'quays' as const,
        disc: up(toe - DOCK.signals.disc, 1),
        fan: P(2),
        area: track.segments.slice(dockBranch, quays.south + 1).map((s) => s.id).filter((id) => id !== quays.headshunt),
        roads: [
          { name: 'North quay', stand: stand(quays.north), points: [[P(2), 'reverse'], [P(4), 'normal']] as Array<[string, 'normal' | 'reverse']> },
          { name: 'South quay', stand: stand(quays.south), points: [[P(2), 'normal'], [P(3), 'reverse']] as Array<[string, 'normal' | 'reverse']> },
        ],
      },
    };
  };
  const dockPlan = dockFeature && planDocks({
    name: dockFeature.name,
    origin: dockOrigin,
    chainage: dockFeature.c0,
    basinX0,
    quays,
    ...dockJunction(dockFeature),
    seed,
    centreline,
    rng,
    ...(crossingRiver ? { tributary: crossingRiver } : {}),
  });
  const docks = dockPlan?.docks;
  const reserved: Network['reserved'] = [...(dockPlan?.reserved ?? []), ...branchReserved, ...stationGround];
  buildings.push(...(dockPlan?.buildings ?? []), ...branchBuildings, ...mineralBuildings);
  // On some seeds the branch's terminus is a fishing port, if the coast can lie off its far side clear of everything.
  // (The branch of a coast line goes inland.)
  const fishQuays: FishQuay[] = [];
  const fishing = coast ? null : fishingHarbour(seed, branches[0], centreline, minerals, docks, crossCountry);
  if (fishing) {
    // A small port, with nothing of the mills or the steelworks about it.
    branches[0]!.town.kind = 'market';
    reserved.push(...fishing.reserved);
    buildings.push(...fishing.buildings);
    const siding = layHarbourSiding(track, branchLaid!, fishing.harbour, buildings, [branches, branchPlaces, junctions]);
    if (siding) fishQuays.push(siding);
  }
  const f = { x: Math.cos(origin.heading), z: Math.sin(origin.heading) };
  const r = rightOf(origin.heading);
  for (let x = t.headhouse.x0 - 6; x <= t.shed.x1; x += 8) {
    for (let z = t.shed.z0 - 4; z <= t.shed.z1 + 4; z += 8) reserved.push({ x: origin.x + f.x * x + r.x * z, z: origin.z + f.z * x + r.z * z });
  }
  if (terminus.throat) for (let x = 280; x <= CARRIAGES.end + 12; x += 8) for (let z = -20; z <= 12; z += 8) reserved.push({ x: origin.x + f.x * x + r.x * z, z: origin.z + f.z * x + r.z * z });
  // The station's front: the headhouse, its approach and cab yard.
  buildings.push({
    kind: 'station',
    x: origin.x + f.x * ((t.headhouse.x0 + t.headhouse.x1) / 2) + r.x * ((t.shed.z0 + t.shed.z1) / 2),
    z: origin.z + f.z * ((t.headhouse.x0 + t.headhouse.x1) / 2) + r.z * ((t.shed.z0 + t.shed.z1) / 2),
    length: t.shed.z1 - t.shed.z0 + 8,
    depth: t.headhouse.x1 - t.headhouse.x0,
    angle: origin.heading + Math.PI / 2,
    height: 15,
    storeys: 4,
    roof: 'hipped',
    material: chance(rng, 0.5) ? 'blondSandstone' : 'redSandstone',
    tint: rng(),
    tower: { offset: 0, size: 6, height: 27, spire: false },
  });

  // Water: a column at the end of each terminus platform, one between the
  // shed's first two roads with its tank on a tower beyond, and one beside
  // each yard's headshunt, where a yard engine stands between jobs, and the
  // docks's, at its buffers, for theirs.
  const atTerminus = (x: number, z: number, y = 0): WaterColumn => {
    const r = rightOf(origin.heading);
    return { x: origin.x + Math.cos(origin.heading) * x + r.x * z, y, z: origin.z + Math.sin(origin.heading) * x + r.z * z, heading: origin.heading };
  };
  const shedColumnX = t.shedX[0] - 12;
  const waterColumns: WaterColumn[] = [
    atTerminus(t.platformTo - 6, -HALF - 2.3, PLATFORM_HEIGHT),
    atTerminus(t.platformTo - 6, HALF + 2.3, PLATFORM_HEIGHT),
    atTerminus(shedColumnX, (t.shedRoads[0] + t.shedRoads[1]) / 2),
    ...laid.map((l) => {
      const f = l.yard.frame;
      return { ...yardToWorld(f, -55, -2.7), y: f.y, heading: f.heading };
    }),
    ...branchWater,
    ...(docks ? [{ ...dockToWorld(docks, docks.basin.x0 - 5 - DOCK_FILLER, docks.roads.line - 2.5), y: track.poseAt({ seg: quays.headshunt, s: 0, dir: 1 }).y, heading: docks.origin.heading }] : []),
    ...minerals.flatMap((m) => [m.internal, m.steelworks?.iron, m.steelworks?.steel].flatMap((w) => (w?.stabling ? [w.stabling.column] : []))),
  ];
  const towerAt = atTerminus(shedColumnX + 2, t.shedRoads[2] + 7.5);
  const waterTower = { ...towerAt, length: 9, width: 6, height: 9 };
  for (let x = -6; x <= 6; x += 3) for (let z = -5; z <= 5; z += 3) reserved.push({ x: towerAt.x + Math.cos(origin.heading) * x - Math.sin(origin.heading) * z, z: towerAt.z + Math.sin(origin.heading) * x + Math.cos(origin.heading) * z });

  // Road bridges over the river, in the towns: two in the first, clear of
  // the dock estate, and one in each of the others. The sea's away to the
  // west: those that ships for the docks come through, from there or down
  // from an estuary, have a span that opens.
  const bridges: Bridge[] = [];
  // (The river along the line comes with the docks.)
  const dockAt = dockFeature?.c0 ?? 0;
  const dockFrom = dockAt - 150;
  const dockTo = dockAt + DOCK.straight + 150;
  const river = DOCK.river;
  const crossings = (dockFeature ? plan.towns : []).flatMap((t, i): Array<[number, 'stoneArches' | 'girder']> =>
    i === 0
      ? [
          [t.c0 + (t.c1 - t.c0) * 0.3, 'stoneArches'],
          [t.c0 + (t.c1 - t.c0) * 0.72, 'girder'],
        ]
      : [[(t.c0 + t.c1) / 2, i % 2 ? 'girder' : 'stoneArches']],
  );
  for (const [at, kind] of crossings) {
    let c = at;
    if (c > dockFrom && c < dockTo) c = c - dockFrom < dockTo - c ? dockFrom : dockTo;
    const p = centreline.reduce((a, q) => (Math.abs(q.chainage - c) < Math.abs(a.chainage - c) ? q : a));
    const r = rightOf(p.heading);
    const mid = (river.north + river.south) / 2;
    const bridge: Bridge = {
      kind,
      x: p.x + r.x * mid,
      z: p.z + r.z * mid,
      angle: p.heading + Math.PI / 2,
      length: river.south - river.north + 60,
      width: 10,
      waterLevel: DOCK.waterLevel,
      span: river.south - river.north,
      opens: c < dockAt || (!!crossingRiver?.great && c < crossingRiver.c0),
    };
    bridges.push(bridge);
    reserved.push(...bridgeClearance(bridge, 30, 9));
  }

  // The ships' way from the docks to the sea: down the middle of the river, and to the south side of each bridge's pivot.
  if (docks && dockFeature) {
    const gates = bridges.filter((b) => b.opens).map((b) => frame.locate(b.x, b.z)!.c).filter((c) => c < dockFeature.c0);
    for (let c = dockFeature.c0 + docks.channel.x1 + 8; c > Math.min(...gates) - SEAWARD; c -= 5) {
      const k = Math.min(centreline.length - 1, Math.max(0, Math.round(c / 5)));
      const p = centreline[k]!;
      const on = c - p.chainage;
      const t = (river.north + river.south) / 2 + gates.reduce((s, g) => s + ((OPENING.half + OPENING.jetty) / 2) * (1 - ease(70, 300, Math.abs(c - g))), 0);
      docks.fairway.push({ x: p.x + Math.cos(p.heading) * on - Math.sin(p.heading) * t, z: p.z + Math.sin(p.heading) * on + Math.cos(p.heading) * t });
    }
  }

  // Hills in the longest open stretches, where nothing of the railway's or
  // the river's needs the ground level.
  // The country stays plain valley floor for now: the hills are the towns'.
  const busy: Array<[number, number]> = [[0, TERMINUS.straight + 150], [plan.length - 120, plan.length], ...plan.country];
  if (crossingRiver) busy.push([crossingRiver.c0 - 1500, crossingRiver.c1 + 1500]);
  for (const f of plan.features) {
    if (f.kind === 'yard') busy.push([f.c0 - 350, f.c0 + (f.marshalling ? MARSHALLING_STRAIGHT : YARD_STRAIGHT) + 150]);
    else if (f.kind === 'station') busy.push([f.c0 - 200, f.c0 + STATION_STRAIGHT + 200]);
    else if (f.kind === 'junction') busy.push([f.c0 - 150, f.c0 + JUNCTION_STRAIGHT + 150]);
    else busy.push([f.c0 - 200, f.c0 + DOCK.straight + 200]);
  }
  // No hill where a branch runs out across its ground.
  for (const b of branches) {
    for (let i = 0; i < b.centreline.length; i += 4) {
      const p = b.centreline[i]!;
      const f = frame.locate(p.x, p.z);
      if (f && Math.abs(f.t) < 800) busy.push([f.c - 150, f.c + 150]);
    }
  }
  // Nor where the line across the country comes in.
  if (crossSite !== null) busy.push([crossSite - 900, crossSite + 150]);
  for (const b of bridges) {
    const near = centreline.reduce((a, q) => ((q.x - b.x) ** 2 + (q.z - b.z) ** 2 < (a.x - b.x) ** 2 + (a.z - b.z) ** 2 ? q : a));
    busy.push([near.chainage - 90, near.chainage + 90]);
  }
  const terrain = new Terrain(planHills(busy, plan.length, mulberry32(seed ^ 0x51ab)), frame, country);
  if (fishing) terrain.addWater(fishing.harbour.water);
  const shore = coast ? new Shore(centreline, coast.reaches, plan.towns, [...junctions.map((j) => j.chainage), ...mineralSites.map((m) => m.toe)], seed, [...harbours.values()], coast.inland) : undefined;
  if (shore) {
    terrain.shore = shore;
    const plans = planSeaside(shore, plan.towns, centres, harbours, mulberry32((seed ^ 0x5ea51d) >>> 0));
    shore.fronts.push(...plans.fronts);
    buildings.push(...plans.buildings);
    reserved.push(...plans.reserved);
    for (const q of quaySidings) fishQuays.push(layFishQuay(track, q, plans.fronts.find((f) => f.town === q.town.name)!, frame, down, up));
    // The villages and the stations' own streets are built as the coast's towns are.
    const own = mulberry32((seed ^ 0xc0b17) >>> 0);
    // (But not where it's left the sea behind, for the mills.)
    const coastal = coast?.inland === undefined ? Infinity : terrain.at(coast.inland).x;
    buildings.forEach((b, i) => (buildings[i] = b.x > coastal ? b : countrified(b, own)));
  }
  if (crossingRiver) {
    terrain.addWater([...crossingRiver.west, ...[...crossingRiver.east].reverse()]);
    terrain.addBridge(crossingRiver.c0, crossingRiver.c1);
    // The big river, opened out below an estuary.
    if (crossingRiver.great) terrain.addWater(riverReach(centreline, crossingRiver));
  }
  // Each branch's own strip of farmland, out from the city to its town, but for the villages on it.
  const builtUp = [...townBounds({ towns: plan.towns, centreline }), ...branches.map(branchTownBounds)];
  for (const b of branches) terrain.addValley({ line: new LineFrame(b.centreline), c0: b.country[0], c1: b.country[1], villages: b.villages, towns: builtUp, upland: uplandOf(seed, b) });
  if (crossCountry) terrain.addValley({ line: new LineFrame(crossCountry.centreline), c0: 0, c1: crossCountry.length, villages: crossCountry.villages, towns: builtUp, opens: true });
  terrain.addCuts(cuts);
  for (const k of knolls) terrain.addKnoll(k);
  for (const c of worksCuts) terrain.addDetail(c);
  for (const seg of track.segments) {
    if (!seg.name?.startsWith('Branch ')) continue;
    for (let s = 0; s <= seg.length; s += 4) {
      const p = poseAlong(seg.geometry, s);
      const off = Math.min(...terrain.valleys.map((v) => Math.abs(v.line.locate(p.x, p.z)?.t ?? Infinity)));
      if (off > 5 && off < Infinity) terrain.curves.push({ x: p.x, z: p.z });
    }
  }

  // West to east: the Down line was laid from the east, so reverse.
  const networkYards: NetworkYard[] = laid.reverse().map((l) => {
    const toe = yards.find((y) => y.name === l.name)!.toe;
    const layout = signalYard(l.yard, l.name, toe, down, up);
    const kind = yardKinds.get(l.name)!;
    const townKind = plan.towns.find((t) => toe >= t.c0 && toe <= (t.c1 || Infinity))?.kind;
    const works: PrivateWorks | undefined = layout.works
      ? (() => {
          // A mill town's works is a mill, a steel town's a foundry; elsewhere any of them.
          const any = coast ? (['creamery', 'creamery', 'brewery', 'gasWorks'] as const)[Math.floor(worksRng() * 4)]! : (['mill', 'foundry', 'gasWorks', 'brewery'] as const)[Math.floor(worksRng() * 4)]!;
          const k = townKind === 'mill' ? 'mill' : townKind === 'steel' ? 'foundry' : any;
          return { kind: k, name: `${l.name} ${PRIVATE_WORKS_NAME[k]}` };
        })()
      : undefined;
    return { name: l.name, kind, layout, ...(works ? { works } : {}) };
  });

  // A level crossing short of each yard, its road and the yard's lane off it kept clear of the town.
  const levelCrossings = networkYards.filter((y) => y.kind !== 'marshalling').map((y) => planLevelCrossing(y.name, y.layout.frame, -3 * YARD_ROAD_SPACING, TRACK_SPACING));
  for (const b of branches) levelCrossings.push({ ...planLevelCrossing(b.yard.name, b.yard.layout.frame, -3 * YARD_ROAD_SPACING, TRACK_SPACING), branch: b.name });
  for (const c of levelCrossings) reserved.push(...crossingGround(c));

  // Each town yard's works, along its siding beyond the cart road, and its ground kept clear of the town.
  for (const y of networkYards) {
    if (!y.works) continue;
    const f = y.layout.frame;
    const at = (x: number, z: number) => ({ x: f.x + x * Math.cos(f.heading) + z * Math.sin(f.heading), z: f.z + x * Math.sin(f.heading) - z * Math.cos(f.heading) });
    const site = planPrivateWorks(y.works.kind, at, f.heading, (seed % 97) / 97);
    buildings.push(...site.buildings);
    industry.chimneys.push(...site.chimneys);
    for (let x = 150; x <= 320; x += 10) for (let z = 24; z <= 64; z += 8) reserved.push(at(x, z));
  }

  const places: Place[] = [
    place(terminus.name, 'terminus', 0, [
      // Both mains end at the buffers under the trainshed.
      { name: 'Up platform', at: terminus.stop },
      { name: 'Down platform', at: down(STOP_SHORT + 2, -1) },
      { name: 'Bay', at: toBuffers(track, terminus.bay) },
      { name: 'Carriage siding', at: toBuffers(track, terminus.siding) },
      ...(terminus.throat ? [
        { name: 'Carriage road 1', at: { seg: terminus.throat.roads.one, s: track.segment(terminus.throat.roads.one).length / 2, dir: 1 as const } },
        { name: 'Carriage road 2', at: { seg: terminus.throat.roads.two, s: track.segment(terminus.throat.roads.two).length / 2, dir: 1 as const } },
      ] : []),
    ]),
    place(`${terminusName.split(' ')[0]} Shed`, 'shed', TERMINUS.shedX[0], [1, 2, 3].map((n) => ({ name: `Shed road ${n}`, at: toBuffers(track, deadEnd(track, `Shed road ${n}`)) }))),
    ...stations.map((st) => place(st.name, 'station', st.from, [
      { name: 'Down platform', at: st.stops.down },
      { name: 'Up platform', at: st.stops.up },
    ])),
    ...networkYards.map((y) => {
      const { toe } = yards.find((f) => f.name === y.name)!;
      return place(`${y.name} Sidings`, 'yard', toe, yardRoads(track, y, toe, down, up));
    }),
    ...(docks && dockFeature ? [place(`${docks.name} Docks`, 'docks', dockFeature.c0 + DOCK.toe, [
      // Where a train to set back in stands on the main, beyond the connection, its rear clear of the disc.
      { name: 'Up main', at: track.move({ ...docks.working.disc, dir: -docks.working.disc.dir as Direction }, DOCK.train + DOCK.clear).position },
      { name: 'North quay', at: toBuffers(track, docks.quays.north) },
      { name: 'Warehouse siding', at: toBuffers(track, docks.quays.warehouse) },
      { name: 'South quay', at: toBuffers(track, docks.quays.south) },
      { name: 'Headshunt', at: toBuffers(track, quays.headshunt) },
    ])] : []),
    ...fishQuays.map((q) => q.roads.edge === undefined ? place(quayName(q.town), 'quay', branchPlaces.find((p) => p.kind === 'terminus')!.chainage - (branches[0]!.terminus.from - q.toe), [
      { name: 'Market road', at: toBuffers(track, q.roads.market) },
    ], branches[0]!.name) : place(quayName(q.town), 'quay', q.toe, [
      // Facing the headshunt, short of its points.
      { name: 'Market road', at: { seg: q.roads.market, s: track.segment(q.roads.market).length - 8, dir: 1 } },
      { name: 'Quay road', at: { seg: q.roads.edge, s: track.segment(q.roads.edge).length - 8, dir: 1 } },
      { name: 'Headshunt', at: toBuffers(track, q.headshunt!) },
    ])),
    ...branchPlaces,
    ...mineralPlaces,
  ].sort((a, b) => a.chainage - b.chainage);

  const racecourse = planRacecourse(terrain, places, plan.length);
  if (racecourse) terrain.kept.push(racecourse);

  return {
    seed,
    region: region.kind,
    track,
    terrain,
    terminus,
    bridges,
    levelCrossings,
    waterColumns,
    waterTower,
    ...(docks ? { docks } : {}),
    ...(fishing ? { harbour: fishing.harbour } : {}),
    ...(shore ? { shore } : {}),
    ...(fishQuays.length ? { fishQuays } : {}),
    ...(crossingRiver ? { river: crossingRiver } : {}),
    reserved,
    ...(racecourse ? { racecourse } : {}),
    pitches: [...branches, ...(crossCountry ? [crossCountry] : [])].flatMap((b) => b.villages.flatMap((v) => (v.pitch ? [v.pitch] : []))),
    yards: networkYards,
    junctions,
    branches,
    ...(crossCountry ? { crossCountry } : {}),
    minerals,
    industry,
    stations,
    // Trains come on near the start of each line, the rear a little way in from the buffers.
    starts: { down: down(START_IN, 1), up: up(plan.length - START_IN, -1) },
    centreline,
    length: plan.length,
    buildings,
    places,
    towns: plan.towns,
    country: plan.country,
  };
}

// ---- The ports' quay sidings -----------------------------------------------------

/** Where a port's quay siding can leave the main: the first level straight east of the quay, clear of everything on it. */
function quaySidingToe(plan: Plan, quay: number, others: number[]): number | null {
  const heightAt = profileFunction(plan.profile);
  const [before, after] = [60, FISH_QUAY.crossover + CROSSOVER.span + 50];
  for (let toe = quay + FISH_QUAY.nearest; toe < Math.min(quay + 1500, plan.length - 300); toe += 10) {
    const [a, b] = [toe - before, toe + after];
    if (!plan.pieces.some((p, i) => p.curvature === 0 && p.c0 <= a && (plan.pieces[i + 1]?.c0 ?? plan.length) >= b)) continue;
    if ([a, (a + b) / 2, b].some((c) => Math.abs(heightAt(c)) > 1e-6) || plan.profile.some((p) => p.c > a && p.c < b && p.h !== 0)) continue;
    const inTheWay = plan.features.some((f) => {
      if (f.kind === 'station') return b > f.c0 && a < f.c0 + STATION_STRAIGHT;
      if (f.kind === 'yard') {
        // Between a yard's level crossing and its Down home there's room; or else clear of all its signals.
        const { from, to } = FISH_QUAY.beforeYard;
        if (!f.marshalling && toe >= f.toe - from && toe <= f.toe - to) return false;
        const distant = f.toe + UP_SIGNAL_OFFSETS.distant;
        return (b > f.toe - 570 && a < f.toe + DOWN_STARTER_OUT + 20) || (b > distant - 10 && a < distant + 10);
      }
      return b > f.c0 - 150 && a < f.c0 + JUNCTION_STRAIGHT + 150;
    });
    if (inTheWay || others.some((c) => Math.abs(c - toe) < 400)) continue;
    return toe;
  }
  return null;
}

/** The rest of a port's siding, from its points' open leg down to the quay, and its two roads there. */
function layFishQuay(track: Track, q: { town: Town; toe: number; points: PointsId; crossover: { down: PointsId; up: PointsId }; leg?: TrackCursor }, front: SeaFront, line: LineFrame, down: LaidLine['at'], up: LaidLine['at']): FishQuay {
  const { origin } = front.harbour!;
  const leg = q.leg!;
  const west = origin.heading + Math.PI;
  const end: Pose = { ...besideWall(origin, FISH_QUAY.from, FISH_QUAY.market), y: 0, heading: west };
  /** How far a way down keeps back from the sea wall, at its nearest. */
  const keepsBack = (pieces: Array<{ length: number; curvature: number }>) => {
    let least = Infinity;
    let at: Pose = { ...leg.pose, y: 0 };
    for (const p of pieces) {
      const g = geometry(at, p.length, p.curvature);
      for (let s = 0; s <= p.length; s += 5) {
        const x = poseAlong(g, s);
        const on = line.locate(x.x, x.z);
        if (!on) continue;
        const w = wallAt(front.wall, on.c);
        least = Math.min(least, (x.x - w.x) * Math.sin(w.heading) - (x.z - w.z) * Math.cos(w.heading));
      }
      at = poseAlong(g, p.length);
    }
    return least;
  };
  const ways = FISH_QUAY.radii.map((r) => finish(leg.pose, end, r)).map((w) => ({ ...w, back: keepsBack(w.pieces) }));
  const way = ways.find((w) => w.back >= FISH_QUAY.clear) ?? ways.reduce((a, b) => (b.back > a.back ? b : a));
  const name = `${q.town.name} quay branch`;
  const from = track.segments.length;
  let c = leg;
  for (const p of way.pieces) c = p.curvature === 0 ? c.straight(p.length, { name }) : c.curve(1 / Math.abs(p.curvature), radToDeg(p.length * p.curvature), { name });
  // Along the quay westwards: the road by the edge off to the left, towards the sea.
  const along = (p: Pose) => (p.x - origin.x) * Math.cos(origin.heading) + (p.z - origin.z) * Math.sin(origin.heading);
  const fan = `${initials(q.town.name)} Q4`;
  const p = c.straight(8, { name }).points(fan, { hand: 'left', ...YARD_TURNOUT });
  const line0 = track.segments.slice(from, -2).map((s) => s.id);
  const market = p.normal.straight(along(p.normal.pose) - FISH_QUAY.to, { name: `${q.town.name} market road` });
  const joint = `${initials(q.town.name)} Q5`;
  const far = layFacingPoints(market, joint, { hand: 'right', ...YARD_TURNOUT }, `${q.town.name} quay headshunt`);
  const headshunt = far.line.straight(FISH_QUAY.headshunt, { name: `${q.town.name} quay headshunt` }).openEnd!.seg;
  const { radius, length } = YARD_TURNOUT;
  const turn = length / radius;
  const aside = (FISH_QUAY.market - FISH_QUAY.edge - 2 * radius * (1 - Math.cos(turn))) / Math.sin(turn);
  const curvesFrom = track.segments.length;
  const over = p.reverse.straight(aside, { name: `${q.town.name} quay road` }).curve(radius, radToDeg(turn), { name: `${q.town.name} quay road` });
  const back = far.leg.straight(aside, { name: `${q.town.name} quay road` }).curve(radius, -radToDeg(turn), { name: `${q.town.name} quay road` });
  const edge = over.straight(along(over.pose) - along(back.pose), { name: `${q.town.name} quay road` });
  track.connect(edge.openEnd!, back.openEnd!);
  const curves = track.segments.slice(curvesFrom).map((s) => s.id).filter((id) => id !== edge.openEnd!.seg);

  // The signals, where there's plain line near.
  const plain = (at: LaidLine['at'], c: number, facing: Direction) => {
    for (const d of [0, 20, -20, 40, -40, 60, -60, 80, -80]) {
      try {
        return at(c + d, facing);
      } catch {
        // Points there: try a little further.
      }
    }
    throw new Error(`${name}: no plain line near ${c.toFixed(0)}`);
  };
  const s = FISH_QUAY.signals;
  const [upEnd, downEnd] = [q.toe + FISH_QUAY.crossover, q.toe + FISH_QUAY.crossover + CROSSOVER.span];
  const legEnd = leg.openEnd!;
  const legLength = track.segment(legEnd.seg).length;
  const exit = track.move({ seg: legEnd.seg, s: legLength, dir: 1 }, s.exit).position;
  const at = line.at(q.toe + FISH_QUAY.box.x);
  const junction: QuayJunction = {
    points: q.points,
    crossover: q.crossover,
    sites: {
      downDistant: plain(down, downEnd - s.home - YARD_TURNOUT.length - s.distant, 1),
      downHome: down(downEnd - YARD_TURNOUT.length - s.home, 1),
      upDistant: plain(up, upEnd + YARD_TURNOUT.length + s.home + s.distant, -1),
      upHome: up(upEnd + YARD_TURNOUT.length + s.home, -1),
      exit: { ...exit, dir: -exit.dir as Direction },
    },
    inward: FISH_QUAY.crossover + YARD_TURNOUT.length + s.home + legLength + s.exit + 10,
    outward: s.exit + legLength + FISH_QUAY.crossover + CROSSOVER.path + 10,
    via: `main:${placeId(quayName(q.town.name))}`,
    box: { x: at.x - Math.sin(at.heading) * FISH_QUAY.box.z, z: at.z + Math.cos(at.heading) * FISH_QUAY.box.z, heading: at.heading + Math.PI },
  };
  return { town: q.town.name, toe: q.toe, points: q.points, crossover: q.crossover, fan, far: joint, line: line0, roads: { market: market.openEnd!.seg, edge: edge.openEnd!.seg }, headshunt, curves, junction };
}

// ---- The fishing harbour -------------------------------------------------------

/** A fishing harbour's chance, on a seed where the coast can be laid out at all. */
const FISHING_CHANCE = 0.5;

/**
 * The fishing harbour at the branch's end, if the seed has one: the sea off
 * the terminus's far side from the main line (or failing that, the other),
 * clear of the main line, the branch's own route, the mineral branches and
 * their works, and the river.
 */
function fishingHarbour(seed: number, branch: NetworkBranch | undefined, main: Network['centreline'], minerals: NetworkMineral[], docks: Docks | undefined, across: CrossCountryLine | undefined): ReturnType<typeof planHarbour> | null {
  const rng = mulberry32((seed ^ 0xf15c0a) >>> 0);
  if (!branch || rng() >= FISHING_CHANCE) return null;
  const end = branch.terminus.from - BRANCH_TERMINUS.platformFrom;
  // The route's end: back from the platforms' start along the terminus's straight.
  const p0 = branch.terminus.path[0]!;
  const origin = { x: p0.x - Math.cos(p0.heading) * BRANCH_TERMINUS.platformFrom, z: p0.z - Math.sin(p0.heading) * BRANCH_TERMINUS.platformFrom, heading: p0.heading };
  const route = branch.centreline.filter((p) => p.chainage < end - 20);
  const nearMain = (side: 1 | -1) => {
    const p = { x: origin.x - Math.sin(origin.heading) * side * 500, z: origin.z + Math.cos(origin.heading) * side * 500 };
    return Math.min(...main.map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
  };
  const sides: Array<1 | -1> = nearMain(1) > nearMain(-1) ? [1, -1] : [-1, 1];
  const every = <T>(xs: T[], n: number) => xs.filter((_, i) => i % n === 0);
  const { frame } = branch.yard.layout;
  const ground = yardGround(SMALL_YARD);
  const yard: Vec2[] = crossingGround(planLevelCrossing(branch.yard.name, frame, -3 * YARD_ROAD_SPACING, TRACK_SPACING));
  for (let x = ground.x0; x <= ground.x1; x += 10) for (const z of [ground.z0, ground.z1]) yard.push(yardToWorld(frame, x, z));
  for (const side of sides) {
    const plan = planHarbour({ name: branch.name, origin: { ...origin, y: 0 }, side, rng });
    const water = plan.harbour.water;
    const clear = (pts: Vec2[], by: number) => pts.every((p) => signedDistance(p, water) > by);
    if (!clear(every(main, 4), 500)) continue;
    if (!clear(every(route, 2), 40)) continue;
    if (across && !clear(every(across.centreline, 2), 110)) continue;
    // Nor over the goods yard and the road to it.
    if (!clear(yard, 25)) continue;
    if (!clear(minerals.flatMap((m) => [...every(m.centreline, 4), m.works]), 200)) continue;
    if (docks && !clear(every(docks.water, 2), 200)) continue;
    // The cottages that would stand on the branch, left out.
    const railway = [...every(route, 2), ...minerals.flatMap((m) => every(m.centreline, 2))];
    plan.buildings = plan.buildings.filter((b) => railway.every((p) => Math.hypot(p.x - b.x, p.z - b.z) > 22 + Math.max(b.length, b.depth) / 2));
    return plan;
  }
  return null;
}

/** Every place on the track noted anywhere in some things already worked out: each once, to be changed where it's kept. */
function positionsIn(things: unknown): TrackPosition[] {
  const seen = new Set<object>();
  const out: TrackPosition[] = [];
  const look = (x: unknown): void => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if ('seg' in x && 's' in x) out.push(x as TrackPosition);
    else for (const y of Object.values(x)) look(y);
  };
  look(things);
  return out;
}

/**
 * The siding down to a fishing harbour's quay, off the branch's Down line
 * short of its station: round behind the ice works and along between the
 * fish market and the water. A crossover beyond its points takes a train off
 * it straight on to the Up. The branch is laid already, so its points are
 * put into it: wherever it's plain, straight and level enough, the nearest
 * the station there's a clear way down from. `kept`: whatever has places on the
 * branch noted in it.
 */
function layHarbourSiding(track: Track, laid: Pick<ReturnType<typeof layBranch>, 'branch' | 'up' | 'down'>, harbour: Harbour, buildings: Building[], kept: unknown): FishQuay | null {
  const { branch, up, down } = laid;
  const S = HARBOUR_SIDING;
  const L = YARD_TURNOUT.length;
  const end = branch.terminus.from - BRANCH_TERMINUS.platformFrom;
  const positions = positionsIn(kept);
  const { home, exit } = FISH_QUAY.signals;
  /** From one distance along the route to another on a line, if it's one straight piece, level, with no signal there. */
  const plain = (at: LaidLine['at'], c0: number, c1: number): boolean => {
    try {
      const [a, b] = [at(c0 - 3, 1), at(c1 + 3, 1)];
      const g = track.segment(a.seg).geometry;
      if (a.seg !== b.seg || g.shape.kind !== 'straight' || g.grade !== 0 || Math.abs(g.start.y) > 0.005) return false;
      const [lo, hi] = [Math.min(a.s, b.s), Math.max(a.s, b.s)];
      return !positions.some((p) => p.seg === a.seg && p.s > lo && p.s < hi);
    } catch {
      return false;
    }
  };
  const others = track.segments.flatMap((s) => {
    const out: Vec2[] = [];
    for (let at = 0; at <= s.length; at += 4) out.push(track.poseAt({ seg: s.id, s: at, dir: 1 }));
    return out;
  }).filter((p) => Math.hypot(p.x - harbour.origin.x, p.z - harbour.origin.z) < 900);
  const clear = (from: Pose, pieces: Array<{ length: number; curvature: number }>): boolean => {
    let at = from;
    let run = 0;
    for (const p of pieces) {
      const g = geometry(at, p.length, p.curvature);
      for (let s = 0; s <= p.length; s += 3, run += 3) {
        const x = poseAlong(g, s);
        if (signedDistance(x, harbour.water) < S.clear.water) return false;
        // (Still coming away from the Down to begin with.)
        if (run > 18 && others.some((o) => Math.hypot(o.x - x.x, o.z - x.z) < S.clear.track)) return false;
        for (const b of buildings) {
          const [dx, dz] = [x.x - b.x, x.z - b.z];
          const u = Math.abs(dx * Math.cos(b.angle) + dz * Math.sin(b.angle)) - b.length / 2;
          const v = Math.abs(-dx * Math.sin(b.angle) + dz * Math.cos(b.angle)) - b.depth / 2;
          if (Math.max(u, v) < S.clear.building) return false;
        }
      }
      at = poseAlong(g, p.length);
    }
    return true;
  };
  const span = CROSSOVER.span;
  for (let toe = end - S.nearest; toe > end - S.furthest; toe -= 2) {
    if (!plain(down, toe, toe + L)) continue;
    // The crossover next it, or on the next straight that has room.
    let cross = toe - FACING_STUB - 6;
    while (cross > toe - 320 && !(plain(down, cross - L, cross) && plain(up, cross - span, cross - span + L) && down(cross, 1).seg === down(cross - span, 1).seg && up(cross, 1).seg === up(cross - span, 1).seg)) cross -= 2;
    if (cross <= toe - 320) continue;
    const from = track.poseAt(down(toe, 1));
    const leg = poseAlong(geometry(from, L, -1 / YARD_TURNOUT.radius), L);
    for (const x of S.from) {
      const quay: Pose = { ...harbourToWorld(harbour, x, S.s), y: 0, heading: harbour.origin.heading };
      for (const radius of S.radii) {
        let way: ReturnType<typeof finish>;
        try {
          way = finish(leg, quay, radius);
        } catch {
          continue;
        }
        if (way.length > 1.25 * Math.hypot(quay.x - leg.x, quay.z - leg.z)) continue;
        if (!clear(leg, [...way.pieces, { length: S.to - x, curvature: 0 }])) continue;
        let sites: { downHome: TrackPosition; upHome: TrackPosition };
        try {
          // (The names of its lines change places: see `QuayJunction`.)
          sites = { downHome: up(cross - span + L + home, -1), upHome: down(cross - L - home, 1) };
        } catch {
          continue;
        }
        return lay(toe, cross, S.to - x, way.pieces, sites);
      }
    }
  }
  return null;

  function lay(toe: number, cross: number, along: number, pieces: Array<{ length: number; curvature: number }>, sites: { downHome: TrackPosition; upHome: TrackPosition }): FishQuay {
    const name = `${harbour.name} quay branch`;
    const pre = initials(harbour.name);
    const [points, crossover] = [`${pre} Q1`, { up: `${pre} Q2`, down: `${pre} Q3` }];
    // Every place there is on the pieces as they are, and those wanted: moved with each cut.
    const wanted = {
      quay: [down(toe, 1), down(toe + L, 1)],
      down: [down(cross, -1), down(cross - L, -1)],
      up: [up(cross - span, 1), up(cross - span + L, 1)],
    };
    const all = [...new Set([...positions, ...Object.values(wanted).flat(), sites.downHome, sites.upHome])];
    /** Points let in between two places, the toe at the first: their open leg. */
    const letIn = ([a, b]: TrackPosition[], id: PointsId): TrackCursor => {
      const pose = track.poseAt(a!);
      const [lo, hi] = [Math.min(a!.s, b!.s), Math.max(a!.s, b!.s)];
      const cut = track.cutOut(a!.seg, lo, hi);
      const [toeEnd, farEnd] = a!.s < b!.s ? [cut.before, cut.after] : [cut.after, cut.before];
      for (const p of all) if (p !== a && p !== b) Object.assign(p, cut.moved(p));
      const p = new TrackCursor(track, pose, toeEnd).points(id, { hand: 'left', ...YARD_TURNOUT });
      p.normal.joinTo(farEnd);
      return p.reverse;
    };
    const leg = letIn(wanted.quay, points);
    const diagonal = letIn(wanted.down, crossover.down).straight(CROSSOVER.diagonal, { name: 'Crossover' }).openEnd!;
    letIn(wanted.up, crossover.up).joinTo(diagonal);

    const first = track.segments.length;
    let c = leg;
    for (const p of pieces) if (p.length > 0.01) c = p.curvature === 0 ? c.straight(p.length, { name }) : c.curve(1 / Math.abs(p.curvature), radToDeg(p.length * p.curvature), { name });
    const line = track.segments.slice(first).map((s) => s.id);
    const market = c.straight(along, { name: `${harbour.name} market road` }).openEnd!.seg;
    const out = track.move({ seg: leg.openEnd!.seg, s: L, dir: 1 }, exit).position;
    // The box by its points, on the far side of the line.
    const by = track.poseAt(wanted.quay[0]!.dir === 1 ? track.move({ ...sites.upHome }, home + L).position : sites.upHome);
    const off = HALF + FISH_QUAY.box.z;
    return {
      town: harbour.name,
      toe,
      points,
      crossover: { down: crossover.down, up: crossover.up },
      line,
      roads: { market },
      junction: {
        points,
        // Mirrored: what the box calls the Down end's on the line the siding doesn't leave.
        crossover: { down: crossover.up, up: crossover.down },
        sites: { ...sites, exit: { ...out, dir: -out.dir as Direction } },
        offDown: true,
        inward: home + L + (toe - cross) + L + exit + 10,
        outward: exit + L + (toe - cross) + CROSSOVER.path + 10,
        via: `main:${placeId(quayName(harbour.name))}`,
        box: { x: by.x - Math.sin(by.heading) * (off + HALF), z: by.z + Math.cos(by.heading) * (off + HALF), heading: by.heading + Math.PI },
      },
    };
  }
}

// ---- The river crossing ---------------------------------------------------------

/** The river's water, its course from the big river's bank out north, and the bridge's length on the level, m. */
const CROSSING = {
  width: [36, 56] as const,
  /** The line's raised this far above the valley floor over it, as on the towns' viaducts, m: room under the girders at high water. */
  height: VIADUCT_HEIGHT,
  /** From the water's edge to where the embankment stands at full height: the viaduct's arches over the banks, m. */
  banks: 40,
  /** How far it runs north, wandering, m: well into the fog. */
  north: 3200,
  /** Kept clear of the stretch's ends, m. */
  fromEnds: 1500,
  chance: 0.7,
};

/** The same, where it's the head of an estuary: the line carried high over it, for the ships. */
const GREAT_CROSSING: CrossingSpec = {
  ...CROSSING,
  width: [250, 330],
  height: 13,
  banks: 100,
  chance: 0.15,
};

type CrossingSpec = Omit<typeof CROSSING, 'width'> & { width: readonly [number, number] };

/** The estuary's bridge: the swing span's length, both arms, and about how long the fixed spans either side are, m. */
const SWING_SPAN = 72;
const FIXED_SPAN = 55;

/** How the estuary opens out: its width at the big river's bank against that under the bridge, and at its head up the valley. */
const ESTUARY = { mouth: 1.25, head: 0.25, headAt: 1900, /** The big river's south bank swings out below it, so far either way, and so far. */ reach: 1600, out: 420 };

interface CrossingPlan {
  /** The bridge, viaduct and girders, on the level: chainages. */
  c0: number;
  c1: number;
  /** The water's edges under it. */
  w0: number;
  w1: number;
  height: number;
  /** The climb up to it either side, m along the line. */
  ramp: number;
  /** Over an estuary. */
  great: boolean;
}

/**
 * Where a river from the hills crosses the open country to join the big one:
 * on a straight in the longer stretch of country, well clear of its ends.
 * The line's raised over it, climbing at its ruling gradient to a viaduct
 * across the banks, iron girders over the water.
 */
function planCrossing(plan: Plan, rng: Rng, spec: CrossingSpec): CrossingPlan | null {
  const great = spec === GREAT_CROSSING;
  const width = range(rng, spec.width[0], spec.width[1]);
  const half = width / 2 + spec.banks;
  const height = spec.height;
  const ramp = height * RAMP;
  const candidates: number[] = [];
  for (const [k0, k1] of plan.country) {
    for (let c = k0 + spec.fromEnds + ramp; c <= k1 - spec.fromEnds - ramp; c += 50) {
      if (plan.pieces.some((p) => p.curvature === 0 && p.c0 <= c - half - 30 && p.c0 + p.length >= c + half + 30)) candidates.push(c);
    }
  }
  // Now and then: not every line crosses a river.
  // (An estuary's rarity is settled before this.)
  if (!candidates.length || (!great && rng() > spec.chance)) return null;
  const c = candidates[Math.floor(rng() * candidates.length)]!;
  const crossing = { c0: c - half, c1: c + half, w0: c - width / 2, w1: c + width / 2, height, ramp, great };
  // Up from the valley floor, level across, and down again.
  plan.profile.push({ c: crossing.c0 - ramp, h: 0 }, { c: crossing.c0, h: height }, { c: crossing.c1, h: height }, { c: crossing.c1 + ramp, h: 0 });
  return crossing;
}

export interface RiverCrossing {
  /** The bridge: brick arches over the banks from c0 to c1, iron girders over the water from w0 to w1, by chainage. */
  c0: number;
  c1: number;
  w0: number;
  w1: number;
  /** The rails' height there above the valley floor, m. */
  height: number;
  /** Where the girders' piers stand in the water, by chainage. */
  piers: number[];
  /** The river's banks, from the big river's north bank out north, and the chainages they leave it at. */
  west: Vec2[];
  east: Vec2[];
  m0: number;
  m1: number;
  /**
   * Over an estuary, a great bridge: steel trusses on tall piers, with a
   * swing span amid them for the ships, its two arms on a pivot pier. It's
   * `c0` to `c1`, the piers its ends rest on (both among `piers`).
   */
  great?: {
    swing: { c0: number; c1: number; pivot: number };
    /** The ships' channel, from its head up the valley, through the span to one side of its pivot, and away down the big river; and which point of it is under the bridge. */
    channel: Vec2[];
    under: number;
    /** The signals that guard it. */
    signals: SwingBridgeLayout;
  };
  /** How far south of the line the big river's south bank is at a chainage, m: opened out below an estuary. */
  southBank(c: number): number;
  waterLevel: number;
}

/**
 * The river's course: straight across under the bridge from the big river's
 * north bank, then wandering off north into the hills.
 */
function riverCourse(centreline: Network['centreline'], k: CrossingPlan, rng: Rng, docks: number): RiverCrossing {
  const mid = (k.w0 + k.w1) / 2;
  const width = k.w1 - k.w0;
  const at = centreline.reduce((a, p) => (Math.abs(p.chainage - mid) < Math.abs(a.chainage - mid) ? p : a));
  const f = { x: Math.cos(at.heading), z: Math.sin(at.heading) };
  // North: left of the line looking east.
  const n = { x: Math.sin(at.heading), z: -Math.cos(at.heading) };
  const [a1, a2] = [range(rng, 80, 140), range(rng, 30, 60)];
  const [l1, l2] = [range(rng, 320, 480), range(rng, 120, 180)];
  const [p1, p2] = [range(rng, 0, Math.PI * 2), range(rng, 0, Math.PI * 2)];
  const west: Vec2[] = [];
  const east: Vec2[] = [];
  let mouth = width / 2;
  for (let s = -DOCK.river.north; s <= CROSSING.north; s += 20) {
    const w = ease(250, 800, s);
    const u = s - 250;
    const wander = w * (a1 * (Math.sin(u / l1 + p1) - Math.sin(p1)) + a2 * (Math.sin(u / l2 + p2) - Math.sin(p2)));
    // A little wider as it comes down to the big river; an estuary, much.
    const wide = k.great
      ? 1 + (ESTUARY.mouth - 1) * (1 - ease(-DOCK.river.north, -30, s)) - (1 - ESTUARY.head) * ease(60, ESTUARY.headAt, s)
      : 1 + 0.15 * (1 - w);
    const half = (width / 2) * wide;
    if (s === -DOCK.river.north) mouth = half;
    const along = mid - at.chainage + wander;
    const c = { x: at.x + n.x * s + f.x * along, z: at.z + n.z * s + f.z * along };
    west.push({ x: c.x - f.x * half, z: c.z - f.z * half });
    east.push({ x: c.x + f.x * half, z: c.z + f.z * half });
  }
  const south = DOCK.river.south;
  const course = { c0: k.c0, c1: k.c1, w0: k.w0, w1: k.w1, height: k.height, west, east, m0: mid - mouth, m1: mid + mouth, waterLevel: DOCK.waterLevel };
  if (!k.great) {
    // Iron spans of 15–20 m between piers in the water.
    const spans = Math.max(2, Math.round(width / 18));
    const piers = Array.from({ length: spans - 1 }, (_, i) => k.w0 + ((i + 1) * width) / spans);
    return { ...course, piers, southBank: () => south };
  }
  // The swing span in the middle, over the channel, and fixed spans either side of it.
  const swing = { c0: mid - SWING_SPAN / 2, c1: mid + SWING_SPAN / 2, pivot: mid };
  const side = swing.c0 - k.w0;
  const spans = Math.max(1, Math.round(side / FIXED_SPAN));
  const west2 = Array.from({ length: spans }, (_, i) => k.w0 + ((i + 1) * side) / spans);
  const piers = [...west2, ...west2.map((c) => 2 * mid - c).reverse()];
  const channel = shipChannel(centreline, mid, west, east, docks);
  // (Its signals are sited once the line's laid.)
  return { ...course, piers, great: { swing, ...channel, signals: undefined as never }, southBank: (c) => south + ESTUARY.out * (1 - ease(ESTUARY.reach * 0.25, ESTUARY.reach, Math.abs(c - mid))) };
}

/** The docks' ships are followed this far beyond the last bridge, m. */
const SEAWARD = 1200;
const ease = (from: number, to: number, s: number) => {
  const t = Math.min(1, Math.max(0, (s - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How far east of the pivot ships pass, m: midway between it and the span's end. */
const CHANNEL_OFF = 19;

/**
 * The way ships take: down the middle of the estuary, through the swing
 * span's eastern side, out into the big river and along it towards the docks.
 */
function shipChannel(centreline: Network['centreline'], mid: number, west: Vec2[], east: Vec2[], docks: number): { channel: Vec2[]; under: number } {
  const line = (c: number, t: number): Vec2 => {
    const p = centreline.reduce((a, q) => (Math.abs(q.chainage - c) < Math.abs(a.chainage - c) ? q : a));
    const d = c - p.chainage;
    return { x: p.x + Math.cos(p.heading) * d - Math.sin(p.heading) * t, z: p.z + Math.sin(p.heading) * d + Math.cos(p.heading) * t };
  };
  const way = docks < mid ? -1 : 1;
  // Points well apart, and a smooth curve through them.
  const knots: Vec2[] = [];
  for (let s = 1200; s >= 300; s -= 100) {
    const k = Math.round((s + DOCK.river.north) / 20);
    knots.push({ x: (west[k]!.x + east[k]!.x) / 2, z: (west[k]!.z + east[k]!.z) / 2 });
  }
  for (const t of [-200, -100]) knots.push(line(mid + CHANNEL_OFF, t));
  const at = knots.length;
  for (const t of [0, 100, 200]) knots.push(line(mid + CHANNEL_OFF, t));
  for (const [a, t] of [[60, 310], [190, 390], [350, 410], [520, 380], [700, 320], [900, 265], [1100, 230], [1300, 210], [1500, 205]] as const) knots.push(line(mid + way * a, t));
  const channel: Vec2[] = [];
  let under = 0;
  for (let i = 0; i < knots.length - 1; i++) {
    if (i === at) under = channel.length;
    const p = [knots[Math.max(0, i - 1)]!, knots[i]!, knots[i + 1]!, knots[Math.min(knots.length - 1, i + 2)]!];
    for (let j = 0; j < 10; j++) {
      const u = j / 10;
      const f = (k: 'x' | 'z') => {
        const [a, b, c, d] = p.map((q) => q[k]) as [number, number, number, number];
        return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
      };
      channel.push({ x: f('x'), z: f('z') });
    }
  }
  channel.push(knots.at(-1)!);
  return { channel, under };
}

/** The big river where it's opened out below an estuary, bank to bank. */
function riverReach(centreline: Network['centreline'], r: RiverCrossing): Vec2[] {
  const mid = (r.w0 + r.w1) / 2;
  const line = centreline.filter((p) => Math.abs(p.chainage - mid) <= ESTUARY.reach);
  const bank = (p: Pose, t: number) => ({ x: p.x - Math.sin(p.heading) * t, z: p.z + Math.cos(p.heading) * t });
  return [...line.map((p) => bank(p, DOCK.river.north)), ...line.map((p) => bank(p, r.southBank(p.chainage))).reverse()];
}

// ---- Mineral branches ---------------------------------------------------------

/** A mineral branch as planned, before it's laid. */
interface MineralSite {
  /** P1's toe on the main, chainage. */
  toe: number;
  kind: WorksKind;
  /** The place name, and the works's: 'Hollinwood', 'Hollinwood Colliery'. */
  base: string;
  name: string;
  /** Along the main from the toe to where the single line reaches the works, and how far north of the main it is there, m. */
  along: number;
  offset: number;
}

const MINERAL = {
  /** Plain straight wanted on the main before the toe (the Down home) and after it (the legs, P2 and the Up home), m. */
  straightBefore: 80,
  straightAfter: 260,
  /** From a stretch of country's ends to the toe, and from the works to them: where the country's fully risen, m. */
  fromEnds: 1100,
  along: [1300, 2000],
  offset: [150, 230],
  /** Between one branch's works and the next one's junction, and between one junction's Down distant and the last's Up home, m. */
  apart: 300,
  /** Candidate toes are tried this far apart, m. */
  step: 25,
  /** The branch's home, and its distant, out along the single line from the lead, m. */
  home: 15,
  distant: 400,
  /** The works's track, along from where the single line reaches it: the far end of the run-round loop (P6's toe), the works sidings' length. */
  loopTo: 380,
  siding: 160,
} as const;
/** The works's track's whole length, along from the end of the single line, m. */
export const WORKS_LENGTH = MINERAL.loopTo + 27 + MINERAL.siding + 30;

/**
 * A large colliery's own line, in the works's frame, m: to the right of the
 * works sidings (`z`), by the washery's roads, to a second pit's and the
 * tip beyond. Its points' toes, and the ends of its roads.
 */
const PIT_LINE = {
  /** From the far end of the loop to its points off the works line, and how it curves away from there. */
  off: 10,
  turn: 0.3,
  z: 16,
  washery: 560,
  washeryEnd: 745,
  pit: 800,
  pitEnd: 960,
  tipEnd: 1010,
  engineEnd: 998,
  /** How far over from the line its groups of roads to the right lie, so that what stands astride them is clear of it. */
  over: 10.8,
  swing: 0.2,
  /** And its engine's road over from the tip's, with room between for her shed. */
  aside: 9.6,
  length: 1100,
  /** It's laid only where the line's this far from the main and the passenger branch, and the ground's no higher than this, m. */
  fromMain: 85,
  fromBranch: 160,
  above: 32,
} as const;

/**
 * A power station's ash line, laid out as a colliery's is: by the two ash
 * roads under the hoppers to the ash tip and the engine's road.
 */
const ASH_LINE = {
  off: PIT_LINE.off,
  z: PIT_LINE.z,
  over: PIT_LINE.over,
  /** Its points' toes, the middle of the hoppers, and the ends of its roads. */
  ash: 492,
  hopper: 636,
  ashEnd: 654,
  tip: 675,
  tipEnd: 878,
  engineEnd: 868,
  length: 920,
  /** The ground's level as far as this, under the tip. */
  level: 965,
} as const;
/**
 * A steelworks's two lines, in its frame, m: the iron line to the left of
 * the works sidings, by the ore roads and the blast furnaces, and the steel
 * line to the right, by the mills and the soaking pits. They end one each
 * side of the melting shop, the hot metal coming in by the one and the
 * ingots going out by the other.
 */
const STEELWORKS = {
  z: PIT_LINE.z,
  over: PIT_LINE.over,
  /** The iron line's points' toes, and its roads' ends. */
  ore: 530,
  oreEnd: 765,
  furnaces: 775,
  furnacesEnd: 1065,
  tip: 1040,
  tipEnd: 1240,
  /** The slag tip's road, how far over: the iron engines' shed is between it and the melting shop. */
  tipZ: PIT_LINE.z + PIT_LINE.over + PIT_LINE.aside,
  ironEngineEnd: 1229,
  /** The steel line's. */
  mills: 520,
  millsEnd: 800,
  pits: 815,
  pitsEnd: 1060,
  /** Where the steel engines' road opens out into two, so far apart, and the end of them in their shed. */
  shed: 1054,
  shedRoads: 6,
  shedEnd: 1142,
  /** Where both end, in the melting shop. */
  shopEnd: 1200,
  length: 1330,
  /** How far along the main from its junction it may be, how far north of the main, and how far either side of its own line its ground goes, m. */
  along: [800, 1100, 1500, 2000],
  offset: 210,
  north: -150,
  south: 100,
  shortOfLast: 950,
  /** The ground's no higher than this, m. */
  above: 32,
} as const;
/** The lines a works big enough for a railway of its own may have, by its kind. */
const OWN_LINES: Partial<Record<WorksKind, { length: number }>> = { colliery: PIT_LINE, powerStation: ASH_LINE };

/**
 * Where the mineral branches leave the main: two or three, each on a
 * level straight in the open country, at the spot where its course out to
 * the north (the valley side, the river being south) cuts least into the
 * hills, and clear of the others. Each serves a different kind of works.
 */
function planMinerals(plan: Plan, probe: Terrain, rng: Rng, used: Set<string>, crossing: CrossingPlan | null, among: readonly WorksKind[], inland = Infinity): MineralSite[] {
  const count = Math.min(among.length, chance(rng, 0.5) ? 3 : 2);
  const candidates: Array<{ toe: number; along: number; offset: number; cost: number }> = [];
  const lean = Math.tan(BRANCH_ANGLE);
  for (const [k0, k1] of plan.country) {
    const along = range(rng, MINERAL.along[0], MINERAL.along[1]);
    const offset = range(rng, MINERAL.offset[0], MINERAL.offset[1]);
    for (let toe = k0 + MINERAL.fromEnds; toe + along + WORKS_LENGTH < k1 - MINERAL.fromEnds; toe += MINERAL.step) {
      const straight = plan.pieces.some((p) => p.curvature === 0 && p.c0 <= toe - MINERAL.straightBefore && p.c0 + p.length >= toe + MINERAL.straightAfter);
      if (!straight) continue;
      // Not across the river's course, nor with its junction on the climb to the bridge.
      if (crossing && toe - 400 < crossing.c1 + crossing.ramp && toe + along + WORKS_LENGTH + 300 > crossing.c0 - crossing.ramp) continue;
      // None of the junction's points in a tunnel (its signals may be).
      let tunnel = false;
      for (let c = toe - 150; c <= toe + 350 && !tunnel; c += 25) tunnel = probe.inTunnel(c);
      if (tunnel) continue;
      // The highest ground on its way out and over the works.
      let cost = 0;
      for (let d = 0; d <= along + WORKS_LENGTH; d += 40) {
        const p = centreAt(plan.pieces, toe + d);
        for (const extra of d > along ? [-25, 0, 25] : [0]) {
          const t = Math.min(offset, d * lean) + extra;
          cost = Math.max(cost, probe.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t));
        }
      }
      candidates.push({ toe, along, offset, cost });
    }
  }
  candidates.sort((a, b) => a.cost - b.cost || a.toe - b.toe);
  // (On a line that leaves the sea for the mills, the first is there: a colliery.)
  const chosen = candidates.filter((c) => c.toe > inland).slice(0, 1);
  // One leaves beyond the last's works, so their courses can't cross; and its signals beyond the last's junction.
  const after = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
    a.toe > b.toe + b.along + WORKS_LENGTH + MINERAL.apart && a.toe + JUNCTION_SIGNAL_OFFSETS.downDistant > b.toe + JUNCTION_SIGNAL_OFFSETS.upHome + MINERAL.apart;
  for (const c of candidates) {
    if (chosen.length === count) break;
    if (chosen.every((o) => after(c, o) || after(o, c))) chosen.push(c);
  }
  // Each a different kind.
  const kinds: WorksKind[] = [...among];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
  }
  return chosen
    .sort((a, b) => a.toe - b.toe)
    .map((c, i) => {
      const base = placeName(rng, used, c.toe > inland);
      const kind = c.toe > inland && i === chosen.length - 1 ? 'colliery' : kinds[i]!;
      return { toe: c.toe, kind, base, name: `${base} ${WORKS_SUFFIX[kind]}`, along: c.along, offset: c.offset };
    });
}

/** The works there are to choose from at the ends of the mineral branches, among the mills and on the coast. */
const MILL_WORKS: readonly WorksKind[] = ['colliery', 'powerStation', 'brickworks', 'quarry'];
const COAST_WORKS: readonly WorksKind[] = ['brickworks', 'quarry'];

/**
 * Where a steelworks can stand, besides the other mineral branches and their
 * works: on a branch of its own off a level straight in the open country,
 * with room for the whole of it alongside the main, on the lowest ground
 * there is. Null if there's nowhere.
 */
function planSteelworks(plan: Plan, main: LineFrame, probe: Terrain, others: MineralSite[], crossing: CrossingPlan | null): Omit<MineralSite, 'base' | 'name'> | null {
  const S = STEELWORKS;
  let best: { toe: number; along: number; cost: number } | null = null;
  /** The main taken up by each of the others, with any line of its own. */
  const taken = others.map((o) => [o.toe, o.toe + o.along + Math.max(WORKS_LENGTH, OWN_LINES[o.kind]?.length ?? 0)] as const);
  for (const [i, [k0, k1]] of plan.country.entries()) {
    // Short of the last town by enough for the line across the country to come down to the main between.
    const end = k1 - (i === plan.country.length - 1 ? S.shortOfLast : 500);
    for (const along of S.along) {
      const all = along + S.length;
      for (let toe = k0 + MINERAL.fromEnds; toe + all < end; toe += 50) {
        if (!plan.pieces.some((p) => p.curvature === 0 && p.c0 <= toe - MINERAL.straightBefore && p.c0 + p.length >= toe + MINERAL.straightAfter)) continue;
        if (crossing && toe - 400 < crossing.c1 + crossing.ramp && toe + all + 300 > crossing.c0 - crossing.ramp) continue;
        // Clear of the others, and the signals at their junctions.
        if (!taken.every(([a, b]) => toe + all + 100 < a ? a + JUNCTION_SIGNAL_OFFSETS.downDistant > toe + JUNCTION_SIGNAL_OFFSETS.upHome + MINERAL.apart : toe > b + MINERAL.apart && toe + JUNCTION_SIGNAL_OFFSETS.downDistant > a + JUNCTION_SIGNAL_OFFSETS.upHome + MINERAL.apart)) continue;
        let tunnel = false;
        for (let c = toe - 150; c <= toe + 350 && !tunnel; c += 25) tunnel = probe.inTunnel(c);
        if (tunnel) continue;
        let cost = 0;
        for (let d = 0; d < along && cost < S.above; d += 40) {
          const p = centreAt(plan.pieces, toe + d);
          const t = Math.min(S.offset, d * Math.tan(BRANCH_ANGLE));
          cost = Math.max(cost, probe.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t));
        }
        const p = centreAt(plan.pieces, toe + along);
        const [cos, sin] = [Math.cos(p.heading), Math.sin(p.heading)];
        for (let x = 0; x <= S.length && cost < S.above; x += 50) {
          for (let z = S.north; z <= S.south; z += 50) {
            const across = z - S.offset;
            const q = { x: p.x + cos * x - sin * across, z: p.z + sin * x + cos * across };
            const f = main.locate(q.x, q.z);
            if (!f || f.t < PIT_LINE.fromMain) cost = Infinity;
            else cost = Math.max(cost, probe.heightAt(q.x, q.z));
          }
        }
        if (cost < S.above && cost < (best?.cost ?? Infinity)) best = { toe, along, cost };
      }
    }
  }
  return best && { toe: best.toe, along: best.along, offset: S.offset, kind: 'steelworks' };
}

/** Whether there's room beyond a works's sidings for a line of its own reaching `length` along, clear of the main, the passenger branches, the river and the next branch, and not too far into a hillside. */
function roomForLine(length: number, plan: Plan, main: LineFrame, ground: Terrain, m: MineralSite, next: MineralSite | undefined, crossing: CrossingPlan | null, branches: Array<Array<{ x: number; z: number }>>): boolean {
  const from = m.toe + m.along;
  const to = from + length;
  if (next && to + 100 > next.toe) return false;
  if (!plan.country.some(([k0, k1]) => from > k0 && to < k1 - 500)) return false;
  if (crossing && m.toe < crossing.c1 && to + 200 > crossing.c0 - crossing.ramp) return false;
  const p = centreAt(plan.pieces, from);
  const [cos, sin] = [Math.cos(p.heading), Math.sin(p.heading)];
  for (let x = 450; x <= length; x += 50) {
    for (const z of [-60, 0, 60]) {
      // Its frame is the main's here, `offset` north of it.
      const across = z - m.offset;
      const q = { x: p.x + cos * x - sin * across, z: p.z + sin * x + cos * across };
      const f = main.locate(q.x, q.z);
      if (!f || f.t < PIT_LINE.fromMain || ground.heightAt(q.x, q.z) > PIT_LINE.above) return false;
      if (branches.some((b) => b.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < PIT_LINE.fromBranch))) return false;
    }
  }
  return true;
}

/**
 * Lay a large colliery's own line, from its points off the works line
 * (`leg`, curving away to the right):
 *
 *     works   ═P7══ Works sidings 1, 2
 *     line ═P9                                     ═════════ Pit road 2
 *             ⟍                                  ⟋
 *               ══════P10═══════════════════P12═P13═════════ Pit road 1
 *                       ⟍══P11══ Washery coal  ⟍══P14══════ Tip
 *                             ⟍══ Washery dirt       ⟍═════ Engine road (in her shed)
 */
function layPitLine(track: Track, leg: TrackCursor, pre: string, xOf: (q: { x: number; z: number }) => number, crossTo: (c: TrackCursor, hand: 'left' | 'right', name: string) => TrackCursor): WorksRailway {
  const name = 'Colliery line';
  const out = swing(leg, PIT_LINE.turn, PIT_LINE.z, name);
  const to = (c: TrackCursor, x: number, road: string = name) => c.straight(x - xOf(c.pose), { name: road });
  const p10 = to(out, PIT_LINE.washery).points(`${pre}P10`, { hand: 'right', ...YARD_TURNOUT });
  const p11 = swing(p10.reverse, PIT_LINE.swing, PIT_LINE.over, 'Washery coal').straight(2, { name: 'Washery coal' }).points(`${pre}P11`, { hand: 'right', ...YARD_TURNOUT });
  const coal = to(p11.normal, PIT_LINE.washeryEnd, 'Washery coal');
  const dirt = to(crossTo(p11.reverse, 'right', 'Washery dirt'), PIT_LINE.washeryEnd, 'Washery dirt');
  const p12 = to(p10.normal, PIT_LINE.pit).points(`${pre}P12`, { hand: 'right', ...YARD_TURNOUT });
  const p13 = p12.normal.straight(5, { name }).points(`${pre}P13`, { hand: 'left', ...YARD_TURNOUT });
  const pit1 = to(p13.normal, PIT_LINE.pitEnd, 'Pit road 1');
  const pit2 = to(crossTo(p13.reverse, 'left', 'Pit road 2'), PIT_LINE.pitEnd, 'Pit road 2');
  const p14 = swing(p12.reverse, PIT_LINE.swing, PIT_LINE.over, 'Tip').straight(2, { name: 'Tip' }).points(`${pre}P14`, { hand: 'right', ...YARD_TURNOUT });
  const tip = to(p14.normal, PIT_LINE.tipEnd, 'Tip');
  const engine = to(swing(p14.reverse, PIT_LINE.swing, PIT_LINE.aside, 'Engine road'), PIT_LINE.engineEnd, 'Engine road');
  const [a, b, c, d, e] = [10, 11, 12, 13, 14].map((k) => `${pre}P${k}`) as [string, string, string, string, string];
  const road = internalRoad(track);
  return {
    roads: [
      road('Washery coal', coal, a, [[a, 'reverse'], [b, 'normal']]),
      road('Washery dirt', dirt, a, [[a, 'reverse'], [b, 'reverse']]),
      road('Pit road 1', pit1, c, [[a, 'normal'], [c, 'normal'], [d, 'normal']]),
      road('Pit road 2', pit2, c, [[a, 'normal'], [c, 'normal'], [d, 'reverse']]),
      road('Tip', tip, c, [[a, 'normal'], [c, 'reverse'], [e, 'normal']]),
      road('Engine road', engine, c, [[a, 'normal'], [c, 'reverse'], [e, 'reverse']]),
    ],
    length: PIT_LINE.length,
  };
}

/** Round to the right (or left) off some points' leg (or plain line), and back parallel with the sidings `over` from them. */
function swing(c: TrackCursor, turn: number, over: number, road: string, hand: 'left' | 'right' = 'right', off: 'points' | 'plain' = 'points'): TrackCursor {
  const { length: L, radius: R } = YARD_TURNOUT;
  const side = hand === 'right' ? 1 : -1;
  return c.curve(R, side * radToDeg(turn - (off === 'points' ? L / R : 0)), { name: road }).straight((over - 2 * R * (1 - Math.cos(turn))) / Math.sin(turn), { name: road }).curve(R, -side * radToDeg(turn), { name: road });
}

const internalRoad = (track: Track) => (called: string, end: TrackCursor, group: string, points: InternalRoad['points']): InternalRoad => ({ name: called, stand: toBuffers(track, end.openEnd!.seg), group, points });

/**
 * Lay a power station's ash line, from its points off the works line:
 *
 *     works   ═P7══ Works sidings 1, 2
 *     line ═P9
 *             ⟍
 *               ══════P10═══════════════⟍
 *                       ⟍══P11══ Ash road 1 ⟍══P12══════ Ash tip
 *                             ⟍══ Ash road 2      ⟍═════ Engine road
 */
function layAshLine(track: Track, leg: TrackCursor, pre: string, xOf: (q: { x: number; z: number }) => number, crossTo: (c: TrackCursor, hand: 'left' | 'right', name: string) => TrackCursor): WorksRailway {
  const name = 'Ash line';
  const to = (c: TrackCursor, x: number, road: string = name) => c.straight(x - xOf(c.pose), { name: road });
  const p10 = to(swing(leg, PIT_LINE.turn, ASH_LINE.z, name), ASH_LINE.ash).points(`${pre}P10`, { hand: 'right', ...YARD_TURNOUT });
  const p11 = swing(p10.reverse, PIT_LINE.swing, ASH_LINE.over, 'Ash road 1').straight(2, { name: 'Ash road 1' }).points(`${pre}P11`, { hand: 'right', ...YARD_TURNOUT });
  const ash1 = to(p11.normal, ASH_LINE.ashEnd, 'Ash road 1');
  const ash2 = to(crossTo(p11.reverse, 'right', 'Ash road 2'), ASH_LINE.ashEnd, 'Ash road 2');
  const round = swing(to(p10.normal, ASH_LINE.tip), PIT_LINE.swing, ASH_LINE.over, name, 'right', 'plain');
  const p12 = round.straight(2, { name }).points(`${pre}P12`, { hand: 'right', ...YARD_TURNOUT });
  const tip = to(p12.normal, ASH_LINE.tipEnd, 'Ash tip');
  const engine = to(swing(p12.reverse, PIT_LINE.swing, PIT_LINE.aside, 'Engine road'), ASH_LINE.engineEnd, 'Engine road');
  const [a, b, c] = [10, 11, 12].map((k) => `${pre}P${k}`) as [string, string, string];
  const road = internalRoad(track);
  return {
    roads: [
      road('Ash road 1', ash1, a, [[a, 'reverse'], [b, 'normal']]),
      road('Ash road 2', ash2, a, [[a, 'reverse'], [b, 'reverse']]),
      road('Ash tip', tip, c, [[a, 'normal'], [c, 'normal']]),
      road('Engine road', engine, c, [[a, 'normal'], [c, 'reverse']]),
    ],
    length: ASH_LINE.length,
  };
}

/**
 * Lay a steelworks's two lines, from their points off the works line: on
 * each, pairs of roads off to the side away from the sidings, all opening
 * back the way they came, and the line itself on into the melting shop.
 *
 *                       ⟋══ Slag road          ⟋══ Slag tip
 *            ⟋══ Ore 2 ⟋═══ Iron road         ⟋═══ Engine road
 *           ⟋═══ Ore 1 ⟋                     ⟋
 *     iron ═══════════════════════════════════════════ Hot metal road
 *     line                                                (melting shop)
 *     steel ══════════════════════════════════════════ Casting road
 *     line  ⟍═══ Plate road  ⟍═══ Pits road
 *            ⟍══ Rail road    ⟍══ Engine road ⟍══ (her shed, of two roads)
 */
function laySteelLines(
  track: Track,
  legs: { iron: TrackCursor; steel: TrackCursor },
  pre: string,
  xOf: (q: { x: number; z: number }) => number,
  crossTo: (c: TrackCursor, hand: 'left' | 'right', name: string) => TrackCursor,
): { iron: WorksRailway; steel: WorksRailway; spare?: TrackPosition } {
  const S = STEELWORKS;
  const road = internalRoad(track);
  let k = 10;
  let spare: TrackPosition | undefined;
  /** One of the lines, its pairs of roads off it in order: each pair's toe, end and names. */
  const lay = (leg: TrackCursor, hand: 'left' | 'right', name: string, last: string, pairs: Array<[toe: number, end: number, near: string, far: string, apart?: { over: number; end: number }]>): WorksRailway => {
    const to = (c: TrackCursor, x: number, called: string) => c.straight(x - xOf(c.pose), { name: called });
    let line = swing(leg, PIT_LINE.turn, S.z, name, hand);
    const roads: InternalRoad[] = [];
    const past: InternalRoad['points'] = [];
    for (const [toe, end, near, far, apart] of pairs) {
      const [a, b] = [`${pre}P${++k}`, `${pre}P${++k}`];
      const off = to(line, toe, name).points(a, { hand, ...YARD_TURNOUT });
      const fork = swing(off.reverse, PIT_LINE.swing, S.over, near, hand).straight(2, { name: near }).points(b, { hand, ...YARD_TURNOUT });
      roads.push(road(near, to(fork.normal, end, near), a, [...past, [a, 'reverse'], [b, 'normal']]));
      if (far === 'Steel engine road') {
        // On past the end of the pits, and into two roads of a shed.
        const shed = to(crossTo(fork.reverse, hand, far), S.shed, far).points(`${pre}P${k + 1}`, { hand, ...YARD_TURNOUT });
        roads.push(road(far, to(shed.normal, S.shedEnd, far), a, [...past, [a, 'reverse'], [b, 'reverse'], [`${pre}P${k + 1}`, 'normal']]));
        spare = toBuffers(track, to(swing(shed.reverse, PIT_LINE.swing, S.shedRoads, 'Steel shed road 2', hand), S.shedEnd, 'Steel shed road 2').openEnd!.seg);
      } else {
        const over = apart ? swing(fork.reverse, PIT_LINE.swing, apart.over, far, hand) : crossTo(fork.reverse, hand, far);
        roads.push(road(far, to(over, apart?.end ?? end, far), a, [...past, [a, 'reverse'], [b, 'reverse']]));
      }
      past.push([a, 'normal']);
      line = off.normal;
    }
    roads.push(road(last, to(line, S.shopEnd, last), past.at(-1)![0], [...past]));
    return { roads, length: S.length };
  };
  const iron = lay(legs.iron, 'left', 'Iron line', 'Hot metal road', [
    [S.ore, S.oreEnd, 'Ore road 1', 'Ore road 2'],
    [S.furnaces, S.furnacesEnd, 'Iron road', 'Slag road'],
    [S.tip, S.ironEngineEnd, 'Iron engine road', 'Slag tip', { over: PIT_LINE.aside, end: S.tipEnd }],
  ]);
  const steel = lay(legs.steel, 'right', 'Steel line', 'Casting road', [
    [S.mills, S.millsEnd, 'Plate road', 'Rail road'],
    [S.pits, S.pitsEnd, 'Pits road', 'Steel engine road'],
  ]);
  return { iron, steel, ...(spare ? { spare } : {}) };
}

/**
 * Lay a mineral branch from its junction's legs: the lead where the two
 * come together, the single line out across the country, and the works's
 * track. At the works, looking on out along the line:
 *
 *                 ═══════════════════ Road 3 (dead end, loads waiting)
 *               P8
 *              ⟋ ═══════════════════════════⟍  Road 2 (the run-round loop)
 *     single ═P5═══════════════════════════════P6══ works line ═P7══ Works siding 1
 *     line                  Road 1                               ⟍══ Works siding 2
 *
 * Its points are worked by hand: the line's worked by one engine in steam.
 */
function layMineral(
  track: Track,
  rng: Rng,
  used: Set<string>,
  m: MineralSite,
  legs: { down?: TrackCursor; up?: TrackCursor },
  plan: Plan,
  frame: LineFrame,
  down: LaidLine['at'],
  up: LaidLine['at'],
  /** A large works, with a line of its own on from its sidings. */
  large = false,
): { mineral: NetworkMineral; places: Place[]; works: WorksSite; cuts: Cut[] } {
  const firstSeg = track.segments.length;
  const pre = `${initials(m.base)} `;
  const lineName = `${m.name} branch`;
  const junction = `${m.base} Junction`;
  const { length: L, radius: R } = YARD_TURNOUT;
  const crossing = radToDeg(L / R);
  /** From a yard turnout's diverging leg, over to a line TRACK_SPACING across and on parallel. */
  const crossTo = (c: TrackCursor, hand: 'left' | 'right', name: string) =>
    c.straight(CROSSOVER.diagonal, { name }).curve(R, hand === 'right' ? -crossing : crossing, { name });
  const meet = (a: TrackCursor, b: TrackCursor, what: string) => {
    const gap = Math.hypot(a.pose.x - b.pose.x, a.pose.z - b.pose.z);
    if (gap > 0.01) throw new Error(`${m.name}: ${what} misses by ${gap.toFixed(3)} m`);
    track.connect(a.openEnd!, b.openEnd!);
  };

  // The two lines out of the junction, abreast; then the lead, laid from the
  // Down's line with its toe out along the branch, its diverging leg
  // crossing over to meet the Up's.
  let d = legs.down!;
  let u = legs.up!;
  const h = d.pose.heading;
  const lag = (u.pose.x - d.pose.x) * Math.cos(h) + (u.pose.z - d.pose.z) * Math.sin(h);
  if (lag < 0) u = u.straight(-lag, { name: lineName });
  else if (lag > 0) d = d.straight(lag, { name: lineName });
  const lead = layFacingPoints(d.straight(CROSSOVER.span - L, { name: lineName }), `${pre}P3`, { hand: 'left', ...YARD_TURNOUT }, lineName);
  meet(crossTo(lead.leg, 'left', lineName), u, 'the lead');

  // The single line: out across the country to the works, well north of the main.
  const start: Pose = { ...lead.line.pose, y: 0 };
  const endAt = centreAt(plan.pieces, m.toe + m.along);
  const end: Pose = { x: endAt.x + Math.sin(endAt.heading) * m.offset, y: 0, z: endAt.z - Math.cos(endAt.heading) * m.offset, heading: endAt.heading };
  // By the shortest way there of an arc, a straight and an arc: the easiest curves that keep it clear of the main.
  let route: Plan | null = null;
  let worst = Infinity;
  for (const radius of [900, 700, 550, 450, 350]) {
    const pieces: Piece[] = [];
    let pose = start;
    let c = 0;
    for (const q of finish(start, end, radius).pieces) {
      pieces.push({ c0: c, length: q.length, curvature: q.curvature, start: pose });
      pose = poseAlong(geometry(pose, q.length, q.curvature), q.length);
      c += q.length;
    }
    const tried: Plan = { pieces, length: c, profile: [{ c: 0, h: 0 }, { c, h: 0 }], features: [], towns: [], country: [] };
    let off = c > m.along * 1.4 ? 1000 : 0;
    for (let d = 200; d <= c; d += 20) {
      const p = centreAt(pieces, d);
      const f = frame.locate(p.x, p.z);
      if (!f || f.t < 35 || f.t > m.offset + 120) off++;
    }
    if (off < worst) [route, worst] = [tried, off];
    if (worst === 0) break;
  }
  const line = layLine(track, splitAtGrades(route!), 0, lineName, 'forward', []);
  track.connect(lead.line.openEnd!, line.first);

  // The works, in its own frame: x on along the line, z to the right.
  const E = line.last.pose;
  const fw = { x: Math.cos(E.heading), z: Math.sin(E.heading) };
  const rt = rightOf(E.heading);
  const at = (x: number, z: number): Pose => ({ x: E.x + fw.x * x + rt.x * z, y: 0, z: E.z + fw.z * x + rt.z * z, heading: E.heading });
  const X = CROSSOVER.span;
  const p5 = line.last.points(`${pre}P5`, { hand: 'left', ...YARD_TURNOUT });
  const p8 = crossTo(p5.reverse, 'left', 'Road 2').points(`${pre}P8`, { hand: 'left', ...YARD_TURNOUT });
  const road3 = crossTo(p8.reverse, 'left', 'Road 3').straight(MINERAL.loopTo - 3 * X - 15, { name: 'Road 3' });
  const road2 = p8.normal.straight(MINERAL.loopTo - 2 * X - L, { name: 'Road 2' });
  const road1 = p5.normal.straight(MINERAL.loopTo - 2 * L, { name: 'Road 1' });
  const p6 = layFacingPoints(road1, `${pre}P6`, { hand: 'right', ...YARD_TURNOUT }, 'Works line');
  meet(road2, crossTo(p6.leg, 'right', 'Road 2'), 'the run-round loop');
  // A large works's own line leaves between the loop and the works sidings.
  const p9 = large ? p6.line.straight(PIT_LINE.off, { name: 'Works line' }).points(`${pre}P9`, { hand: 'right', ...YARD_TURNOUT }) : null;
  // (A steelworks's other line, the other way.)
  const p10 = p9 && m.kind === 'steelworks' ? p9.normal.straight(2, { name: 'Works line' }).points(`${pre}P10`, { hand: 'left', ...YARD_TURNOUT }) : null;
  const p7 = (p10 ? p10.normal.straight(2, { name: 'Works line' }) : p9 ? p9.normal : p6.line.straight(25, { name: 'Works line' })).points(`${pre}P7`, { hand: 'right', ...YARD_TURNOUT });
  const siding1 = p7.normal.straight(MINERAL.siding, { name: 'Works siding 1' });
  const over = crossTo(p7.reverse, 'right', 'Works siding 2');
  /** Along the works's frame. */
  const xOf = (q: { x: number; z: number }) => (q.x - E.x) * fw.x + (q.z - E.z) * fw.z;
  const sidingsFrom = xOf(over.pose);
  const siding2 = over.straight(MINERAL.siding - X, { name: 'Works siding 2' });
  const steelworks = p9 && p10 ? laySteelLines(track, { iron: p10.reverse, steel: p9.reverse }, pre, xOf, crossTo) : undefined;
  const internal = p9 && !p10 ? (m.kind === 'powerStation' ? layAshLine : layPitLine)(track, p9.reverse, pre, xOf, crossTo) : undefined;
  const reach = internal?.length ?? steelworks?.iron.length ?? WORKS_LENGTH;

  // The signals: the main's as at a double junction, the branch's home and distant on the single line.
  const t = m.toe;
  const plain = (lineAt: LaidLine['at'], c: number, facing: Direction) => {
    for (const dd of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100]) {
      try {
        return lineAt(c + dd, facing);
      } catch {
        // Points there: try a little further.
      }
    }
    throw new Error(`${junction}: no plain line near ${c.toFixed(0)}`);
  };
  const o = JUNCTION_SIGNAL_OFFSETS;
  const mid = centreAt(plan.pieces, t + 40);
  const side = rightOf(mid.heading);
  const layout: DoubleJunction = {
    points: { facing: `${pre}P1`, trailing: `${pre}P2`, lead: `${pre}P3` },
    sites: {
      downDistant: plain(down, t + o.downDistant, 1),
      downHome: down(t + o.downHome, 1),
      upHome: up(t + o.upHome, -1),
      upDistant: plain(up, t + o.upDistant, -1),
      branchHome: line.at(MINERAL.home, -1),
      branchDistant: line.at(Math.min(MINERAL.distant, route!.length - 60), -1),
    },
    // Beside the Up main, across from where the branch leaves.
    box: { x: mid.x + side.x * (HALF + 7), z: mid.z + side.z * (HALF + 7), heading: mid.heading },
  };

  const centreline: NetworkMineral['centreline'] = [];
  for (let c = 0; c <= route!.length; c += 5) centreline.push({ ...centreAt(route!.pieces, c), y: 0, chainage: c });
  for (let x = 5; x <= reach; x += 5) centreline.push({ ...at(x, 0), chainage: route!.length + x });

  // The ground cut down along all of it, and level over the works.
  const cuts: Cut[] = [];
  for (const seg of track.segments) {
    if (seg.id < firstSeg && seg.name !== lineName) continue;
    for (let s = 0; s <= seg.length; s += 5) {
      const p = poseAlong(seg.geometry, Math.min(s, seg.length));
      cuts.push({ x: p.x, z: p.z, w: CUTTING_HALF_WIDTH });
    }
  }
  for (let x = -20; x <= reach + 20; x += 10) for (let z = -40; z <= 30; z += 10) cuts.push({ ...at(x, z), w: 10 });

  // The works itself, about its sidings.
  const works = planWorks(m.kind, { at, heading: E.heading, loop: MINERAL.loopTo, sidings: [sidingsFrom, xOf(siding1.pose)], spacing: TRACK_SPACING }, rng);
  if (steelworks) {
    const more = planSteelPlant({ at, heading: E.heading, spacing: TRACK_SPACING, sidings: [sidingsFrom, xOf(siding1.pose)], line: STEELWORKS }, rng);
    for (const k of ['buildings', 'structures', 'chimneys', 'vents', 'powerLines', 'cuts', 'knolls'] as const) (works[k] as unknown[]).push(...more[k]);
  }
  if (internal) {
    const about = { at, heading: E.heading, spacing: TRACK_SPACING, sidings: [sidingsFrom, xOf(siding1.pose)] as [number, number] };
    const more = m.kind === 'powerStation' ? planAshPlant({ ...about, line: ASH_LINE }, mulberry32(Math.round(m.toe * 7) >>> 0)) : planSecondPit({ ...about, line: PIT_LINE }, mulberry32(Math.round(m.toe * 7) >>> 0));
    for (const k of ['buildings', 'structures', 'chimneys', 'vents', 'powerLines', 'cuts', 'knolls'] as const) (works[k] as unknown[]).push(...more[k]);
  }
  cuts.push(...works.cuts);

  // Where its own engines are kept, over the ends of their roads.
  const zOf = (q: { x: number; z: number }) => (q.x - E.x) * rt.x + (q.z - E.z) * rt.z;
  const sites: StablingSite[] = [];
  const stabled = (w: WorksRailway, side: 1 | -1, spare?: TrackPosition): WorksRailway => {
    const { stand } = w.roads.find((r) => /ngine road$/.test(r.name))!;
    const end = track.move(stand, 100).position;
    const p = track.poseAt(end);
    const road = (back: number): Pose => {
      const q = track.poseAt(track.move({ ...stand, dir: -stand.dir as Direction }, back).position);
      return { ...q, heading: q.heading + Math.PI };
    };
    const site: StablingSite = { end: xOf(p), z: zOf(p), side, ...(spare ? { second: zOf(track.poseAt(spare)) } : {}) };
    const { structures, stabling } = planStabling(site, at, road);
    sites.push(site);
    works.structures.push(...structures);
    return { ...w, stabling: spare ? { ...stabling, spare } : stabling };
  };
  const own = internal && stabled(internal, 1);
  const lines = steelworks && { iron: stabled(steelworks.iron, 1), steel: stabled(steelworks.steel, -1, steelworks.spare) };

  // And its outbuildings, wherever there's room on the level.
  const rails = track.segments.filter((g) => g.id >= firstSeg).flatMap((g) => Array.from({ length: Math.ceil(g.length / 3) + 1 }, (_, k) => poseAlong(g.geometry, Math.min(g.length, k * 3)))).map((p) => ({ x: xOf(p), z: zOf(p) })).filter((p) => p.x > -60);
  const flat = new Set(works.cuts.filter((q) => q.floor === undefined && q.slope === undefined).map((q) => `${Math.round(xOf(q) / 10)},${Math.round(zOf(q) / 10)}`));
  const more = planOutbuildings(
    {
      kind: m.kind,
      at,
      rails,
      level: (x, z) => flat.has(`${Math.round(x / 10)},${Math.round(z / 10)}`),
      sidings: [sidingsFrom, xOf(siding1.pose)],
      length: reach,
      // (The iron engines' is hemmed in by the melting shop and the slag tip.)
      sheds: sites.filter((s) => !(steelworks && s.z < 0)).map((s) => ({ x: s.end - 12, z: s.second ?? s.z, half: 3, side: 1 })),
    },
    works,
    mulberry32((Math.round(m.toe * 11) ^ 0x51ed) >>> 0),
  );
  works.buildings.push(...more.buildings);
  works.vents.push(...more.vents);

  const along = (s: TrackCursor) => ({ seg: s.openEnd!.seg, s: Math.max(0, track.segment(s.openEnd!.seg).length - 6), dir: 1 as Direction });
  const places: Place[] = [
    place(junction, 'junction', t, [
      { name: 'Down main', at: down(t - 20, 1) },
      { name: 'Branch', at: layout.sites.branchHome },
    ]),
    place(m.name, 'works', t + m.along, [
      { name: 'Road 1', at: along(road1) },
      { name: 'Road 2', at: along(road2) },
      { name: 'Road 3', at: toBuffers(track, road3.openEnd!.seg) },
      { name: 'Works siding 1', at: toBuffers(track, siding1.openEnd!.seg) },
      { name: 'Works siding 2', at: toBuffers(track, siding2.openEnd!.seg) },
    ], m.name),
  ];
  return {
    mineral: {
      name: m.name,
      kind: m.kind,
      junction,
      chainage: t,
      layout,
      description: `main:${placeId(m.name)}`,
      centreline,
      works: E,
      exchange: { west: `${pre}P5`, road3: `${pre}P8`, east: `${pre}P6` },
      length: route!.length,
      ...(m.kind === 'powerStation' ? { tippler: { seg: siding1.openEnd!.seg, s: sidingsFrom + TIPPLER_ALONG - xOf(p7.normal.pose), dir: 1 } } : {}),
      ...(own ? { internal: own } : {}),
      ...(lines ? { steelworks: lines } : {}),
    },
    places,
    works,
    cuts,
  };
}

// ---- Planning the line -------------------------------------------------------

/**
 * The main line: from the terminus out east across the city, past two
 * yards, the junction, the docks and a marshalling yard towards the city's
 * edge, and two stations; then through open
 * country to a small town with a station and a yard, and on to a second
 * large town with two of each.
 */
function planLine(rng: Rng, used: Set<string>, region: Region): Plan {
  return planRoute(rng, {
    start: { x: 0, y: 0, z: range(rng, -120, 120), heading: range(rng, -0.12, 0.12) },
    terminus: true,
    features: region.features(rng),
    used,
  });
}

/**
 * Plan a route: its course as pieces of straight and curve, its level
 * profile, and where its features lie. Between features the line wanders a
 * little, curving back towards the straight line from its start to its end
 * (or to the line z = 0 when it has no end); with an end, it's brought round
 * on to the end pose at the last.
 */
export function planRoute(rng: Rng, spec: RouteSpec): Plan {
  const level = spec.level ?? false;
  const pieces: Piece[] = [];
  let pose: Pose = { ...spec.start, y: 0 };
  let c = 0;
  const add = (length: number, curvature: number) => {
    if (length < 1e-6) return;
    pieces.push({ c0: c, length, curvature, start: pose });
    pose = poseAlong(geometry(pose, length, curvature), length);
    c += length;
  };
  // The line the route keeps to: from start to end, or along z = 0 heading east.
  const end = spec.end;
  const ref = end ? { x: spec.start.x, z: spec.start.z, h: Math.atan2(end.z - spec.start.z, end.x - spec.start.x) } : { x: 0, z: 0, h: 0 };
  /** A curve towards a new heading, drawing the line back towards the reference line. */
  const curve = () => {
    const lateral = -(pose.x - ref.x) * Math.sin(ref.h) + (pose.z - ref.z) * Math.cos(ref.h);
    const target = ref.h + clamp(-lateral / 900 + range(rng, -0.25, 0.25), -0.32, 0.32);
    let angle = target - pose.heading;
    while (angle > Math.PI) angle -= 2 * Math.PI;
    while (angle < -Math.PI) angle += 2 * Math.PI;
    if (Math.abs(angle) < 0.03) return;
    const radius = range(rng, 700, 1500);
    add(radius * Math.abs(angle), Math.sign(angle) / radius);
  };
  /** Curves and straights between features, at least `min` long. */
  const link = (min: number) => {
    const start = c;
    add(range(rng, 40, 120), 0);
    const curves = intRange(rng, 1, 2);
    for (let i = 0; i < curves; i++) {
      curve();
      add(range(rng, 60, 200), 0);
    }
    add(min - (c - start), 0);
  };

  const used = spec.used ?? new Set<string>();
  /** Come to the mills. */
  let mills = false;
  const name = () => placeName(rng, used, mills);

  const features: Feature[] = [];
  const profile: Plan['profile'] = [{ c: 0, h: 0 }];
  let lastHeight = 0;
  /** Rise or fall from the last feature's level to `h`, in the middle of the link just laid. */
  const ramp = (from: number, h: number) => {
    if (h === lastHeight) return;
    const mid = (from + c) / 2;
    const half = (Math.abs(h - lastHeight) * RAMP) / 2;
    profile.push({ c: mid - half, h: lastHeight }, { c: mid + half, h });
    lastHeight = h;
  };
  const rampRoom = (h: number) => Math.abs(h - lastHeight) * RAMP + 80;

  // The terminus and its engine shed on a long straight, then room before the
  // first feature for its distant signal and the approach to it.
  let terminus: string | undefined;
  const towns: Town[] = [];
  const country: Array<[number, number]> = [];
  let town: Town;
  if (spec.terminus) {
    const n = name();
    terminus = `${n} ${pick(rng, TERMINUS_SUFFIX)}`;
    town = { name: n, size: 'large', c0: 0, c1: 0 };
    add(TERMINUS.straight, 0);
    link(800);
  } else {
    town = { name: name(), size: 'large', c0: 0, c1: 0 };
    link(600);
  }
  /** The next station's name: a new town's first is named for the town. */
  let townStation: string | null = null;
  // After open country, the next feature needs no link of its own.
  let afterCountry = false;
  spec.features.forEach((spec, i) => {
    if (typeof spec !== 'string') {
      // Open country: the town ends, the line wanders across the valley floor
      // in long straights and easy curves, and the next town begins.
      town.c1 = c;
      towns.push(town);
      const from = c;
      add(range(rng, 200, 500), 0);
      while (c - from < spec.country - 1500) {
        curve();
        add(range(rng, 600, 1800), 0);
      }
      add(Math.max(0, spec.country - (c - from)), 0);
      // Down to the valley floor as soon as it's out of the town, on an embankment: not halfway across the country.
      if (lastHeight !== 0) {
        profile.push({ c: from, h: lastHeight }, { c: from + Math.abs(lastHeight) * RAMP, h: 0 });
        lastHeight = 0;
      }
      // Over the hills, if it's to go over them: a steady climb to a summit half way, and down the other side.
      if (spec.summit) {
        const mid = (from + c) / 2;
        const climb = spec.summit * RAMP;
        profile.push({ c: mid - SUMMIT_LEVEL / 2 - climb, h: 0 }, { c: mid - SUMMIT_LEVEL / 2, h: spec.summit }, { c: mid + SUMMIT_LEVEL / 2, h: spec.summit }, { c: mid + SUMMIT_LEVEL / 2 + climb, h: 0 });
      }
      profile.push({ c, h: 0 });
      country.push([from, c]);
      mills = spec.mills === true;
      const n = name();
      town = { name: n, size: spec.town, c0: c, c1: 0, ...(mills ? { kind: 'mill' as const } : {}) };
      townStation = n;
      afterCountry = true;
      return;
    }
    const kind = spec;
    const height = kind === 'station' && !level && chance(rng, 0.65) ? VIADUCT_HEIGHT : 0;
    // (A junction out in the country has its distant out in it too.)
    const out = afterCountry && kind === 'junction';
    const linkLength = Math.max(kind === 'station' ? 200 : out ? 100 : kind === 'junction' ? JUNCTION_LINK : 320, rampRoom(height));
    if (i > 0) {
      const from = c;
      // Out of the country, room enough for the first feature's signals and the climb to it.
      link(afterCountry && !out ? Math.max(linkLength, 600) : linkLength);
      ramp(from, height);
    }
    afterCountry = false;
    const c0 = c;
    profile.push({ c: c0, h: height });
    if (kind === 'yard') {
      add(YARD_STRAIGHT, 0);
      features.push({ kind, c0, toe: c0 + YARD_LENGTH_BEFORE_TOE, name: name() });
    } else if (kind === 'marshalling') {
      // Out on the edge of town, where there was room for it.
      add(MARSHALLING_STRAIGHT, 0);
      features.push({ kind: 'yard', c0, toe: c0 + yardLengthBeforeToe(MARSHALLING_YARD), name: name(), marshalling: true });
    } else if (kind === 'junction') {
      add(JUNCTION_STRAIGHT, 0);
      features.push({ kind, c0, toe: c0 + JUNCTION_TOE, name: name() });
    } else if (kind === 'docks') {
      // Low-lying, and straight past the whole basin.
      add(DOCK.straight, 0);
      features.push({ kind, c0, name: name() });
    } else {
      add(STATION_STRAIGHT, 0);
      const n = townStation ?? name();
      townStation = null;
      features.push({ kind, c0, height, name: `${n}${pick(rng, STATION_SUFFIX)}` });
    }
    profile.push({ c, h: height });
  });
  // Down to the ground again, and on: out of the city, or round on to the end.
  const from = c;
  if (end) {
    const need = Math.max(spec.outro ?? 250, rampRoom(0));
    let path = finish(pose, end, FINISH_RADIUS);
    if (path.length < need) {
      add(need - path.length, 0);
      path = finish(pose, end, FINISH_RADIUS);
    }
    for (const p of path.pieces) add(p.length, p.curvature);
    ramp(from, 0);
    profile.push({ c, h: 0 });
    towns.push({ ...town, c1: c });
    return { pieces, length: c, profile, features, towns, country, ...(terminus ? { terminus } : {}) };
  }
  link(Math.max(250, rampRoom(0)));
  ramp(from, 0);
  add(300, 0);
  profile.push({ c, h: 0 });
  towns.push({ ...town, c1: c });
  // Centre the line on the origin.
  const shift = -pose.x / 2;
  for (const p of pieces) p.start = { ...p.start, x: p.start.x + shift };
  return { pieces, length: c, profile, features, towns, country, ...(terminus ? { terminus } : {}) };
}

/**
 * The shortest way from `a` to `b` by an arc, a straight and an arc of
 * radius `r` (a Dubins path), as pieces to lay. Each candidate is laid out
 * and kept only if it really arrives at `b`.
 */
export function finish(a: Pose, b: Pose, r: number): { length: number; pieces: Array<{ length: number; curvature: number }> } {
  const mod = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz) / r;
  const theta = Math.atan2(dz, dx);
  const al = mod(a.heading - theta);
  const be = mod(b.heading - theta);
  const sa = Math.sin(al);
  const sb = Math.sin(be);
  const ca = Math.cos(al);
  const cb = Math.cos(be);
  const cab = Math.cos(al - be);
  // [first turn, straight, second turn] in units of r; turns signed +1 (heading increasing) or -1.
  const candidates: Array<[number, number, number, number, number]> = [];
  {
    const p2 = 2 + d * d - 2 * cab + 2 * d * (sa - sb);
    if (p2 >= 0) {
      const tmp = Math.atan2(cb - ca, d + sa - sb);
      candidates.push([mod(-al + tmp), Math.sqrt(p2), mod(be - tmp), 1, 1]);
    }
  }
  {
    const p2 = 2 + d * d - 2 * cab + 2 * d * (sb - sa);
    if (p2 >= 0) {
      const tmp = Math.atan2(ca - cb, d - sa + sb);
      candidates.push([mod(al - tmp), Math.sqrt(p2), mod(-be + tmp), -1, -1]);
    }
  }
  {
    const p2 = -2 + d * d + 2 * cab + 2 * d * (sa + sb);
    if (p2 >= 0) {
      const p = Math.sqrt(p2);
      const tmp = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p);
      candidates.push([mod(-al + tmp), p, mod(-mod(be) + tmp), 1, -1]);
    }
  }
  {
    const p2 = -2 + d * d + 2 * cab - 2 * d * (sa + sb);
    if (p2 >= 0) {
      const p = Math.sqrt(p2);
      const tmp = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p);
      candidates.push([mod(al - tmp), p, mod(be - tmp), -1, 1]);
    }
  }
  let best: { length: number; pieces: Array<{ length: number; curvature: number }> } | null = null;
  for (const [t, p, q, k1, k2] of candidates) {
    const pieces = [
      { length: t * r, curvature: k1 / r },
      { length: p * r, curvature: 0 },
      { length: q * r, curvature: k2 / r },
    ].filter((x) => x.length > 1e-9);
    let at: Pose = { ...a, y: 0 };
    for (const x of pieces) at = poseAlong(geometry(at, x.length, x.curvature), x.length);
    const off = Math.hypot(at.x - b.x, at.z - b.z);
    const turn = Math.abs(Math.atan2(Math.sin(at.heading - b.heading), Math.cos(at.heading - b.heading)));
    if (off > 1e-6 * Math.max(1, d * r) || turn > 1e-9) continue;
    const length = (t + p + q) * r;
    if (!best || length < best.length) best = { length, pieces };
  }
  if (!best) throw new Error('No way round on to the end pose');
  return best;
}

const FIRST = ['Black', 'Mill', 'Stone', 'Ash', 'Bram', 'Thorn', 'Kirk', 'Craig', 'Hollin', 'Moss', 'Cold', 'Clay', 'Brad', 'Rush', 'Whin', 'Pol'];
const SECOND = ['brook', 'gate', 'field', 'ley', 'hill', 'side', 'bank', 'burn', 'cross', 'haugh', 'wood', 'shaw', 'mount', 'lee'];
/** The coast's names, in two halves as well. */
const COAST_FIRST = ['Pen', 'Tre', 'Pol', 'Lan', 'Ros', 'Port', 'Car', 'Bos', 'Mar', 'Sal', 'Wen', 'Nan', 'Hel', 'Gwen', 'Dun', 'Kel'];
const COAST_SECOND = ['garrow', 'hallow', 'combe', 'mouth', 'withen', 'porth', 'rennor', 'veor', 'sands', 'neath', 'ivey', 'keigh', 'zeal', 'lowen'];

/** The names taken so far on a coast, whose places are called after its own fashion. */
class CoastNames extends Set<string> {}
/** A set of names to try a route with, the ones taken in it. */
const namesFrom = (used: Set<string>) => (used instanceof CoastNames ? new CoastNames(used) : new Set(used));
const STATION_SUFFIX = ['', ' Road', ' Street', ' Central', ' Bridge'];

/** A place's name: every place a different one, with different initials (they prefix its points). `mills`: one away from the coast's. */
function placeName(rng: Rng, used: Set<string>, mills = false): string {
  for (;;) {
    const n = used instanceof CoastNames && !mills ? pick(rng, COAST_FIRST) + pick(rng, COAST_SECOND) : pick(rng, FIRST) + pick(rng, SECOND);
    if (!used.has(n) && !used.has(initials(n))) {
      used.add(n).add(initials(n));
      return n;
    }
  }
}

/** Two letters for a name's points: "Millgate" → "MG". */
function initials(name: string): string {
  const second = SECOND.find((s) => name.toLowerCase().endsWith(s)) ?? COAST_SECOND.find((s) => name.toLowerCase().endsWith(s));
  return (name[0]! + (second ? second[0]! : name[1]!)).toUpperCase();
}

/** Formation height along the line: straight between the profile's points. */
function profileFunction(profile: Plan['profile']): (c: number) => number {
  const pts = [...profile].sort((a, b) => a.c - b.c);
  return (c) => {
    let prev = pts[0]!;
    for (const p of pts) {
      if (p.c >= c) {
        if (p.c === prev.c) return p.h;
        return prev.h + ((p.h - prev.h) * (c - prev.c)) / (p.c - prev.c);
      }
      prev = p;
    }
    return prev.h;
  };
}

/** Where a profile's gradient changes. */
function gradeChanges(profile: Plan['profile']): NetworkBranch['grades'] {
  const pts = [...profile].sort((a, b) => a.c - b.c).filter((p, i, all) => i === 0 || p.c - all[i - 1]!.c > 0.01);
  const oneIn = (i: number) => (pts[i + 1]!.h === pts[i]!.h ? 0 : Math.round((pts[i + 1]!.c - pts[i]!.c) / (pts[i + 1]!.h - pts[i]!.h)));
  return pts.slice(1, -1).flatMap((p, i) => (oneIn(i) === oneIn(i + 1) ? [] : [{ c: p.c, before: oneIn(i), after: oneIn(i + 1) }]));
}

/** Centre-line pose at a chainage (height not included). */
function centreAt(pieces: Piece[], c: number): Pose {
  const piece = pieces.find((p) => c <= p.c0 + p.length) ?? pieces[pieces.length - 1]!;
  return poseAlong(geometry(piece.start, piece.length, piece.curvature), clamp(c - piece.c0, 0, piece.length));
}

/** Cut the pieces wherever the gradient changes, so each section has one grade. */
function splitAtGrades(plan: Plan): Section[] {
  const heightAt = profileFunction(plan.profile);
  const cuts = [...new Set(plan.profile.map((p) => p.c))].sort((a, b) => a - b);
  const out: Section[] = [];
  for (const piece of plan.pieces) {
    const end = piece.c0 + piece.length;
    const inside = cuts.filter((c) => c > piece.c0 + 1e-6 && c < end - 1e-6);
    const bounds = [piece.c0, ...inside, end];
    for (let i = 0; i < bounds.length - 1; i++) {
      const a = bounds[i]!;
      const b = bounds[i + 1]!;
      const start = poseAlong(geometry(piece.start, piece.length, piece.curvature), a - piece.c0);
      out.push({ c0: a, length: b - a, curvature: piece.curvature, start, h0: heightAt(a), h1: heightAt(b) });
    }
  }
  return out;
}

// ---- Laying the running lines -----------------------------------------------

interface Hook {
  /** Chainage of the toe of the points this lays. */
  c: number;
  /** Length of running line the points take up beyond the toe, m. */
  consumed: number;
  lay: (cursor: TrackCursor) => TrackCursor;
}

/**
 * Lay a running line `offset` metres to the right of the centre line (seen
 * from the west), from the west end ('forward') or the east ('backward').
 * Hooks lay points into the line at their chainage, on level straights.
 * Returns where a chainage falls on the line, facing a given way along it
 * (1: towards increasing chainage, east).
 */
function layLine(
  track: Track,
  sections: Section[],
  offset: number,
  name: string,
  way: 'forward' | 'backward',
  hooks: Hook[],
): LaidLine {
  /** Each piece of plain line laid: chainage at its A and B ends, and metres of line per metre of chainage. */
  const laid: Array<{ seg: SegmentId; cA: number; cB: number; factor: number }> = [];
  const record = (cA: number, cB: number, factor = 1) => laid.push({ seg: cursor.openEnd!.seg, cA, cB, factor });
  const offsetPose = (p: Pose): Pose => {
    const r = rightOf(p.heading);
    return { ...p, x: p.x + r.x * offset, z: p.z + r.z * offset };
  };
  const ordered = way === 'forward' ? sections : [...sections].reverse();
  const first = ordered[0]!;
  const startPose =
    way === 'forward'
      ? { ...offsetPose(first.start), y: first.h0 }
      : (() => {
          const end = offsetPose(poseAlong(geometry(first.start, first.length, first.curvature), first.length));
          return { ...end, y: first.h1, heading: end.heading + Math.PI };
        })();
  let cursor = new TrackCursor(track, startPose, null);
  const firstEnd: EndRef = { seg: track.segments.length, end: 'A' };

  for (const s of ordered) {
    // A parallel curve: tighter on the inside, easier on the outside.
    const k = s.curvature / (1 - s.curvature * offset);
    const length = s.length * (1 - s.curvature * offset);
    const rise = way === 'forward' ? s.h1 - s.h0 : s.h0 - s.h1;
    const grade = rise / length;
    if (s.curvature !== 0) {
      const turn = way === 'forward' ? k : -k;
      cursor = cursor.curve(1 / Math.abs(turn), radToDeg(length * turn), { grade, name });
      if (way === 'forward') record(s.c0, s.c0 + s.length, length / s.length);
      else record(s.c0 + s.length, s.c0, length / s.length);
      continue;
    }
    // A straight: lay up to each hook's points, let it lay them, and go on.
    const here = hooks
      .filter((h) => h.c > s.c0 && h.c < s.c0 + s.length)
      .sort((a, b) => (way === 'forward' ? a.c - b.c : b.c - a.c));
    if (here.length > 0 && rise !== 0) throw new Error(`${name}: points at ${here[0]!.c} are on a gradient`);
    let at = way === 'forward' ? s.c0 : s.c0 + s.length;
    const sign = way === 'forward' ? 1 : -1;
    for (const h of here) {
      const run = (h.c - at) * sign;
      if (run > 1e-6) {
        cursor = cursor.straight(run, { name });
        record(at, h.c);
      }
      cursor = h.lay(cursor);
      at = h.c + sign * h.consumed;
    }
    const end = way === 'forward' ? s.c0 + s.length : s.c0;
    const run = (end - at) * sign;
    if (run > 1e-6) {
      cursor = cursor.straight(run, { grade, name });
      record(at, end);
    }
  }

  const at = (c: number, facing: Direction): TrackPosition => {
    const piece = laid.find((p) => c >= Math.min(p.cA, p.cB) - 1e-9 && c <= Math.max(p.cA, p.cB) + 1e-9);
    if (!piece) throw new Error(`${name}: no plain line at chainage ${c.toFixed(1)}`);
    const forward = piece.cB > piece.cA;
    return { seg: piece.seg, s: Math.abs(c - piece.cA) * piece.factor, dir: (forward ? facing : -facing) as Direction };
  };
  return { at, first: firstEnd, last: cursor };
}

interface LaidLine {
  /** Where a chainage falls on the line, facing a given way along it (1: towards increasing chainage). */
  at: (c: number, facing: Direction) => TrackPosition;
  /** The free end it was laid from, and the cursor at the far end. */
  first: EndRef;
  last: TrackCursor;
}

/**
 * A yard's crossover, its two ends: the Down's, laid against the traffic as
 * the Down line is, turning off towards the Up, its diagonal left open; and
 * the Up's, laid as the Up line is, after it, to meet the diagonal.
 */
const yardCrossover = ({ name, toe }: { name: string; toe: number }) => crossoverHooks({ down: `${initials(name)} P7`, up: `${initials(name)} P8` }, toe + CROSSOVER.down);

/** A crossover from the Up main (its toe to the west) to the Down (to the east, at `downToe`), by its points' names. */
function crossoverHooks(points: { down: PointsId; up: PointsId }, downToe: number): { down: Hook; up: Hook } {
  let diagonal: EndRef | null = null;
  const consumed = YARD_TURNOUT.length;
  return {
    down: {
      c: downToe,
      consumed,
      lay: (cursor) => {
        const p = cursor.points(points.down, { hand: 'left', ...YARD_TURNOUT });
        diagonal = p.reverse.straight(CROSSOVER.diagonal, { name: 'Crossover' }).openEnd!;
        return p.normal;
      },
    },
    up: {
      c: downToe - CROSSOVER.span,
      consumed,
      lay: (cursor) => {
        const p = cursor.points(points.up, { hand: 'left', ...YARD_TURNOUT });
        p.reverse.joinTo(diagonal!);
        return p.normal;
      },
    },
  };
}

/** A yard's signals on both lines, and its crossover's, all worked from its box: `distant` is how far its Up distant stands out. */
function signalYard(laid: LaidYard, name: string, toe: number, down: LaidLine['at'], up: LaidLine['at'], distant: number = UP_SIGNAL_OFFSETS.distant): SmallYard {
  const layout = yardSignals(laid);
  const pre = initials(name);
  layout.junction.crossover = { down: `${pre} P7`, up: `${pre} P8` };
  // The disc stands on the Down a little beyond the crossover, facing an engine setting back.
  // And one on the Up, short of the crossover's Up end, for an Up goods setting back over it on
  // to the Down main, to go into the yard out of the way of faster trains.
  const upEnd = toe + CROSSOVER.down - CROSSOVER.span;
  layout.sites.crossover = {
    disc: down(toe + CROSSOVER.down + CROSSOVER.discBeyond, -1),
    up: { disc: up(upEnd - CROSSOVER.upDiscShort, 1), over: CROSSOVER.upDiscShort + CROSSOVER.path },
  };
  // The Down starter well out, so a whole goods can stand on the Down main beyond the crossover.
  layout.sites.downStarter = down(toe + DOWN_STARTER_OUT, 1);
  layout.sites.up = {
    distant: up(toe + distant, -1),
    home: up(toe + UP_SIGNAL_OFFSETS.home, -1),
    starter: up(toe + UP_SIGNAL_OFFSETS.starter, -1),
  };
  return layout;
}

/** A yard's roads, as a place. */
const yardRoads = (track: Track, y: NetworkYard, toe: number, down: LaidLine['at'], up: LaidLine['at']): Place['roads'] => [
  ...y.layout.roadSegments.map((seg, i) => ({ name: `Road ${i + 1}`, at: toBuffers(track, seg) })),
  ...(y.layout.works && y.works ? [{ name: `${y.works.name} siding`, at: toBuffers(track, y.layout.works.siding) }] : []),
  { name: 'Headshunt', at: toBuffers(track, y.layout.headshunt) },
  // Where a goods calling on its way stands on the main: on the Down, short of the yard's points, which
  // trail, so the engine can draw the wagons next to her forward past them and set back into the yard.
  { name: 'Down main', at: down(toe - 50, 1) },
  { name: 'Up main', at: up(toe - 40, -1) },
];

/** How far short of its goods yard the town at a branch's end begins, m. */
const BEFORE_YARD = 60;

/**
 * A village by a branch station: the booking office behind the Down
 * platform, the lane from it, and along the lane rows of cottages, a church
 * and a chapel, a shop or a few, and two pubs at least. `at` is the middle
 * of the platforms.
 */
function planVillage(rng: Rng, at: Pose): { buildings: Building[]; reserved: Vec2[]; ground: VillageGround } {
  const r = rightOf(at.heading);
  const f = { x: Math.cos(at.heading), z: Math.sin(at.heading) };
  /** x along the line, out: away from it on the Down side. */
  const spot = (x: number, out: number): Vec2 => ({ x: at.x + f.x * x - r.x * out, z: at.z + f.z * x - r.z * out });
  const buildings: Building[] = [];
  const material = pick(rng, ['stone', 'stone', 'redBrick', 'blondSandstone'] as const);
  const add = (x: number, out: number, length: number, depth: number, along: boolean, b: Pick<Building, 'kind' | 'height' | 'storeys' | 'roof'> & Partial<Building>) =>
    buildings.push({ ...spot(x, out), length, depth, angle: at.heading + (along ? 0 : Math.PI / 2), material, tint: rng(), ...b });
  add(0, HALF + PLATFORM_EDGE + PLATFORM_WIDTH + 5, 22, 8, true, { kind: 'station', height: 6, storeys: 1, roof: 'hipped' });
  // The lane runs out from the station, everything on it facing on to it, gaps between. The church is on one side, the
  // chapel on the other.
  const churchSide = rng() < 0.5 ? -1 : 1;
  /** Along the lane from `out`, its front to it: where it ends. */
  const onLane = (side: number, out: number, length: number, depth: number, b: Parameters<typeof add>[5]): number => {
    add(side * (range(rng, 7, 9) + depth / 2), out + length / 2, length, depth, false, b);
    return out + length;
  };
  /** Each pub and shop under a different name from the last. */
  const names = { pub: Math.floor(rng() * 8), shop: Math.floor(rng() * 12) };
  const sign = (kind: 'pub' | 'shop', side: number): Building['sign'] => ({ kind, front: side > 0 ? 1 : -1, variant: (names[kind] += 3) % (kind === 'pub' ? 8 : 12) });
  const pub = (side: number, out: number) => onLane(side, out, 14, 9, { kind: 'pub', height: 6.5, storeys: 2, roof: 'pitched', sign: sign('pub', side) });
  const shop = (side: number, out: number) => onLane(side, out, 8, 8, { kind: 'shop', height: 5.8, storeys: 2, roof: 'pitched', sign: sign('shop', side) });
  const gap = () => range(rng, 5, 12);
  /** Cottages from one point down the lane to another. */
  const cottages = (side: number, from: number, to: number) => {
    for (let out = from; to - out > 12; ) {
      const length = Math.min(range(rng, 14, 24), to - out);
      if (rng() < 0.94) onLane(side, out, length, 8, { kind: 'terrace', height: 5.2, storeys: 2, roof: 'pitched' });
      out += length + gap();
    }
  };
  // The church's side: a pub by the station, the church in its yard half way, cottages beyond; and sometimes a third pub.
  const CHURCH = { out: 112, half: 24 };
  cottages(churchSide, pub(churchSide, 40) + gap(), CHURCH.out - CHURCH.half);
  add(churchSide * 30, CHURCH.out, 26, 10, true, {
    kind: 'church',
    height: 8,
    storeys: 1,
    roof: 'pitched',
    material: 'stone',
    // The tower to the lane.
    tower: { offset: -churchSide * 9.5, size: 6, height: range(rng, 15, 19), spire: chance(rng, 0.5) },
  });
  const last = CHURCH.out + CHURCH.half;
  cottages(churchSide, chance(rng, 0.3) ? pub(churchSide, last) + gap() : last, 195);
  // The other: the shops together near the station, cottages, and a pub at the far end.
  const other = -churchSide;
  let out = 42;
  for (let n = 1 + Math.floor(rng() * 3); n > 0; n--) out = shop(other, out) + 0.4;
  cottages(other, out + gap(), 172);
  pub(other, 178);
  add(other * 38, 78, 17, 10, true, { kind: 'chapel', height: 7, storeys: 1, roof: 'pitched' });
  const reserved: Vec2[] = [];
  for (let x = -50; x <= 50; x += 10) for (let out = 10; out <= 200; out += 10) reserved.push(spot(x, out));
  // Some have a hall, for the plays, the whist drives and the dances, and a team, with a pitch on the green: from a stream of
  // their own, so the rest is as it was.
  const own = mulberry32((Math.round(at.x * 10) ^ Math.imul(Math.round(at.z * 10), 0x9e3779b1) ^ 0xb0b) >>> 0);
  const hall = own() < 0.7;
  if (hall) buildings.push({ ...spot(churchSide * 38, 66), length: 18, depth: 9, angle: at.heading, material: 'redBrick', tint: own(), kind: 'club', height: 4.6, storeys: 1, roof: 'pitched', sign: { kind: 'hall', front: 1, variant: Math.floor(own() * 4) } });
  const angle = at.heading + Math.PI / 2;
  const corner = (x: number, out: number) => spot(other * x, out);
  // (Football in half, cricket in some of the rest.)
  const game = own() < 0.5 ? 'field' : own() < 0.4 ? 'cricket' : null;
  const pitch: Park | null = game ? { corners: [corner(24, 94), corner(24, 184), corner(78, 184), corner(78, 94)], angle, bandstand: spot(other * 51, 139), pitch: game, y: 0.3 } : null;
  return { buildings, reserved, ground: { ...spot(0, 110), r: 135, ...(pitch ? { pitch } : {}) } };
}

// ---- Laying a branch -----------------------------------------------------------

/**
 * Plan and lay a branch from the ends of its junction's curves: some ten
 * kilometres of double track out to the north, clear of the main line, its
 * hills and the river, by a village with a station, to a small terminus in
 * a town of its own. Its Down line is laid from the terminus back, its Up
 * from the junction out, like the main's.
 */
function layBranch(
  track: Track,
  rng: Rng,
  used: Set<string>,
  legs: { down: TrackCursor; up: TrackCursor },
  main: Network['centreline'],
  /** The main's open country, whose hills it keeps clear of, and the river across it. */
  country: Plan['country'],
  river: Vec2[] | null,
  junction: string,
): {
  branch: NetworkBranch;
  /** Where a distance along the branch's route falls on its Up line. */
  up: LaidLine['at'];
  down: LaidLine['at'];
  /** The junction on it for the line across the country: its place name, its points' toe along the route, and that line's two legs. */
  junction: { name: string; toe: number; legs: { down: TrackCursor; up: TrackCursor } };
  buildings: Building[];
  reserved: Vec2[];
  water: WaterColumn;
} {
  const { down: d, up: u } = legs;
  const gap = Math.hypot(d.pose.x - u.pose.x, d.pose.z - u.pose.z);
  if (Math.abs(gap - TRACK_SPACING) > 0.01) throw new Error(`${junction}: the branch lines come out ${gap.toFixed(3)} m apart`);
  const start: Pose = { x: (d.pose.x + u.pose.x) / 2, y: 0, z: (d.pose.z + u.pose.z) / 2, heading: d.pose.heading };

  // Out to the north, keeping well clear of the main, the hills about it, and the river down to it.
  const frame = new LineFrame(main);
  const clear = (plan: Plan) => {
    for (let c = 300; c <= plan.length; c += 20) {
      const p = centreAt(plan.pieces, c);
      const f = frame.locate(p.x, p.z);
      if (f && (Math.abs(f.t) < 150 || country.some(([c0, c1]) => f.c > c0 && f.c < c1))) return false;
      // The river's bridged only by the main; and its town stands well away from both.
      const town = c > plan.length - 400;
      if (river && c % 100 === 0 && signedDistance(p, river) < (town ? 1400 : 300)) return false;
      if (town && f) return false;
    }
    return true;
  };
  let plan: Plan | null = null;
  for (let attempt = 0; attempt < 200 && !plan; attempt++) {
    const length = range(rng, 11600, 12800);
    const bearing = start.heading + range(rng, -0.95, -0.05);
    const end: Pose = { x: start.x + Math.cos(bearing) * length, y: 0, z: start.z + Math.sin(bearing) * length, heading: bearing + range(rng, -0.25, 0.25) };
    // Names only taken by the route that's kept.
    const names = namesFrom(used);
    // Beyond the village it goes over the hills, as high as the distance allows.
    const over = range(rng, 5200, 6000);
    const tried = planRoute(rng, {
      start,
      end,
      terminus: false,
      level: true,
      features: [{ country: range(rng, 2600, 3400), town: 'small' }, 'station', { country: over, town: 'small', summit: (over - SUMMIT_LEVEL - 2 * UPLAND_FOOT) / 2 / RAMP }, 'junction', 'yard'],
      outro: 500,
      used: names,
    });
    if (tried.length > 1.2 * length || !clear(tried)) continue;
    plan = tried;
    for (const n of names) used.add(n);
  }
  if (!plan) throw new Error(`${junction}: no way out for the branch`);
  const { name } = plan.towns.at(-1)!;
  const pre = `${initials(name)} `;

  const sections = splitAtGrades(plan);
  // Short of its town, the junction for the line across the country: the double junction turned about, for trains from
  // the terminus. Its facing points are on the Up, and its trailing ones on the Down.
  const off = plan.features.find((x): x is Extract<Feature, { kind: 'junction' }> => x.kind === 'junction')!;
  const toe = off.c0 + JUNCTION_STRAIGHT - JUNCTION_TOE;
  const offPre = `${initials(off.name)} `;
  const offLegs: { down?: TrackCursor; up?: TrackCursor } = {};
  // Between that and the town, on its edge, the goods yard, off the Down like the main line's.
  const goods = plan.features.find((x): x is Extract<Feature, { kind: 'yard' }> => x.kind === 'yard')!;
  const crossover = yardCrossover(goods);
  let laidYard: LaidYard | null = null;
  const yardHook: Hook = {
    c: goods.toe,
    consumed: YARD_TURNOUT.length,
    lay: (cursor) => {
      const r = layYard(cursor, { prefix: `${initials(goods.name)} `, boxOffset: TRACK_SPACING + 7 });
      laidYard = r.yard;
      return r.main;
    },
  };
  const down = layLine(track, sections, -HALF, 'Branch Down', 'backward', [yardHook, crossover.down, {
    c: toe - trailingToeAhead(TRACK_SPACING),
    consumed: JUNCTION_TURNOUT.length,
    lay: (cursor) => {
      const p = cursor.points(`${offPre}P2`, { hand: 'left', ...JUNCTION_TURNOUT });
      offLegs.up = curveOntoBranch(p.reverse, 'left', 'Branch Up');
      return p.normal;
    },
  }]);
  const up = layLine(track, sections, HALF, 'Branch Up', 'forward', [crossover.up, {
    c: toe - JUNCTION_TURNOUT.length,
    consumed: FACING_POINTS_LENGTH,
    lay: (cursor) => {
      const r = layFacingPoints(cursor, `${offPre}P1`, { hand: 'left', ...JUNCTION_TURNOUT }, 'Branch Up');
      offLegs.down = curveOntoBranch(r.leg, 'left', 'Branch Down');
      return r.line;
    },
  }]);
  const near = (a: Pose, b: Pose) => Math.hypot(a.x - b.x, a.z - b.z) < 0.01;
  const upStart = track.segment(up.first.seg).geometry.start;
  if (!near(down.last.pose, d.pose) || !near(upStart, u.pose)) throw new Error(`${junction}: the branch doesn't meet its junction`);
  track.connect(down.last.openEnd!, d.openEnd!);
  track.connect(u.openEnd!, up.first);

  // The terminus, on a straight beyond the end of the route. `at` is in its
  // frame: x on from the route's end, z to the right looking out.
  const T = BRANCH_TERMINUS;
  const E: Pose = { ...centreAt(plan.pieces, plan.length), y: 0 };
  const f = { x: Math.cos(E.heading), z: Math.sin(E.heading) };
  const r = rightOf(E.heading);
  const at = (x: number, z: number): Pose => ({ x: E.x + f.x * x + r.x * z, y: 0, z: E.z + f.z * x + r.z * z, heading: E.heading });
  const turnout = { hand: 'left' as const, ...YARD_TURNOUT };
  const { length: L } = YARD_TURNOUT;
  const X = CROSSOVER.span;

  // Platform 1, the Down road: on from the branch's Down line to the buffers,
  // with each crossover's Down end laid from beyond (its toe facing back
  // towards the junction), and its diagonal left open for the Up end.
  let c = new TrackCursor(track, at(0, -HALF), null).straight(T.throat + X - L, { name: 'Platform 1' });
  track.connect({ seg: c.openEnd!.seg, end: 'A' }, down.first);
  const throat = layFacingPoints(c, `${pre}P1`, turnout, 'Platform 1');
  const throatDiagonal = throat.leg.straight(CROSSOVER.diagonal, { name: 'Crossover' }).openEnd!;
  const p1From = T.throat + X + FACING_STUB;
  c = throat.line.straight(T.release + X - L - p1From, { name: 'Platform 1' });
  const platform1 = c.openEnd!.seg;
  const release = layFacingPoints(c, `${pre}P3`, turnout, 'Platform 1');
  const releaseDiagonal = release.leg.straight(CROSSOVER.diagonal, { name: 'Crossover' }).openEnd!;
  release.line.straight(T.buffers - (T.release + X + FACING_STUB), { name: 'Platform 1' });

  // Platform 2, the Up road: from the buffers' end of the branch's Up line, the crossovers' Up ends joining their diagonals.
  const a = up.last.straight(T.throat, { name: 'Platform 2' }).points(`${pre}P2`, turnout);
  a.reverse.joinTo(throatDiagonal);
  const p2From = T.throat + L;
  c = a.normal.straight(T.release - p2From, { name: 'Platform 2' });
  const platform2 = c.openEnd!.seg;
  const b = c.points(`${pre}P4`, turnout);
  b.reverse.joinTo(releaseDiagonal);
  b.normal.straight(T.buffers - T.release - L, { name: 'Platform 2' });

  // Where trains stand: arrivals draw up to the far end of Platform 1; departures stand in Platform 2.
  const path: Pose[] = [];
  for (let x = T.platformFrom; x <= T.platformTo + 1e-6; x += 5) path.push(at(x, 0));
  const routeLength = plan.length;
  const terminus: Station = {
    name,
    from: routeLength + T.platformFrom,
    to: routeLength + T.platformTo,
    height: 0,
    path,
    stops: {
      down: { seg: platform1, s: T.platformTo - STOP_SHORT - p1From, dir: 1 },
      up: { seg: platform2, s: T.platformFrom + STOP_SHORT - p2From, dir: -1 },
    },
  };

  // (Its Up distant no further out than the end of the platforms' road.)
  const yard: NetworkBranch['yard'] = {
    name: goods.name,
    kind: 'country',
    layout: signalYard(laidYard!, goods.name, goods.toe, down.at, up.at, Math.min(UP_SIGNAL_OFFSETS.distant, routeLength - goods.toe - 10)),
    toe: goods.toe,
  };
  const townFrom = goods.c0 - BEFORE_YARD;

  const centreline: NetworkBranch['centreline'] = [];
  const height = profileFunction(plan.profile);
  for (let x = 0; x <= routeLength; x += 5) centreline.push({ ...centreAt(plan.pieces, x), y: height(x), chainage: x });
  for (let x = 5; x <= T.buffers; x += 5) centreline.push({ ...at(x, 0), chainage: routeLength + x });

  // The booking office behind Platform 1, a column at its end for engines
  // running round, and the ground about the station kept clear.
  const mid = at((T.platformFrom + T.platformTo) / 2, -(HALF + PLATFORM_EDGE + PLATFORM_WIDTH + 5));
  const buildings: Building[] = [{
    kind: 'station',
    x: mid.x,
    z: mid.z,
    length: 22,
    depth: 8,
    angle: E.heading,
    height: 6,
    storeys: 1,
    roof: 'hipped',
    material: chance(rng, 0.5) ? 'stone' : 'redBrick',
    tint: rng(),
  }];
  const reserved: Vec2[] = [];
  // The stations on the way, each with its village about it.
  const stations: Station[] = [];
  const villages: NetworkBranch['villages'] = [];
  for (const s of plan.features) {
    if (s.kind !== 'station') continue;
    const { station, village } = layVillage(rng, plan, s, down.at, up.at);
    stations.push(station);
    buildings.push(...village.buildings);
    reserved.push(...village.reserved);
    villages.push(village.ground);
  }
  for (let x = -20; x <= T.buffers + 30; x += 10) for (let z = -24; z <= 24; z += 8) reserved.push(at(x, z));
  const water: WaterColumn = { ...at(T.platformTo + 8, -HALF - 2.3), y: 0 };

  return {
    branch: {
      name,
      junction,
      centreline,
      crossovers: { throat: { arrival: `${pre}P1`, departure: `${pre}P2` }, release: { arrival: `${pre}P3`, departure: `${pre}P4` } },
      terminus,
      stations,
      town: { name, size: 'small', c0: townFrom, c1: routeLength + T.buffers },
      yard,
      country: [0, townFrom],
      upland: plan.country.at(-1)!,
      grades: gradeChanges(plan.profile),
      villages,
      start: { seg: platform2, s: T.platformTo - p2From, dir: -1 },
    },
    up: up.at,
    down: down.at,
    junction: { name: off.name, toe, legs: { down: offLegs.down!, up: offLegs.up! } },
    buildings,
    reserved,
    water,
  };
}

/** The hills a branch goes over. */
const uplandOf = (seed: number, b: NetworkBranch) => planUpland(b.upland, mulberry32((seed ^ 0x7c1d5) >>> 0));

// ---- The line across the country ----------------------------------------------

const CROSS_COUNTRY_LINE = {
  /** Straight wanted on the main before the junction's toe and after it, as a Down train comes to it, m. */
  straightBefore: 265,
  straightAfter: 85,
  /** How far short of the last town the line may come within the main's country, m. */
  bySite: 2600,
  /** How deep it may cut through the ground, at the most, m; and how good a way's taken without looking for a better. */
  deepest: 16,
  shallow: 5,
  /** How many ways are tried. */
  attempts: 800,
  /** It never turns through more than this in all from one way to the other, rad: it would be going round on itself, and over its own rails. */
  swing: 3.5,
  /** Kept off a village's middle, and the ground there level, m. */
  village: 260,
} as const;

/** Where the line across the country can join the main: on the long straight into the last town. Null if there's none. */
function planCrossSite(plan: Plan): number | null {
  const k1 = plan.country.at(-1)![1];
  const K = CROSS_COUNTRY_LINE;
  // Straights run together, about the country's end.
  let i = plan.pieces.findIndex((p) => p.curvature === 0 && p.c0 + p.length >= k1 - 1e-6);
  if (i < 0) return null;
  let j = i;
  while (plan.pieces[i - 1]?.curvature === 0) i--;
  while (plan.pieces[j + 1]?.curvature === 0) j++;
  const from = plan.pieces[i]!.c0;
  // (Not on into the town, where its first yard may be on the same straight.)
  const to = Math.min(k1 + 150, plan.pieces[j]!.c0 + plan.pieces[j]!.length);
  // Its points are laid in one go: none of the line's pieces, nor its levels, may part within them.
  const parts = [...plan.pieces.map((p) => p.c0), ...plan.profile.map((p) => p.c)];
  for (let toe = to - K.straightAfter; toe - K.straightBefore >= from; toe -= 5) {
    if (!parts.some((c) => c > toe - 40 && c < toe + 5)) return toe;
  }
  return null;
}

/**
 * Plan and lay the line across the country, from the ends of the curves of
 * the junction off the branch to those of the junction on to the main:
 * some twenty kilometres of double track on the valley floor, by two
 * villages, clear of everything else, and down a side valley to the main.
 * Laid as the branch is, each line against its
 * traffic.
 */
function layCrossCountry(
  track: Track,
  rng: Rng,
  used: Set<string>,
  x: {
    name: string;
    from: { down: TrackCursor; up: TrackCursor };
    to: { down: TrackCursor; up: TrackCursor };
    /** The ground as it'd be without this line. */
    probe: Terrain;
    main: LineFrame;
    mainFrom: number;
    branch: LineFrame;
    /** The mineral branches: points along each. */
    keepOff: Vec2[][];
    water: Vec2[][];
  },
): {
  length: number;
  centreline: CrossCountryLine['centreline'];
  stations: Station[];
  villages: CrossCountryLine['villages'];
  down: LaidLine['at'];
  up: LaidLine['at'];
  /** The junctions' curves its trains come off it by, and how far the first's points are from its start, m. */
  ends: { offUp: SegmentId; onDown: SegmentId; length: number };
  buildings: Building[];
  reserved: Vec2[];
  cuts: Cut[];
  leads: Vec2[];
} {
  const K = CROSS_COUNTRY_LINE;
  const ends = { offUp: x.from.up.openEnd!.seg, onDown: x.to.down.openEnd!.seg, length: 0 };
  ends.length = track.segment(x.from.down.openEnd!.seg).length + JUNCTION_TURNOUT.length;
  /** Two lines out of a junction brought up abreast, and the pose midway between them, heading out. */
  const abreast = (legs: { down: TrackCursor; up: TrackCursor }) => {
    let { down, up } = legs;
    const h = down.pose.heading;
    const lag = (up.pose.x - down.pose.x) * Math.cos(h) + (up.pose.z - down.pose.z) * Math.sin(h);
    if (lag < -1e-9) up = up.straight(-lag, { name: 'Branch Up' });
    else if (lag > 1e-9) down = down.straight(lag, { name: 'Branch Down' });
    const gap = Math.hypot(down.pose.x - up.pose.x, down.pose.z - up.pose.z);
    if (Math.abs(gap - TRACK_SPACING) > 0.01) throw new Error(`${x.name}: the lines come out ${gap.toFixed(3)} m apart`);
    return { down, up, mid: { x: (down.pose.x + up.pose.x) / 2, y: 0, z: (down.pose.z + up.pose.z) / 2, heading: h } as Pose };
  };
  const a = abreast(x.from);
  const b = abreast(x.to);
  const end: Pose = { ...b.mid, heading: b.mid.heading + Math.PI };

  /** How deep a way cuts into the ground at its deepest, m; Infinity if it comes too near something. */
  const depth = (plan: Plan): number => {
    let deepest = 0;
    for (let c = 0; c <= plan.length; c += 40) {
      const p = centreAt(plan.pieces, c);
      const onMain = x.main.locate(p.x, p.z);
      const left = plan.length - c;
      if (onMain && (onMain.c < x.mainFrom || (left > 250 && onMain.t < 60 + Math.min(left * 0.4, 400)))) return Infinity;
      // Off to itself from the branch, and not back to it.
      const onBranch = x.branch.locate(p.x, p.z);
      if (onBranch && c > 300 && Math.abs(onBranch.t) < Math.min(60 + c * 0.2, 500)) return Infinity;
      if (c % 120 === 0) {
        if (x.keepOff.some((m) => m.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 330))) return Infinity;
        if (x.water.some((w) => signedDistance(p, w) < 500)) return Infinity;
      }
      const water = x.probe.beckNear(p.x, p.z);
      if (water && water.e < 45) return Infinity;
      deepest = Math.max(deepest, x.probe.heightAt(p.x, p.z));
      if (deepest > K.deepest) return Infinity;
    }
    for (const s of plan.features) {
      if (s.kind !== 'station') continue;
      // The village is on the Down side: level ground, and nothing else's.
      const p = centreAt(plan.pieces, s.c0 + STATION_STRAIGHT / 2);
      for (const [along, out] of [[0, 110], [0, 250], [0, -60], [150, 110], [-150, 110], [110, 0], [-110, 0]] as const) {
        const q = { x: p.x + Math.cos(p.heading) * along + Math.sin(p.heading) * out, z: p.z + Math.sin(p.heading) * along - Math.cos(p.heading) * out };
        if (x.probe.heightAt(q.x, q.z) > 0.3 || Math.abs(x.branch.locate(q.x, q.z)?.t ?? Infinity) < K.village || x.main.locate(q.x, q.z)) return Infinity;
      }
      // Nor round a bend so that the line comes back through it.
      const v = { x: p.x + Math.sin(p.heading) * 110, z: p.z - Math.cos(p.heading) * 110 };
      for (let c = 0; c <= plan.length; c += 60) {
        if (Math.abs(c - s.c0 - STATION_STRAIGHT / 2) < 300) continue;
        const q = centreAt(plan.pieces, c);
        if (Math.hypot(q.x - v.x, q.z - v.z) < 190) return Infinity;
      }
    }
    return deepest;
  };
  const direct = Math.hypot(end.x - a.mid.x, end.z - a.mid.z);
  let best: { plan: Plan; names: Set<string>; deep: number } | null = null;
  for (let attempt = 0; attempt < K.attempts && !(best && best.deep <= K.shallow); attempt++) {
    const names = namesFrom(used);
    const third = direct / 3;
    // Across the country to a spot out to the north of the junction; then down to it, by the easiest curves there's room for.
    const [back, out, turn] = [range(rng, 300, 1500), range(rng, 1500, 3800), range(rng, 0.3, 1.3)];
    const h = end.heading - BRANCH_ANGLE;
    const via: Pose = { x: end.x - Math.cos(h) * back + Math.sin(h) * out, y: 0, z: end.z - Math.sin(h) * back - Math.cos(h) * out, heading: h + turn };
    // Round at once from the branch's way to its own.
    const bearing = Math.atan2(via.z - a.mid.z, via.x - a.mid.x) - a.mid.heading;
    const round = Math.atan2(Math.sin(bearing), Math.cos(bearing)) * range(rng, 0.75, 1.1);
    const first = { length: Math.abs(round) * pick(rng, [500, 600, 800]), curvature: 0 };
    first.curvature = round / first.length;
    const start = poseAlong(geometry(a.mid, first.length, first.curvature), first.length);
    const tried = planRoute(rng, {
      start,
      end: via,
      terminus: false,
      level: true,
      features: [{ country: third * range(rng, 0.75, 1.1), town: 'small' }, 'station', { country: third * range(rng, 0.6, 0.95), town: 'small' }, 'station', { country: range(rng, 600, 1600), town: 'small' }],
      used: names,
    });
    // (Those curves put before and after the way across.)
    for (const p of tried.pieces) p.c0 += first.length;
    tried.pieces.unshift({ c0: 0, ...first, start: a.mid });
    for (const p of tried.profile) p.c += first.length;
    for (const f of tried.features) f.c0 += first.length;
    tried.length += first.length;
    let pose = via;
    for (const q of finish(via, end, pick(rng, [1000, 800, 650])).pieces) {
      tried.pieces.push({ c0: tried.length, length: q.length, curvature: q.curvature, start: pose });
      pose = poseAlong(geometry(pose, q.length, q.curvature), q.length);
      tried.length += q.length;
    }
    tried.profile.push({ c: tried.length, h: 0 });
    if (tried.length > 1.5 * direct || swingOf(tried.pieces) > K.swing) continue;
    const deep = depth(tried);
    if (deep < (best?.deep ?? Infinity)) best = { plan: tried, names, deep };
  }
  if (!best) throw new NoWayAcross(`${x.name}: no way across the country`);
  const { plan } = best;
  for (const n of best.names) used.add(n);

  const sections = splitAtGrades(plan);
  const down = layLine(track, sections, -HALF, 'Branch Down', 'backward', []);
  const up = layLine(track, sections, HALF, 'Branch Up', 'forward', []);
  const join = (p: EndRef, q: EndRef) => {
    const at = (e: EndRef) => {
      const g = track.segment(e.seg).geometry;
      return e.end === 'A' ? g.start : poseAlong(g, track.segment(e.seg).length);
    };
    const [u, v] = [at(p), at(q)];
    if (Math.hypot(u.x - v.x, u.z - v.z) > 0.02) throw new Error(`${x.name}: the lines don't meet their junctions`);
    track.connect(p, q);
  };
  join(down.last.openEnd!, a.down.openEnd!);
  join(a.up.openEnd!, up.first);
  join(b.down.openEnd!, down.first);
  join(up.last.openEnd!, b.up.openEnd!);

  const centreline: CrossCountryLine['centreline'] = [];
  for (let c = 0; c <= plan.length; c += 5) centreline.push({ ...centreAt(plan.pieces, c), y: 0, chainage: c });
  const stations: Station[] = [];
  const villages: CrossCountryLine['villages'] = [];
  const buildings: Building[] = [];
  const reserved: Vec2[] = [];
  for (const s of plan.features) {
    if (s.kind !== 'station') continue;
    const r = layVillage(rng, plan, s, down.at, up.at);
    stations.push(r.station);
    villages.push(r.village.ground);
    buildings.push(...r.village.buildings);
    reserved.push(...r.village.reserved);
  }
  const curves = curvesOf(track, [a.down, a.up, b.down, b.up]);
  const near = (p: { chainage: number }) => p.chainage < 250 || p.chainage > plan.length - 250;
  return {
    length: plan.length,
    centreline,
    stations,
    villages,
    leads: [...curves, ...centreline.filter(near)].map(({ x, z }) => ({ x, z })),
    down: down.at,
    up: up.at,
    ends,
    buildings,
    reserved,
    // The ground cut down along it, and along the junctions' curves.
    cuts: [...centreline, ...curves].map((p) => ({ x: p.x, z: p.z, w: CUTTING_HALF_WIDTH })),
  };
}

/** How far round a way turns between its furthest one way and its furthest the other, rad. */
function swingOf(pieces: Piece[]): number {
  let [turned, left, right] = [0, 0, 0];
  for (const p of pieces) {
    turned += p.curvature * p.length;
    left = Math.min(left, turned);
    right = Math.max(right, turned);
  }
  return right - left;
}

/** There's nowhere for the line across the country to go. */
class NoWayAcross extends Error {}

/** Points every few metres along the pieces of line these cursors stand at the ends of. */
function curvesOf(track: Track, cursors: TrackCursor[]): Pose[] {
  return cursors.flatMap((c) => {
    const s = track.segment(c.openEnd!.seg);
    return Array.from({ length: Math.ceil(s.length / 5) + 1 }, (_, i) => poseAlong(s.geometry, Math.min(s.length, i * 5)));
  });
}

/** A station in the country as planned, and the village about it. */
function layVillage(rng: Rng, plan: Plan, s: Extract<Feature, { kind: 'station' }>, down: LaidLine['at'], up: LaidLine['at']): { station: Station; village: ReturnType<typeof planVillage> } {
  const from = s.c0 + (STATION_STRAIGHT - PLATFORM_LENGTH) / 2;
  const to = from + PLATFORM_LENGTH;
  const path: Pose[] = [];
  for (let x = from; x <= to + 1e-6; x += 5) path.push({ ...centreAt(plan.pieces, x), y: 0 });
  return {
    station: { name: s.name, from, to, height: 0, path, stops: { down: down(to - STOP_SHORT, 1), up: up(from + STOP_SHORT, -1) } },
    village: planVillage(rng, { ...centreAt(plan.pieces, (from + to) / 2), y: 0 }),
  };
}

/**
 * A double junction's signals and box, off any line: `facing` is the line
 * its facing points are on and `trailing` the other, trains on the first
 * running `way` along the line's chainage.
 */
function junctionLayout(
  track: Track,
  j: {
    name: string;
    prefix: string;
    toe: number;
    way: 1 | -1;
    right: boolean;
    facing: LaidLine['at'];
    trailing: LaidLine['at'];
    centre: (c: number) => Pose;
    /** The curve trains come off the branch by, up to the trailing points. */
    curve: SegmentId;
    /** A place so far out along the branch's line from its end at the junction, facing in. */
    line: (d: number) => TrackPosition;
  },
): DoubleJunction {
  /** A spot on plain line near chainage c, clear of any points. */
  const plain = (line: LaidLine['at'], c: number, facing: Direction) => {
    for (const d of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100, 130, -130, 160, -160]) {
      try {
        return line(c + d, facing);
      } catch {
        // Points there: try a little further.
      }
    }
    throw new Error(`${j.name}: no plain line near ${c.toFixed(0)}`);
  };
  const o = JUNCTION_SIGNAL_OFFSETS;
  const { toe, way } = j;
  const back = (-way) as Direction;
  const curveLength = track.segment(j.curve).length + JUNCTION_TURNOUT.length;
  const mid = j.centre(toe + way * 40);
  // Beside the line across from where the branch leaves, which is on the box's left as it stands.
  const heading = mid.heading + ((way === 1) === !j.right ? 0 : Math.PI);
  const side = rightOf(heading);
  return {
    ...(j.right ? { right: true as const } : {}),
    via: CROSS_COUNTRY,
    // Off the main its Up trains turn off, and its Down come on; off the branch, the other way about.
    names: {
      ...(j.right ? { downMain: 'Up main', upMain: 'Down main', branchDown: 'Up line', branchUp: 'Down line' } : { downMain: 'Branch Up', upMain: 'Branch Down', branchDown: 'Down line', branchUp: 'Up line' }),
      branch: 'cross-country line',
    },
    points: { facing: `${j.prefix}P1`, trailing: `${j.prefix}P2` },
    sites: {
      downDistant: plain(j.facing, toe + way * o.downDistant, way),
      downHome: plain(j.facing, toe + way * o.downHome, way),
      upHome: plain(j.trailing, toe + way * o.upHome, back),
      upDistant: plain(j.trailing, toe + way * o.upDistant, back),
      branchHome: { seg: j.curve, s: BRANCH_HOME - JUNCTION_TURNOUT.length, dir: -1 },
      branchDistant: j.line(BRANCH_DISTANT - curveLength),
    },
    box: { x: mid.x + side.x * (HALF + 7), z: mid.z + side.z * (HALF + 7), heading },
  };
}
