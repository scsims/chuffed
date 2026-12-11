import {
  layYard,
  poseAlong,
  radToDeg,
  Track,
  TrackCursor,
  YARD_LENGTH_BEFORE_TOE,
  UP_SIGNAL_OFFSETS,
  YARD_TURNOUT,
  yardSignals,
  yardToWorld,
  type Direction,
  type EndRef,
  type Pose,
  type SegmentId,
  type ServiceRoute,
  type SmallYard,
  type TrackPosition,
  type WaterColumn,
} from '../sim';
import type { Building } from './city';
import { DOCK, planDocks, type Docks } from './docks';
import { deadEnd, place, roadOf, toBuffers, type Place } from './places';
import { bridgeClearance, type Bridge } from './bridges';
import { LineFrame, planHills, Terrain } from './terrain';
import { chance, intRange, mulberry32, pick, range, type Rng } from './random';

/**
 * The railway through the city, laid out from a seed.
 *
 * A double-track main line crosses the city from west to east in long
 * straights and easy curves. Trains keep left: the Down line carries
 * eastbound trains on the north side, the Up line westbound trains on the
 * south. Along it stand:
 *
 * - goods yards, each beside the Down line on a level straight, joined to it
 *   by a trailing connection and worked by its own signal box;
 * - passenger stations with a platform for each line, some at street level
 *   and some up on brick viaducts, as the lines came into Manchester;
 * - the docks, low down on the south side, where a branch off the Up line
 *   fans out along the quays of a basin opening on to the river. The river
 *   keeps the railway company across the city, a little to the south.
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
  return { down: 45, diagonal, span: 2 * radius * Math.sin(alpha) + diagonal * Math.cos(alpha), discBeyond: 8 };
})();
/** The level straight a yard stands on: up to its junction, and on past the crossover. */
const YARD_STRAIGHT = YARD_LENGTH_BEFORE_TOE + 70;
const STATION_STRAIGHT = 260;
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

export interface NetworkYard {
  name: string;
  layout: SmallYard;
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
  track: Track;
  /** The hills north of the line, and its cuttings and tunnels through them. */
  terrain: Terrain;
  yards: NetworkYard[];
  stations: Station[];
  terminus: Terminus;
  docks: Docks;
  /** Road bridges over the river. */
  bridges: Bridge[];
  /** Water columns at the terminus platform ends, the shed and each yard's headshunt. */
  waterColumns: WaterColumn[];
  /** The tank that feeds the shed's column, on a brick tower: its centre and footprint, m. */
  waterTower: { x: number; y: number; z: number; heading: number; length: number; width: number; height: number };
  /** Ground to keep the city off besides the track itself: the terminus and its headhouse, the docks, the river. */
  reserved: Array<{ x: number; z: number }>;
  /** Where trains start their run on each line: the rear of the train, facing the way it runs. */
  starts: { down: TrackPosition; up: TrackPosition };
  /** Poses along the centre line between the running lines every 5 m, at formation height, with chainage. */
  centreline: Array<Pose & { chainage: number }>;
  length: number;
  /** Station buildings, for the city to draw. */
  buildings: Building[];
  /** Everywhere a train can be booked to, west to east: see `places.ts`. */
  places: Place[];
}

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
  | { kind: 'yard'; c0: number; toe: number; name: string }
  | { kind: 'station'; c0: number; height: number; name: string }
  | { kind: 'docks'; c0: number; name: string };

interface Plan {
  pieces: Piece[];
  length: number;
  profile: Array<{ c: number; h: number }>;
  features: Feature[];
  terminus: string;
}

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
const TERMINUS_SUFFIX = ['Central', 'Exchange', 'Low Level', 'Victoria'];

