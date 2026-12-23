import { wagonOf, gwrLabel, LARGE_PRAIRIE, MOGUL, PANNIER, type Company, BRAKE_VAN_20T, CATTLE_WAGON, CONFLAT, COVERED_VAN, engineLabel, FOWLER_4F, FOWLER_4P_TANK, JINTY, LNWR_BRAKE_VAN, MIDLAND_BRAKE_VAN, OPEN_WAGON_12T, type DutyTask, type EngineChoice, type Railway, type Vehicle, type VehicleSpec } from '../sim';
import { intRange as between, mulberry32, pick, type Rng } from './random';
import type { Network } from './network';

/**
 * The home yard's wagons and the jobs its pilot's given with them, made up
 * for each seed: what stands on each of the four roads, and three or four
 * jobs of sorting it: wagons buried in a road to be got out of it, a road
 * to be cleared on to another, a goods to be made up with its van.
 *
 * Each road's open only at its ladder end, and the pilot has its wagons in
 * front of it, so what's taken last off a road is what goes first on to the
 * next. Every job's worked out as moves, wagon by wagon, before it's given:
 * so it can be done, with room on every road and in the headshunt.
 */

export type Shift = 'day' | 'night';
type Kind = 'coal' | 'empties' | 'vans' | 'cattle' | 'containers' | 'brake';

export interface YardWagon {
  spec: VehicleSpec;
  label: string;
  kind: Kind;
  /** Of what it can carry. */
  load: number;
  /** Its brake pinned down. */
  pinned?: boolean;
}

/** The pilot couples on to the first wagons on a road, from the ladder end, and draws them out; or leaves those farthest from it on a road. */
export interface PilotMove {
  type: 'take' | 'leave';
  /** From 0. */
  road: number;
  /** From the ladder end. */
  labels: string[];
}

export interface PilotJob {
  text: string;
  labels: string[];
  /** Where they're to stand, from 0. */
  road: number;
  /** All to be coupled up with this one. */
  on?: string;
  moves: PilotMove[];
}

export interface PilotShift {
  /** Road by road, each from the ladder end. */
  roads: YardWagon[][];
  jobs: PilotJob[];
}

/** What a small yard's roads hold, m, with something over to stand clear of the ladder. */
const ROOM = [128, 84, 79, 74];
/** The last wagon stands this far off the buffers, m. */
const OFF_BUFFERS = 4;
/** What the headshunt holds in front of the longest of the engines, m. */
const HEADSHUNT = 66;
/** No more moves than this in one job, nor in a shift: an hour or two's work. */
const JOB_MOVES = 10;
const SHIFT_MOVES = 24;

const lengthOf = (ws: YardWagon[]) => ws.reduce((m, w) => m + w.spec.lengthOverBuffers + w.spec.couplingSlack, 0);

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NAMES: Record<Kind, [one: string, many: string]> = {
  coal: ['wagon of coal', 'wagons of coal'],
  empties: ['empty wagon', 'empty wagons'],
  vans: ['covered van', 'covered vans'],
  cattle: ['cattle wagon', 'cattle wagons'],
  containers: ['container flat', 'container flats'],
  brake: ['brake van', 'brake vans'],
};
const count = (n: number, kind: Kind) => (n === 1 ? NAMES[kind][0] : `${NUMBERS[n]} ${NAMES[kind][1]}`);

