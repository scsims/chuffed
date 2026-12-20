import type { Vec2 } from './city';
import { chance, intRange, pick, range, type Rng } from './random';

/**
 * The small craft of the fishing ports and the resorts, of the years between
 * sail and motor: steam drifters, sailing smacks and luggers, many of the
 * luggers with an engine put in and a wheelhouse over it, new motor boats,
 * and open cobles and punts worked with oars; and among them the yachts, and
 * the last of the sailing traders, topsail schooners and barquentines.
 */
export type CraftKind = 'drifter' | 'smack' | 'lugger' | 'motor' | 'coble' | 'punt' | 'cutter' | 'yawl' | 'schooner' | 'barquentine';

/** How long each is from and to, how broad for her length, how deep from keel to deck, and how much of that's under water, m. */
export const CRAFT: Record<CraftKind, { length: readonly [number, number]; beam: number; depth: number; draught: number }> = {
  drifter: { length: [24, 28], beam: 0.215, depth: 3.3, draught: 2.1 },
  smack: { length: [19, 23], beam: 0.245, depth: 3, draught: 2 },
  lugger: { length: [11, 14.5], beam: 0.285, depth: 2.2, draught: 1.3 },
  motor: { length: [9, 13], beam: 0.3, depth: 2, draught: 1.1 },
  coble: { length: [7.8, 9.4], beam: 0.27, depth: 1, draught: 0.4 },
  punt: { length: [3.9, 5], beam: 0.35, depth: 0.62, draught: 0.2 },
  cutter: { length: [9, 13], beam: 0.265, depth: 1.9, draught: 1.1 },
  yawl: { length: [14, 18], beam: 0.23, depth: 2.4, draught: 1.4 },
  schooner: { length: [28, 33], beam: 0.225, depth: 4, draught: 2.7 },
  barquentine: { length: [38, 43], beam: 0.195, depth: 4.8, draught: 3.2 },
};
/** Those that fish, and have a number on the bows for it. */
export const FISHES: ReadonlySet<CraftKind> = new Set<CraftKind>(['drifter', 'smack', 'lugger', 'motor', 'coble']);

export interface Craft extends Vec2 {
  kind: CraftKind;
  length: number;
  /** The way her bow points. */
  heading: number;
  /** Her port's letters and her number, painted on her bows. */
  number?: string;
  /** Set and drawing; hoisted loose to dry; or stowed. */
  sails: 'set' | 'drying' | 'stowed';
  /** For what else is her own: her colours, and how she's fitted out. */
  seed: number;
}

/** A craft under way, up and down one stretch of water: two long legs, and a turn at each end. */
export interface Cruise {
  craft: Craft;
  /** Half a leg, and how wide she turns, m. */
  half: number;
  turn: number;
  /** m/s. */
  speed: number;
  /** How far round she is to begin with, m. */
  from: number;
}

/** Where a craft under way is, so many seconds into the day. The legs lie along her `craft.heading`, about where she's given as being. */
export function cruiseAt({ craft, half, turn, speed, from }: Cruise, time: number): Vec2 & { heading: number } {
  const round = Math.PI * turn;
  const whole = 4 * half + 2 * round;
  const d = (((from + speed * time) % whole) + whole) % whole;
  // Along the one leg, round, back along the other, and round again.
  let [a, b, h] = [0, 0, 0];
  if (d < 2 * half) [a, b, h] = [d - half, -turn, 0];
  else if (d < 2 * half + round) {
    h = (d - 2 * half) / turn;
    [a, b] = [half + Math.sin(h) * turn, -Math.cos(h) * turn];
  } else if (d < 4 * half + round) [a, b, h] = [half - (d - 2 * half - round), turn, Math.PI];
  else {
    h = Math.PI + (d - 4 * half - round) / turn;
    [a, b] = [-half + Math.sin(h) * turn, -Math.cos(h) * turn];
  }
  const [c, s] = [Math.cos(craft.heading), Math.sin(craft.heading)];
  return { x: craft.x + a * c - b * s, z: craft.z + a * s + b * c, heading: craft.heading + h };
}

/** A port's letters: the first of its name, and the next that's a consonant. */
export const portLetters = (town: string): string => {
  const s = town.toUpperCase().replace(/[^A-Z]/g, '');
  return s[0]! + ([...s.slice(1)].find((l) => !'AEIOU'.includes(l) && l !== s[0]) ?? 'X');
};

export function newCraft(rng: Rng, kind: CraftKind, at: Vec2, heading: number, sails: Craft['sails'], letters?: string, length = range(rng, ...CRAFT[kind].length)): Craft {
  const c: Craft = { kind, x: at.x, z: at.z, heading, length, sails, seed: Math.floor(rng() * 0x7fffffff) };
  if (letters && FISHES.has(kind)) c.number = `${letters}${intRange(rng, 11, 489)}`;
  return c;
}

/** Whether two craft lying where they are would touch, with `room` to spare. */
export function fouls(a: Craft, b: Craft, room = 0): boolean {
  const box = (c: Craft) => ({ l: c.length / 2 + room / 2, w: (c.length * CRAFT[c.kind].beam) / 2 + room / 2, x: Math.cos(c.heading), z: Math.sin(c.heading) });
  const [p, q] = [box(a), box(b)];
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const cos = Math.abs(p.x * q.x + p.z * q.z);
  const sin = Math.abs(p.x * q.z - p.z * q.x);
  // Apart along one or other's length or breadth, or not at all.
  const apart = (o: typeof p, other: typeof p) =>
    Math.abs(dx * o.x + dz * o.z) > o.l + other.l * cos + other.w * sin || Math.abs(-dx * o.z + dz * o.x) > o.w + other.l * sin + other.w * cos;
  return !apart(p, q) && !apart(q, p);
}