const geometry = (start: Pose, length: number, curvature: number) => ({
  start,
  shape: curvature === 0 ? ({ kind: 'straight', length } as const) : ({ kind: 'arc', length, curvature } as const),
  grade: 0,
});
const rightOf = (heading: number) => ({ x: -Math.sin(heading), z: Math.cos(heading) });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function generateNetwork(seed: number): Network {
  // A stream of its own, so the railway and the city don't share one.
  const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const plan = planLine(rng);
  const sections = splitAtGrades(plan);
  const track = new Track();
  const heightAt = profileFunction(plan.profile);

  // The Down line, laid from the east, with each yard's junction on the way.
  const laid: Array<{ name: string; yard: ReturnType<typeof layYard>['yard'] }> = [];
  const yards = plan.features.filter((f): f is Extract<Feature, { kind: 'yard' }> => f.kind === 'yard');
  const hooks: Hook[] = yards.map((y) => ({
    c: y.toe,
    consumed: YARD_TURNOUT.length,
    lay: (cursor) => {
      const r = layYard(cursor, { prefix: `${initials(y.name)} `, boxOffset: TRACK_SPACING + 7 });
      laid.push({ name: y.name, yard: r.yard });
      return r.main;
    },
  }));
  // Beyond each yard's junction, a trailing crossover from the Down main to
  // the Up: an engine out of the yard draws forward past it and sets back on
  // to the Up, to go west. The Down end is laid here, its diagonal left open
  // for the Up end to join when the Up main is laid.
  const crossovers = new Map<string, EndRef>();
  for (const y of yards) {
    hooks.push({
      c: y.toe + CROSSOVER.down,
      consumed: YARD_TURNOUT.length,
      // Laid westwards: the crossover turns off to the left (south), towards the Up.
      lay: (cursor) => {
        const p = cursor.points(`${initials(y.name)} P7`, { hand: 'left', ...YARD_TURNOUT });
        crossovers.set(y.name, p.reverse.straight(CROSSOVER.diagonal, { name: 'Crossover' }).openEnd!);
        return p.normal;
      },
    });
  }
  // The terminus's frame: the centre line at the buffers, heading east.
  const origin: Pose = { ...centreAt(plan.pieces, 0), y: 0 };
  const along = (p: Pose) => (p.x - origin.x) * Math.cos(origin.heading) + (p.z - origin.z) * Math.sin(origin.heading);
  // Initials from the place's own name, before "Central" or the like.
  const prefix = `${initials(plan.terminus.split(' ')[0]!)} `;
  const { radius, length: legLength } = YARD_TURNOUT;
  const crossing = radToDeg(legLength / radius);
  /** From a turnout's toe: the diverging leg, a diagonal and a curve back, `offset` metres over; hand 'right' turns right. */
  const crossOver = (cursor: TrackCursor, offset: number, hand: 'left' | 'right', name: string) => {
    const diagonal = (offset - 2 * radius * (1 - Math.cos(legLength / radius))) / Math.sin(legLength / radius);
    return cursor.straight(diagonal, { name }).curve(radius, hand === 'right' ? -crossing : crossing, { name });
  };
  let bay = -1;
  let siding = -1;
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
  // The crossovers' Up ends, laid eastwards: turning off left (north), to meet the Down end's diagonal.
  const upEnds: Hook[] = yards.map((y) => ({
    c: y.toe + CROSSOVER.down - CROSSOVER.span,
    consumed: YARD_TURNOUT.length,
    lay: (cursor) => {
      const p = cursor.points(`${initials(y.name)} P8`, { hand: 'left', ...YARD_TURNOUT });
      p.reverse.joinTo(crossovers.get(y.name)!);
      return p.normal;
    },
  }));
  const shedHooks: Hook[] = [
    ...upEnds,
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
  if (!dockFeature) throw new Error('No docks in the plan');
  const dockOrigin: Pose = { ...centreAt(plan.pieces, dockFeature.c0), y: 0 };
  const dockAlong = (p: Pose) => (p.x - dockOrigin.x) * Math.cos(dockOrigin.heading) + (p.z - dockOrigin.z) * Math.sin(dockOrigin.heading);
  const dockPrefix = `${initials(dockFeature.name)} `;
  let basinX0 = 0;
  const quays = { north: -1, warehouse: -1, south: -1 };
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
  shedHooks.push({
    c: dockFeature.c0 + DOCK.toe,
    consumed: legLength,
    lay: (cursor) => {
      const p = cursor.points(`${dockPrefix}P1`, { hand: 'right', ...YARD_TURNOUT });
      const line = swing(p.reverse, DOCK.roads.line - HALF, 'right', 'Dock branch', 30).straight(15, { name: 'Dock branch' });
      // The fan: the north quay off to the left, the south quay to the right, a headshunt between.
      const a = line.points(`${dockPrefix}P2`, { hand: 'left', ...YARD_TURNOUT });
      const north = swing(a.reverse, DOCK.roads.line - DOCK.roads.north, 'left', 'North quay', 20);
      const b = a.normal.straight(10, { name: 'Dock headshunt' }).points(`${dockPrefix}P3`, { hand: 'right', ...YARD_TURNOUT });
      const south = swing(b.reverse, DOCK.roads.south - DOCK.roads.line, 'right', 'South quay', 20);
      basinX0 = Math.max(dockAlong(north.pose), dockAlong(south.pose)) + 6;
      const basinX1 = basinX0 + DOCK.basinLength;
      b.normal.straight(basinX0 - 5 - dockAlong(b.normal.pose), { name: 'Dock headshunt' });
      // The warehouse siding behind the north quay road.
      const q = north.straight(10, { name: 'North quay' }).points(`${dockPrefix}P4`, { hand: 'left', ...YARD_TURNOUT });
      const w = crossOver(q.reverse, DOCK.roads.north - DOCK.roads.warehouse, 'left', 'Warehouse siding');
      quays.warehouse = w.straight(basinX1 - 6 - dockAlong(w.pose), { name: 'Warehouse siding' }).openEnd!.seg;
      quays.north = q.normal.straight(basinX1 - 4 - dockAlong(q.normal.pose), { name: 'North quay' }).openEnd!.seg;
      quays.south = south.straight(basinX1 - DOCK.channelWidth - 6 - dockAlong(south.pose), { name: 'South quay' }).openEnd!.seg;
      return p.normal;
    },
  });
  const down = layLine(track, sections, -HALF, 'Down main', 'backward', hooks);
  const up = layLine(track, sections, HALF, 'Up main', 'forward', shedHooks);

  const centreline: Network['centreline'] = [];
  for (let c = 0; c <= plan.length; c += 5) centreline.push({ ...centreAt(plan.pieces, c), y: heightAt(c), chainage: c });

  const stations: Station[] = [];
  const buildings: Building[] = [];
  for (const f of plan.features) {
    if (f.kind !== 'station') continue;
    const from = f.c0 + (STATION_STRAIGHT - PLATFORM_LENGTH) / 2;
    const to = from + PLATFORM_LENGTH;
    const path: Pose[] = [];
    for (let c = from; c <= to + 1e-6; c += 5) path.push({ ...centreAt(plan.pieces, c), y: f.height });
    stations.push({
      name: f.name,
      from,
      to,
      height: f.height,
      path,
      // Trains draw up to the far end of the platform: east on the Down, west on the Up.
      stops: { down: down(to - STOP_SHORT, 1), up: up(from + STOP_SHORT, -1) },
    });
    // The booking office at street level, behind the Down platform.
    const mid = centreAt(plan.pieces, (from + to) / 2);
    const r = rightOf(mid.heading);
    const out = -(HALF + PLATFORM_EDGE + PLATFORM_WIDTH + 5);
    buildings.push({
      kind: 'station',
      x: mid.x + r.x * out,
      z: mid.z + r.z * out,
      length: 32,
      depth: 9,
      angle: mid.heading,
      height: 8,
      storeys: 2,
      roof: 'hipped',
      material: chance(rng, 0.5) ? 'stone' : 'redBrick',
      tint: rng(),
    });
  }

  const t = TERMINUS;
  const terminus: Terminus = {
    name: plan.terminus,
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
    engineShed: { roads: [...t.shedRoads], x0: t.shedX[0], x1: t.shedX[1], coal: { ...t.coal } },
  };
  const dockPlan = planDocks({ name: dockFeature.name, origin: dockOrigin, chainage: dockFeature.c0, basinX0, quays, centreline, rng });
  const docks: Docks = dockPlan.docks;
  const reserved: Network['reserved'] = [...dockPlan.reserved];
  buildings.push(...dockPlan.buildings);
  const f = { x: Math.cos(origin.heading), z: Math.sin(origin.heading) };
  const r = rightOf(origin.heading);
  for (let x = t.headhouse.x0 - 6; x <= t.shed.x1; x += 8) {
    for (let z = t.shed.z0 - 4; z <= t.shed.z1 + 4; z += 8) reserved.push({ x: origin.x + f.x * x + r.x * z, z: origin.z + f.z * x + r.z * z });
  }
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
  // each yard's headshunt, where a yard engine stands between jobs.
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
  ];
  const towerAt = atTerminus(shedColumnX + 2, t.shedRoads[2] + 7.5);
  const waterTower = { ...towerAt, length: 9, width: 6, height: 9 };
  for (let x = -6; x <= 6; x += 3) for (let z = -5; z <= 5; z += 3) reserved.push({ x: towerAt.x + Math.cos(origin.heading) * x - Math.sin(origin.heading) * z, z: towerAt.z + Math.sin(origin.heading) * x + Math.cos(origin.heading) * z });

  // Two road bridges over the river, clear of the dock estate and the line's ends.
  const bridges: Bridge[] = [];
  const dockFrom = dockFeature.c0 - 150;
  const dockTo = dockFeature.c0 + DOCK.straight + 150;
  const river = DOCK.river;
  for (const [fraction, kind] of [
    [0.3, 'stoneArches'],
    [0.72, 'girder'],
  ] as const) {
    let c = plan.length * fraction;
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
    };
    bridges.push(bridge);
    reserved.push(...bridgeClearance(bridge, 30, 9));
  }

  // Hills in the longest open stretches, where nothing of the railway's or
  // the river's needs the ground level.
  const busy: Array<[number, number]> = [[0, TERMINUS.straight + 150], [plan.length - 120, plan.length]];
  for (const f of plan.features) {
    if (f.kind === 'yard') busy.push([f.c0 - 350, f.c0 + YARD_STRAIGHT + 150]);
    else if (f.kind === 'station') busy.push([f.c0 - 200, f.c0 + STATION_STRAIGHT + 200]);
    else busy.push([f.c0 - 200, f.c0 + DOCK.straight + 200]);
  }
  for (const b of bridges) {
    const near = centreline.reduce((a, q) => ((q.x - b.x) ** 2 + (q.z - b.z) ** 2 < (a.x - b.x) ** 2 + (a.z - b.z) ** 2 ? q : a));
    busy.push([near.chainage - 90, near.chainage + 90]);
  }
  const terrain = new Terrain(planHills(busy, plan.length, mulberry32(seed ^ 0x51ab)), new LineFrame(centreline));

  // West to east: the Down line was laid from the east, so reverse.
  const networkYards: NetworkYard[] = laid.reverse().map((l) => {
    // The Up main's signals, worked from the same box.
    const toe = yards.find((y) => y.name === l.name)!.toe;
    const layout = yardSignals(l.yard);
    const pre = initials(l.name);
    layout.junction.crossover = { down: `${pre} P7`, up: `${pre} P8` };
    // The disc stands on the Down a little beyond the crossover, facing an engine setting back.
    layout.sites.crossover = { disc: down(toe + CROSSOVER.down + CROSSOVER.discBeyond, -1) };
    layout.sites.up = {
      distant: up(toe + UP_SIGNAL_OFFSETS.distant, -1),
      home: up(toe + UP_SIGNAL_OFFSETS.home, -1),
      starter: up(toe + UP_SIGNAL_OFFSETS.starter, -1),
    };
    return { name: l.name, layout };
  });

  const places: Place[] = [
    place(terminus.name, 'terminus', 0, [
      // Both mains end at the buffers under the trainshed.
      { name: 'Up platform', at: terminus.stop },
      { name: 'Down platform', at: down(STOP_SHORT + 2, -1) },
      { name: 'Bay', at: toBuffers(track, terminus.bay) },
      { name: 'Carriage siding', at: toBuffers(track, terminus.siding) },
    ]),
    place(`${plan.terminus.split(' ')[0]} Shed`, 'shed', TERMINUS.shedX[0], [1, 2, 3].map((n) => ({ name: `Shed road ${n}`, at: toBuffers(track, deadEnd(track, `Shed road ${n}`)) }))),
    ...stations.map((st) => place(st.name, 'station', st.from, [
      { name: 'Down platform', at: st.stops.down },
      { name: 'Up platform', at: st.stops.up },
    ])),
    ...networkYards.map((y) => place(`${y.name} Sidings`, 'yard', yards.find((f) => f.name === y.name)!.toe, [
      ...y.layout.roadSegments.map((seg, i) => ({ name: `Road ${i + 1}`, at: toBuffers(track, seg) })),
      { name: 'Headshunt', at: toBuffers(track, y.layout.headshunt) },
    ])),
    place(`${docks.name} Docks`, 'docks', dockFeature.c0, [
      { name: 'North quay', at: toBuffers(track, docks.quays.north) },
      { name: 'Warehouse siding', at: toBuffers(track, docks.quays.warehouse) },
      { name: 'South quay', at: toBuffers(track, docks.quays.south) },
      { name: 'Headshunt', at: toBuffers(track, deadEnd(track, 'Dock headshunt')) },
    ]),
  ].sort((a, b) => a.chainage - b.chainage);

  return {
    seed,
    track,
    terrain,
    terminus,
    bridges,
    waterColumns,
    waterTower,
    docks,
    reserved,
    yards: networkYards,
    stations,
    // Trains come on near the start of each line, the rear a little way in from the buffers.
    starts: { down: down(START_IN, 1), up: up(plan.length - START_IN, -1) },
    centreline,
    length: plan.length,
    buildings,
    places,
  };
}