/** The moves to get some of a road's wagons on to another, the rest left where they came from or out of the way; null if there isn't room. The roads are left as they'd be after. */
function getOut(roads: YardWagon[][], from: number, wanted: ReadonlySet<YardWagon>, to: number, keepOff: ReadonlySet<number>): PilotMove[] | null {
  const moves: PilotMove[] = [];
  const room = (k: number) => ROOM[k]! - lengthOf(roads[k]!);
  while (roads[from]!.some((w) => wanted.has(w))) {
    // Down to the last of them, or as many as the headshunt takes.
    let n = Math.max(...roads[from]!.map((w, i) => (wanted.has(w) ? i + 1 : 0)));
    while (lengthOf(roads[from]!.slice(0, n)) > HEADSHUNT) n--;
    const held = roads[from]!.splice(0, n);
    moves.push({ type: 'take', road: from, labels: held.map((w) => w.label) });
    while (held.length) {
      const good = wanted.has(held.at(-1)!);
      let k = held.length;
      while (k > 0 && wanted.has(held[k - 1]!) === good) k--;
      const cut = held.splice(k);
      const done = !held.some((w) => wanted.has(w)) && !roads[from]!.some((w) => wanted.has(w));
      const spare = [0, 1, 2, 3].filter((r) => r !== from && r !== to && !keepOff.has(r)).sort((a, b) => room(b) - room(a));
      const road = good ? to : done ? from : spare[0];
      if (road === undefined || room(road) < lengthOf(cut)) return null;
      roads[road]!.unshift(...cut);
      moves.push({ type: 'leave', road, labels: cut.map((w) => w.label) });
    }
  }
  return moves;
}

/** The yard as the shift finds it. */
function stockYard(network: Network, rng: Rng): YardWagon[][] {
  const used = new Set<string>();
  const label = (make: () => string) => {
    for (;;) {
      const l = make();
      if (!used.has(l)) return used.add(l), l;
    }
  };
  const owners = [
    'Ashworth Coal Co.', 'Wardle Bros.', 'Bradshaw & Sons', 'Hulme & Pryce', 'Kirkby Coal Co.',
    ...network.towns.map((t) => `${t.name} Gas Works`),
    ...network.minerals.filter((m) => m.kind === 'colliery').map((m) => m.name),
  ];
  const wagon = (kind: Kind): YardWagon => wagonOf(network.company ?? 'lms', drawn(kind));
  const drawn = (kind: Kind): YardWagon => {
    const lms = (from: number, n: number) => label(() => `LMS ${from + Math.floor(rng() * n)}`);
    const open = () => (rng() < 0.35 ? lms(320000, 9000) : label(() => `${pick(rng, owners)} ${between(rng, 2, 399)}`));
    switch (kind) {
      case 'coal':
        return { spec: OPEN_WAGON_12T, label: open(), kind, load: 0.75 + 0.25 * rng() };
      case 'empties':
        return { spec: OPEN_WAGON_12T, label: open(), kind, load: 0 };
      case 'vans':
        return { spec: COVERED_VAN, label: lms(520000, 9000), kind, load: 0.7 * rng() };
      case 'cattle':
        return { spec: CATTLE_WAGON, label: lms(15000, 900), kind, load: 0 };
      case 'containers':
        return { spec: CONFLAT, label: lms(330000, 900), kind, load: 0.3 + 0.4 * rng() };
      case 'brake':
        return { spec: pick(rng, [MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN, BRAKE_VAN_20T]), label: label(() => `LMS brake van ${365000 + Math.floor(rng() * 900)}`), kind, load: 0, pinned: true };
    }
  };
  const kinds: Kind[] = ['coal', 'coal', 'empties', 'vans', 'vans', 'cattle', 'containers'];
  const roads = [between(rng, 5, 9), between(rng, 0, 6), between(rng, 0, 5), between(rng, 1, 5)].map((n) => {
    const road: YardWagon[] = [];
    // In lots, as they came.
    while (road.length < n) {
      const kind = pick(rng, kinds);
      for (let k = between(rng, 1, kind === 'cattle' || kind === 'containers' ? 2 : 4); k > 0 && road.length < n; k--) road.push(wagon(kind));
    }
    return road;
  });
  // A van or two for the trains made up here.
  for (let k = between(rng, 1, 2); k > 0; k--) pick(rng, roads.slice(0, 3)).push(wagon('brake'));
  for (const w of roads.flat()) if (w.kind !== 'brake' && rng() < 0.12) w.pinned = true;
  return roads;
}

