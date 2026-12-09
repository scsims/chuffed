import {
  layYard,
  poseAlong,
  radToDeg,
  Track,
  TrackCursor,
  YARD_LENGTH_BEFORE_TOE,
  YARD_TURNOUT,
  yardSignals,
  type Direction,
  type Pose,
  type SegmentId,
  type ServiceRoute,
  type SmallYard,
  type TrackPosition,
} from '../sim';
import type { Building } from './city';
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
 *   and some up on brick viaducts, as the lines came into Manchester.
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
const YARD_STRAIGHT = YARD_LENGTH_BEFORE_TOE + 40;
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

export interface Network {
  seed: number;
  track: Track;
  yards: NetworkYard[];
  stations: Station[];
  /** Where trains start their run on each line: the rear of the train, facing the way it runs. */
  starts: { down: TrackPosition; up: TrackPosition };
  /** Poses along the centre line between the running lines every 5 m, at formation height, with chainage. */
  centreline: Array<Pose & { chainage: number }>;
  length: number;
  /** Station buildings, for the city to draw. */
  buildings: Building[];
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

type Feature = { kind: 'yard'; c0: number; toe: number; name: string } | { kind: 'station'; c0: number; height: number; name: string };

interface Plan {
  pieces: Piece[];
  length: number;
  profile: Array<{ c: number; h: number }>;
  features: Feature[];
}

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
  const down = layLine(track, sections, -HALF, 'Down main', 'backward', hooks);
  const up = layLine(track, sections, HALF, 'Up main', 'forward', []);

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

  return {
    seed,
    track,
    // West to east: the Down line was laid from the east, so reverse.
    yards: laid.reverse().map((l) => ({ name: l.name, layout: yardSignals(l.yard) })),
    stations,
    // Trains come on near the start of each line, the rear a little way in from the buffers.
    starts: { down: down(START_IN, 1), up: up(plan.length - START_IN, -1) },
    centreline,
    length: plan.length,
    buildings,
  };
}

/**
 * The stopping service on each line: Down trains east, calling at every
 * station; Up trains west. One each way every `interval` seconds, the Up
 * half an interval behind the Down.
 */
export function passengerRoutes(network: Network, interval = 360, first = 30): ServiceRoute[] {
  const dwell = 30;
  const stations = [...network.stations].sort((a, b) => a.from - b.from);
  return [
    {
      name: 'Down',
      start: network.starts.down,
      stops: stations.map((s) => ({ name: s.name, at: s.stops.down, dwell })),
      first,
      interval,
    },
    {
      name: 'Up',
      start: network.starts.up,
      stops: [...stations].reverse().map((s) => ({ name: s.name, at: s.stops.up, dwell })),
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

  // Room before the first yard for its distant signal and the approach to it,
  // and for passenger trains to come on and go off out of sight of it.
  link(1000);
  const order = ['yard', 'station', 'yard', 'station'] as const;
  order.forEach((kind, i) => {
    const height = kind === 'yard' ? 0 : chance(rng, 0.65) ? VIADUCT_HEIGHT : 0;
    const linkLength = Math.max(kind === 'yard' ? 320 : 200, rampRoom(height));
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
  return { pieces, length: c, profile, features };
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