/**
 * The stopping service on each line: Down trains east, calling at every
 * station; Up trains west. One each way every `interval` seconds, the Up
 * half an interval behind the Down.
 */
export function passengerRoutes(network: Network, interval = 360, first = 30): ServiceRoute[] {
  const dwell = 30;
  const stations = network.places.filter((p) => p.kind === 'station');
  const terminus = network.places.find((p) => p.kind === 'terminus')!;
  const stop = (p: Place, road: string) => ({ name: p.name, at: roadOf(p, road).at, dwell });
  return [
    {
      name: 'Down',
      start: network.starts.down,
      stops: stations.map((s) => stop(s, 'Down platform')),
      first,
      interval,
    },
    {
      name: 'Up',
      start: network.starts.up,
      // West at the end of the run: into the terminus.
      stops: [...[...stations].reverse(), terminus].map((s) => stop(s, 'Up platform')),
      first: first + interval / 2,
      interval,
    },
  ];
}

// ---- Planning the line -------------------------------------------------------

function planLine(rng: Rng): Plan {
  const pieces: Piece[] = [];
  let pose: Pose = { x: 0, y: 0, z: range(rng, -120, 120), heading: range(rng, -0.12, 0.12) };
  let c = 0;
  const add = (length: number, curvature: number) => {
    if (length < 1e-6) return;
    pieces.push({ c0: c, length, curvature, start: pose });
    pose = poseAlong(geometry(pose, length, curvature), length);
    c += length;
  };
  /** A curve towards a new heading, drawing the line back towards the middle of the city. */
  const curve = () => {
    const target = clamp(-pose.z / 900 + range(rng, -0.25, 0.25), -0.32, 0.32);
    const angle = target - pose.heading;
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

  // Every place a different name, and different initials (they prefix its points).
  const used = new Set<string>();
  const name = () => {
    for (;;) {
      const n = pick(rng, FIRST) + pick(rng, SECOND);
      if (!used.has(n) && !used.has(initials(n))) {
        used.add(n).add(initials(n));
        return n;
      }
    }
  };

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
  // first yard for its distant signal and the approach to it.
  const terminus = `${name()} ${pick(rng, TERMINUS_SUFFIX)}`;
  add(TERMINUS.straight, 0);
  link(800);
  const order = ['yard', 'station', 'yard', 'docks', 'station'] as const;
  order.forEach((kind, i) => {
    const height = kind === 'station' && chance(rng, 0.65) ? VIADUCT_HEIGHT : 0;
    const linkLength = Math.max(kind === 'station' ? 200 : 320, rampRoom(height));
    if (i > 0) {
      const from = c;
      link(linkLength);
      ramp(from, height);
    }
    const c0 = c;
    profile.push({ c: c0, h: height });
    if (kind === 'yard') {
      add(YARD_STRAIGHT, 0);
      features.push({ kind, c0, toe: c0 + YARD_LENGTH_BEFORE_TOE, name: name() });
    } else if (kind === 'docks') {
      // Low-lying, and straight past the whole basin.
      add(DOCK.straight, 0);
      features.push({ kind, c0, name: name() });
    } else {
      add(STATION_STRAIGHT, 0);
      const n = name();
      features.push({ kind, c0, height, name: `${n}${pick(rng, STATION_SUFFIX)}` });
    }
    profile.push({ c, h: height });
  });
  // Down to the ground again, and on out of the city.
  const from = c;
  link(Math.max(250, rampRoom(0)));
  ramp(from, 0);
  add(300, 0);
  profile.push({ c, h: 0 });
  // Centre the line on the city.
  const shift = -pose.x / 2;
  for (const p of pieces) p.start = { ...p.start, x: p.start.x + shift };
  return { pieces, length: c, profile, features, terminus };
}

const FIRST = ['Black', 'Mill', 'Stone', 'Ash', 'Bram', 'Thorn', 'Kirk', 'Craig', 'Hollin', 'Moss', 'Cold', 'Clay', 'Brad', 'Rush', 'Whin', 'Pol'];
const SECOND = ['brook', 'gate', 'field', 'ley', 'hill', 'side', 'bank', 'burn', 'cross', 'haugh', 'wood', 'shaw', 'mount', 'lee'];
const STATION_SUFFIX = ['', ' Road', ' Street', ' Central', ' Bridge'];

/** Two letters for a name's points: "Millgate" → "MG". */
function initials(name: string): string {
  const second = SECOND.find((s) => name.toLowerCase().endsWith(s));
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
): (c: number, facing: Direction) => TrackPosition {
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

  return (c, facing) => {
    const piece = laid.find((p) => c >= Math.min(p.cA, p.cB) - 1e-9 && c <= Math.max(p.cA, p.cB) + 1e-9);
    if (!piece) throw new Error(`${name}: no plain line at chainage ${c.toFixed(1)}`);
    const forward = piece.cB > piece.cA;
    return { seg: piece.seg, s: Math.abs(c - piece.cA) * piece.factor, dir: (forward ? facing : -facing) as Direction };
  };
}