/** A job drawn, and done on `roads`; `kept`: the road a goods is made up on, that nothing more's to go on. */
type Draw = (roads: YardWagon[][], rng: Rng, network: Network, kept: ReadonlySet<number>) => PilotJob | null;

const some = (roads: YardWagon[][], kept: ReadonlySet<number>) => roads.flatMap((r, i) => (r.length && !kept.has(i) ? [i] : []));
const others = (from: number, kept: ReadonlySet<number>) => [0, 1, 2, 3].filter((r) => r !== from && !kept.has(r));

/** All of one kind out of a road, on to another. */
const sortOut: Draw = (roads, rng, _, kept) => {
  const from = pick(rng, some(roads, kept));
  if (from === undefined) return null;
  const kind = pick(rng, [...new Set(roads[from]!.map((w) => w.kind))]);
  const wagons = roads[from]!.filter((w) => w.kind === kind);
  if (kind === 'brake' || wagons.length === roads[from]!.length) return null;
  // Merchants' coal to the staithes and vans to the goods shed, both on Road 4.
  const forFour = from !== 3 && !kept.has(3) && (kind === 'coal' || kind === 'vans' || kind === 'containers') && rng() < 0.6;
  const to = forFour ? 3 : pick(rng, others(from, kept));
  const why = forFour ? { coal: ' for the merchants', vans: ' for the goods shed', containers: ' for the crane', empties: '', cattle: '', brake: '' }[kind] : '';
  const moves = getOut(roads, from, new Set(wagons), to, kept);
  return moves && { text: `The ${count(wagons.length, kind)} out of Road ${from + 1} on to Road ${to + 1}${why}`, labels: wagons.map((w) => w.label), road: to, moves };
};

/** A road wanted empty. */
const clearRoad: Draw = (roads, rng, _, kept) => {
  const from = pick(rng, some(roads, kept));
  if (from === undefined) return null;
  const to = pick(rng, others(from, kept));
  const wagons = [...roads[from]!];
  if (wagons.length < 2 || wagons.length > 7) return null;
  const moves = getOut(roads, from, new Set(wagons), to, kept);
  return moves && { text: `Road ${from + 1} cleared: ${wagons.length === 2 ? 'both' : `all ${NUMBERS[wagons.length]}`} wagons on to Road ${to + 1}`, labels: wagons.map((w) => w.label), road: to, moves };
};

/** A goods made up on an empty road: a van, and all of one kind from each of one or two roads. */
const makeUp: Draw = (roads, rng, network) => {
  const to = roads.findIndex((r) => !r.length);
  const at = roads.findIndex((r) => r.some((w) => w.kind === 'brake'));
  if (to < 0 || at < 0) return null;
  const van = roads[at]!.find((w) => w.kind === 'brake')!;
  const keep = new Set([to]);
  const moves = getOut(roads, at, new Set([van]), to, keep);
  if (!moves) return null;
  const parts: string[] = [];
  const labels = [van.label];
  const kinds = new Set<string>();
  for (let k = between(rng, 1, 2); k > 0; k--) {
    const from = pick(rng, some(roads, keep));
    if (from === undefined) return null;
    const kind = pick(rng, roads[from]!).kind;
    const wagons = roads[from]!.filter((w) => w.kind === kind);
    if (kind === 'brake' || kinds.has(`${from}${kind}`)) return null;
    kinds.add(`${from}${kind}`);
    const more = getOut(roads, from, new Set(wagons), to, keep);
    if (!more) return null;
    moves.push(...more);
    parts.push(`the ${count(wagons.length, kind)} from Road ${from + 1}`);
    labels.push(...wagons.map((w) => w.label));
  }
  if (labels.length < 4) return null;
  const where = pick(rng, network.yards.slice(1)).name;
  return { text: `The ${where} goods made up on Road ${to + 1}, all coupled: ${[`the brake van from Road ${at + 1}`, ...parts].join(', ').replace(/, ([^,]*)$/, ' and $1')}`, labels, road: to, on: van.label, moves };
};