/** A harbour for a fleet to lie in, in a frame of its own: x along the quay, `out` from its edge. */
export interface Haven {
  at: (x: number, out: number) => Vec2;
  /** The way out from the quay, and the way along it. */
  seaward: number;
  along: number;
  /** The quay's ends, which are the insides of the piers. */
  x0: number;
  x1: number;
  /** How far out the piers begin, and how far out they go. */
  pier: readonly [number, number];
  /** The way in, kept clear: from x to x. */
  lane: readonly [number, number];
}

/** What's along the quays, by how often. Every port has its own leaning. */
const QUAY: CraftKind[] = ['drifter', 'smack', 'lugger', 'motor'];
const SMALL: CraftKind[] = ['lugger', 'motor', 'motor', 'coble', 'coble', 'punt'];
const AFLOAT: CraftKind[] = ['coble', 'punt', 'punt', 'motor', 'lugger', 'cutter', 'cutter', 'yawl'];

/** A port's fleet, at home: moored bows out along the quay, alongside the piers, and to buoys in the middle; with a trader in. */
export function planFleet(rng: Rng, haven: Haven, town: string): Craft[] {
  const letters = portLetters(town);
  const out: Craft[] = [];
  const add = (c: Craft, room: number) => {
    if (out.some((o) => fouls(o, c, room))) return false;
    out.push(c);
    return true;
  };
  const rest = (kind: CraftKind) => (kind !== 'punt' && kind !== 'coble' && chance(rng, 0.28) ? 'drying' : 'stowed');
  const leaning = QUAY.flatMap((k) => Array.from({ length: intRange(rng, 2, 6) }, () => k));
  // Along the quay, sterns to it.
  for (let x = haven.x0 + 12; x < haven.x1 - 10; ) {
    if (chance(rng, 0.2)) {
      x += range(rng, 5, 12);
      continue;
    }
    const kind = pick(rng, leaning);
    const c = newCraft(rng, kind, { x: 0, z: 0 }, haven.seaward + range(rng, -0.03, 0.03), rest(kind), letters);
    const half = (c.length * CRAFT[kind].beam) / 2;
    add({ ...c, ...haven.at(x + half, c.length / 2 + 1.5) }, 0.4);
    x += half * 2 + range(rng, 0.9, 2.2);
  }
  // A sailing trader alongside one of the piers, with her cargo of coal or clay.
  const trader = newCraft(rng, chance(rng, 0.65) ? 'schooner' : 'barquentine', { x: 0, z: 0 }, haven.seaward, 'stowed');
  const side = chance(rng, 0.5) ? haven.x0 : haven.x1;
  const inward = side === haven.x0 ? 1 : -1;
  const berth = haven.pier[1] - trader.length / 2 - 12;
  add({ ...trader, ...haven.at(side + inward * ((trader.length * CRAFT[trader.kind].beam) / 2 + 0.7), berth) }, 1);
  // The small fry along the piers' insides.
  for (const [x, way] of [[haven.x0, 1], [haven.x1, -1]] as const) {
    for (let d = haven.pier[0]; d < haven.pier[1] - 8; ) {
      const kind = pick(rng, SMALL);
      const c = newCraft(rng, kind, { x: 0, z: 0 }, haven.seaward + (chance(rng, 0.5) ? Math.PI : 0), rest(kind), letters);
      add({ ...c, ...haven.at(x + way * ((c.length * CRAFT[kind].beam) / 2 + 0.6), d + c.length / 2) }, 1);
      d += c.length + range(rng, 2, 12);
    }
  }
  // And to moorings in the middle, all lying head to the same breeze.
  const breeze = haven.along + range(rng, -0.5, 0.5);
  for (let n = 0; n < 34; n++) {
    const x = range(rng, haven.x0 + 22, haven.x1 - 22);
    if (x > haven.lane[0] && x < haven.lane[1]) continue;
    const kind = pick(rng, AFLOAT);
    add(newCraft(rng, kind, haven.at(x, range(rng, 48, haven.pier[1] - 22)), breeze + range(rng, -0.12, 0.12), rest(kind), letters), 9);
  }
  return out;
}

/**
 * Craft under sail off the land, each on a stretch of its own, the next
 * further out: `at` gives a place so far along from the middle and so far
 * out, and `along` the way the coast runs there.
 */
export function planCruises(rng: Rng, kinds: CraftKind[], at: (x: number, out: number) => Vec2, along: number, nearest: number, town: string): Cruise[] {
  let out = nearest;
  return kinds.map((kind) => {
    const turn = kind === 'schooner' || kind === 'barquentine' ? range(rng, 60, 75) : range(rng, 24, 36);
    out += turn;
    const craft = newCraft(rng, kind, at(range(rng, -160, 160), out), along, 'set', portLetters(town));
    out += turn + CRAFT[kind].length[1] / 2 + 12;
    return { craft, turn, half: range(rng, 160, 320), speed: kind === 'motor' ? range(rng, 2.6, 3.4) : range(rng, 1.7, 2.6), from: range(rng, 0, 1500) };
  });
}