/** The home yard's shift: the same for a seed every time, by day and by night. */
export function pilotShift(network: Network, shift: Shift): PilotShift {
  const rng = mulberry32((network.seed ^ (shift === 'day' ? 0x91107 : 0x2091107)) >>> 0);
  for (;;) {
    const roads = stockYard(network, rng);
    if (roads.some((r, i) => lengthOf(r) > ROOM[i]!)) continue;
    const now = roads.map((r) => [...r]);
    const jobs: PilotJob[] = [];
    const moved = new Set<string>();
    const want = between(rng, 3, 4);
    for (let tries = 0; tries < 60 && jobs.length < want; tries++) {
      const draw = jobs.some((j) => j.on) ? pick(rng, [sortOut, sortOut, clearRoad]) : pick(rng, [sortOut, clearRoad, makeUp, makeUp]);
      const after = now.map((r) => [...r]);
      const job = draw(after, rng, network, new Set(jobs.flatMap((j) => (j.on ? [j.road] : []))));
      if (!job || job.moves.length > JOB_MOVES || (draw === clearRoad && jobs.some((j) => j.text.includes('cleared')))) continue;
      // Not the same wagons twice, nor any a job before has put where they're to be.
      const touched = job.moves.flatMap((m) => m.labels);
      if (touched.some((l) => moved.has(l))) continue;
      if (jobs.reduce((n, j) => n + j.moves.length, job.moves.length) > SHIFT_MOVES) continue;
      now.splice(0, 4, ...after);
      for (const l of job.labels) moved.add(l);
      jobs.push(job);
    }
    if (jobs.length === want && jobs.reduce((n, j) => n + j.moves.length, 0) >= 10) return { roads, jobs };
  }
}

/** A road's wagons stood on it, coupled up, the last of them just off the buffers. */
export function standYardWagons(railway: Railway, seg: number, wagons: YardWagon[]): Vehicle[] {
  if (!wagons.length) return [];
  const s = railway.track.segment(seg).length - OFF_BUFFERS - lengthOf(wagons);
  const placed = railway.placeRake({ seg, s, dir: 1 }, wagons.map((w) => [w.spec, w.label]));
  placed.forEach((v, i) => {
    v.load = v.spec.capacity * wagons[i]!.load;
    v.handBrakeOn = wagons[i]!.pinned ?? false;
  });
  return placed;
}

/** The jobs as a turn has them. */
export function pilotTasks(shift: PilotShift, segments: number[]): DutyTask[] {
  return shift.jobs.map((j) => ({ text: j.text, check: { type: 'stand', labels: j.labels, segments: [segments[j.road]!], detached: true, ...(j.on ? { on: j.on } : {}) } }));
}

/** The engines a pilot's turn can be taken with, the usual one first. */
export function pilotEngines(jinty: string, seed: number, company: Company = 'lms'): EngineChoice[] {
  const n = 40 + (seed % 97);
  if (company === 'gwr') {
    return [
      { id: 'jinty', name: 'Pannier tank', spec: PANNIER, label: jinty },
      { id: '4f', name: '43xx Mogul and tender', spec: MOGUL, label: gwrLabel(MOGUL, n) },
      { id: '4p', name: 'Large Prairie tank', spec: LARGE_PRAIRIE, label: gwrLabel(LARGE_PRAIRIE, n % 89) },
    ];
  }
  return [
    { id: 'jinty', name: '3F tank', spec: JINTY, label: jinty },
    { id: '4f', name: '4F goods engine and tender', spec: FOWLER_4F, label: engineLabel(FOWLER_4F, n) },
    { id: '4p', name: '4P passenger tank', spec: FOWLER_4P_TANK, label: engineLabel(FOWLER_4P_TANK, n) },
  ];
}
