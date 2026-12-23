import {
  BOGIE_BOLSTER,
  BRAKE_VAN_20T,
  type Cargo,
  type YardTraffic,
  engineAtFront,
  engineLabel,
  equalOf,
  WorkedBy,
  wagonOf,
  expressTrain,
  FOWLER_4F,
  goodsTrain,
  importFor,
  MARSHALLING_YARD,
  HOT_METAL_LADLE,
  INGOT_CAR,
  MPH,
  OPEN_WAGON_12T,
  ORE_HOPPER,
  parcelsTrain,
  fishTrain,
  perishablesTrain,
  type Perishable,
  railwayTime,
  excursionTrain,
  RECEPTION_ROADS,
  SLAG_LADLE,
  stoppingTrain,
  type StockPlaces,
  type Call,
  type ConsistItem,
  type GameTime,
  type MineralSidingsSpec,
  type TimetabledTrain,
  type TrainKind,
  type TrackPosition,
  type VehicleSpec,
  worksEngine,
  type Work,
  type InternalRailwaySpec,
  type InternalRoad,
  type WorksBerth,
  type WorksPilotSpec,
} from '../sim';
import { planDiagrams, type Diagram } from './diagrams';
import { specialOn, specialTrain } from './specials';
import { specialTo } from './venues';
import { mulberry32 } from './random';
import { cropOn, excursionOn, serviceOn, type GameDate } from './calendar';
import { isCoast } from './regions';
import { allYards, type Network, type NetworkBranch, type NetworkMineral } from './network';
import { DOCK } from './docks';
import { FISH_QUAY, quayName, type FishQuay } from './fishQuay';
import { COAL_REACH, type Stabling } from './stabling';
import { roadOf, type Place } from './places';

/**
 * The day's working timetable for the line, generated from the network's
 * seed: a pattern of stopping trains each way every half hour or every hour
 * (half-hourly in the peaks), expresses through the day (hourly, or only in
 * the peaks and every other hour between), parcels trains early and late,
 * and pick-up goods calling at the yards, each put in a path between the
 * passenger trains where it neither holds one up nor is caught; and more of
 * them through the night, when the line is the goods's. There are no
 * loops to pass in, so each express is put in behind a stopping train far
 * enough that it doesn't catch it before the end of the line. Times are worked out from the
 * distances between places and how fast each kind of train runs, with a
 * little recovery time, and rounded to the minute as the railway did.
 *
 * Down trains start from the terminus; Up trains come on from the east, as
 * if from the rest of the railway, and run in to the terminus. The goods
 * don't use the terminus, a passenger station: the yard beside it is the
 * city's goods depot (`depotOf`). Down goods are made up there, and leave
 * by its exit signal; Up goods cross over and go into it at the end of their
 * run.
 *
 * Each branch has a train each way every hour: down the main from the
 * terminus, calling at the stations short of the junction, and out along
 * the branch to its terminus; and back, from the branch terminus to the
 * main's.
 *
 * Each mineral branch has two trips a day from the goods depot: down the
 * main, up the branch to the works's exchange sidings, where it leaves the
 * wagons it brought and takes the ones waiting, and back up the main into
 * the depot, each way in a path clear of the other trains.
 *
 * And the passenger branch has its goods, one in the early morning and one
 * after dinner: from the depot out to the yard at its town, and once the
 * wagons have been dealt with, back again with the same engine.
 */

/** A goods train's length as it's laid, m: each vehicle and half the slack each side. */
export const laidLength = (formation: ConsistItem[]) => formation.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0);
/** Made up in the depot, the train's leading end stands this far in from the exit signal, m. */
const DEPOT_IN = 15;

/**
 * The city's goods depot: the yard beside the terminus, where its goods
 * and the mineral trips are made up, and come back to.
 */
export function depotOf(network: Network) {
  const place = network.places.filter((p) => p.kind === 'yard' && !p.branch).sort((a, b) => a.chainage - b.chainage)[0]!;
  const { layout, end } = intoYard(network, place);
  return { ...yardStart(network, place, false, READY_BEFORE), layout, end };
}

/** Where a goods starts made up in a yard, to leave: the place, and how long before its time it's put there (or made up), s. */
interface YardStart {
  place: Place;
  lead: number;
  /** Made up inside to leave at `depart`: where it comes on (its rear), and its first call. */
  start(formation: ConsistItem[], depart: GameTime): { rearOf: TrackPosition; call: Call };
}

/**
 * A goods made up in a yard (`place`): engine first just inside the exit
 * signal, to go out on to the Down main; or (`up`) with its van there and
 * the engine at the far end, to set back out and over on to the Up. In a
 * marshalling yard the pilot makes it up (`makeUp`).
 */
function yardStart(network: Network, place: Place, up: boolean, lead: number, makeUp?: Extract<Work, { type: 'refuge' }>['makeUp']): YardStart {
  const { layout, work } = intoYard(network, place);
  return {
    place,
    lead,
    start(formation, depart) {
      const exit = layout.sites.yardExit;
      const inward = { ...exit, dir: (-exit.dir) as 1 | -1 };
      const track = network.track;
      const near = track.move(inward, DEPOT_IN).position;
      const far = track.move(inward, DEPOT_IN + laidLength(formation)).position;
      // Laid from the van: outwards to the engine, or inwards.
      const [front, rearOf] = up ? [{ ...far, dir: inward.dir }, { ...near, dir: inward.dir }] : [{ ...near, dir: exit.dir }, { ...far, dir: exit.dir }];
      return { rearOf, call: { place: place.id, name: place.name, at: front, depart, work: [{ ...work(up), start: true, ...(makeUp ? { makeUp } : {}) }] } };
    },
  };
}

/**
 * A yard (`place`) an Up goods goes into at the end of its run, over the
 * crossover: its layout, the refuge work in (or out), and its last call.
 */
function intoYard(network: Network, place: Place) {
  const yard = allYards(network).find((y) => `${y.name} Sidings` === place.name)!;
  const layout = yard.layout;
  const work = (over: boolean): Extract<Work, { type: 'refuge' }> => ({
    type: 'refuge',
    disc: layout.sites.mainToYard,
    exit: layout.sites.yardExit,
    headshunt: layout.headshunt,
    points: layout.junction.points.replace(/P5$/, 'P0'),
    ...(over ? { over: { disc: layout.sites.crossover!.up!.disc, back: layout.sites.crossover!.disc } } : {}),
  });
  return {
    layout,
    work,
    /** Its last call, coming in off the Up main: standing short of the crossover to go over it and in; at a marshalling yard, to leave its train there for sorting. */
    end(formation: ConsistItem[], arrive: GameTime): Call {
      const up = layout.sites.crossover!.up!.disc;
      const at = network.track.move({ ...up, dir: (-up.dir) as 1 | -1 }, UP_REFUGE_SHORT + laidLength(formation)).position;
      return { place: place.id, name: `${place.name} (into the yard)`, at, arrive, work: [{ ...work(true), ...(yard.kind === 'marshalling' ? { receive: true as const } : {}) }] };
    },
  };
}

/**
 * A marshalling yard's roads, from 1: two reception roads, then one for
 * each of the line's goods yards, the city's depot first, that its through
 * goods bring traffic for; brake vans on the last; anything else on the
 * last but one.
 */
export function marshallingRoads(network: Network): { place: Map<string, number>; vans: number; other: number } {
  const roads = MARSHALLING_YARD.roads;
  const yards = network.places
    .filter((p) => p.kind === 'yard' && !p.branch && network.yards.find((y) => `${y.name} Sidings` === p.name)?.kind !== 'marshalling')
    .sort((a, b) => a.chainage - b.chainage);
  const place = new Map(yards.slice(0, roads - RECEPTION_ROADS - 2).map((p, i) => [p.id, RECEPTION_ROADS + 1 + i]));
  // And one for the docks, next along the line, if there's one to spare.
  const docks = network.places.find((p) => p.kind === 'docks');
  if (docks && place.size < roads - RECEPTION_ROADS - 2) place.set(docks.id, RECEPTION_ROADS + 1 + place.size);
  return { place, vans: roads, other: roads - 1 };
}

/**
 * A through goods is no longer than this, engine and all, m: set back over
 * the crossover at the marshalling yard, its van stops short of the Down
 * starter, which a train of 206 m reaches.
 */
export const THROUGH_LENGTH = 190;

/**
 * A through goods's train from a goods train's: its wagons in cuts of one
 * to four for a place, mixed as a train picked up along the way would be,
 * and each (the van too) labelled with the marshalling yard's road for it.
 */
function throughGoods(formation: ConsistItem[], n: number, roads: ReturnType<typeof marshallingRoads>): ConsistItem[] {
  const rng = mulberry32(n * 7919 + 17);
  const van = formation[0]!;
  const wagons = formation.filter((c) => c.for !== undefined);
  const engine = formation.filter((c) => c !== van && c.for === undefined);
  const cuts: ConsistItem[][] = [];
  for (const place of new Set(wagons.map((c) => c.for!))) {
    const mine = wagons.filter((c) => c.for === place);
    while (mine.length) cuts.push(mine.splice(0, 1 + Math.floor(rng() * 4)));
  }
  for (let i = cuts.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cuts[i], cuts[j]] = [cuts[j]!, cuts[i]!];
  }
  const sorted = (c: ConsistItem): ConsistItem => ({ ...c, sortTo: roads.place.get(c.for!) ?? roads.other });
  return [{ ...van, sortTo: roads.vans }, ...cuts.flat().map(sorted), ...engine];
}

/** The shape of the day's service, chosen from the seed. */
export interface Pattern {
  /** Minutes between stopping trains outside the peaks. */
  stoppers: 30 | 60;
  /** Minutes past the hour the Down and Up stoppers leave the terminus and come on at the east end. */
  down: number;
  up: number;
  /** Expresses every hour of the day, or every hour only in the peaks and every other hour between. */
  express: 'hourly' | 'peaks';
  /** The goods each way, and roughly when each would like to run (hours). */
  goods: number[];
  /** The night goods each way: the same, from the evening round past midnight to the small hours. */
  nightGoods: number[];
  /** The through goods from the east in to the marshalling yard, by day and by night (hours). */
  through: number[];
  nightThrough: number[];
}

const DAY = 24 * 3600;

/** The morning and evening peaks: hours whose trains all run half-hourly, and the expresses every hour. */
const PEAK = (h: number) => (h >= 7 && h <= 9) || (h >= 16 && h <= 19);

export function planPattern(seed: number): Pattern {
  const rng = mulberry32(seed ^ 0x7177);
  const stoppers = rng() < 0.55 ? 30 : 60;
  const down = Math.floor(rng() * 10);
  const up = down + 12 + Math.floor(rng() * 7);
  const express = rng() < 0.6 ? 'hourly' : 'peaks';
  const count = 2 + Math.floor(rng() * 2);
  const goods = Array.from({ length: count }, (_, i) => Math.floor(9 + (i * 11) / count + rng() * 3));
  const nightGoods = [20.25, 21.75, 23.25, 0.75, 2.25].map((h) => (h * 60 + Math.floor(rng() * 45)) / 60);
  // At whole minutes, as every train's booked.
  const through = [10.5, 15.5].map((h) => Math.round((h + rng() * 1.5) * 60) / 60);
  const nightThrough = [Math.round((1 + rng()) * 60) / 60];
  return { stoppers, down, up, express, goods, nightGoods, through, nightThrough };
}

/** The day: every train, and the engine diagrams that work them. */
export interface WorkingDay {
  pattern: Pattern;
  trains: TimetabledTrain[];
  diagrams: Diagram[];
}

export interface DayOptions {
  /** First and last hours trains start in. */
  from?: number;
  to?: number;
  /** The day it is: by the sea, it tells how busy the line is and what's in season. Without one, it's an ordinary day. */
  date?: GameDate;
}

type Kind = 'stopping' | 'express' | 'parcels' | 'goods' | 'perishables';
const SPEED: Record<Kind, number> = { stopping: 45 * MPH, express: 60 * MPH, parcels: 40 * MPH, goods: 30 * MPH, perishables: 40 * MPH };
/** Booked dwell at a station, s (at parcels stations, the time to load the vans; at a yard, to put off the goods's wagons). */
const DWELL: Record<Kind, number> = { stopping: 60, express: 60, parcels: 180, goods: 10 * 60, perishables: 60 };
/** Trains on the same line keep at least this far apart at every place, s. */
const HEADWAY = 4 * 60;
/** A branch train up comes on to the main this long after its place in the hour's pattern, s. */
const AT_JUNCTION = 5 * 60;
/**
 * And at a yard one of them runs by, where the other's a goods calling: it need only be there after
 * the train ahead's gone by, and off the main before the one behind comes, s.
 */
const BY_YARD = 2 * 60;
/**
 * Should a day goods find no path quite clear of the passenger trains at the yards, the one behind's
 * held at the yard's home a little while it gets inside. The longest such holds it'll try for in turn,
 * s, till there's a path: at first none, which is nearly always enough.
 */
const HELD = [-BY_YARD, 0, 2 * 60, 4 * 60, 6 * 60];
/** And for a day goods with no path even so, at any time of the day, s. */
const HELD_LONG = [8 * 60, 12 * 60];
/** A day goods starts within this of the time it would like, s, if it can, or failing that this. */
const DAY_GOODS_WITHIN = [2.5 * 3600, 5 * 3600];
/** A night goods within this. */
const NIGHT_GOODS_WITHIN = 4.5 * 3600;
/** Goods on the same line start at least this far apart, s. */
const GOODS_APART = 40 * 60;
/** Before departure, when a train starting at the terminus is put in the platform, s. */
const READY_BEFORE = 4 * 60;
/** A summer Saturday's relief expresses: an hour's, if there's a path in it; and so far from any other train starting or ending at the terminus, s. */
const RELIEF_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const RELIEF_APART = 8 * 60;
/** And a special, s: long enough for the platform to be cleared. */
const SPECIAL_APART = 6 * 60;
/**
 * An excursion comes on from the east in the first path in these hours, and goes home from the terminus in these, at
 * least so long after, s. Its coaches are clear of the Up platform by so long after it's in, and wanted in the Down one
 * by so long before it leaves; and it's this far from the train on its other side.
 */
const EXCURSION = { out: [9 * 3600, 12 * 3600], /** From a mill town on the line itself, sooner. */ outEarly: 7.25 * 3600, home: [17 * 3600, 20 * 3600], byTheSea: 5 * 3600, setBack: 11 * 60, bringIn: 17 * 60, before: 5 * 60 } as const;
/** From the coast's yards, from when they run, h, and within how long: a port's empty fish vans in, and the catch away; the day's picking; and the milk. */
interface SpecialHours {
  hour: number;
  within: number;
  night?: boolean;
}
const FISH_HOURS: Record<'empties' | 'away', SpecialHours> = { empties: { hour: 6.5, within: 7 }, away: { hour: 18.5, within: 4.5, night: true } };
/** Straight in off the main, it hasn't the time to take that stopping at the yard has, s. */
const QUAY_IN = 120;
/** From stopping at a quay's exit signal to being away over the crossover, s. */
const QUAY_EXIT = 90;
const CROP_HOUR: SpecialHours = { hour: 13.5, within: 6 };
const MILK_HOUR: SpecialHours = { hour: 16.5, within: 3.5 };
/** A fish train's got ready this far from any other train starting where it does, s. */
const FISH_APART = 12 * 60;
/**
 * Allowances on each run between stops. How fast a train gets away, m/s²,
 * averaged up to its speed: as the engines manage it with their booked
 * loads, the last few miles an hour of an express's coming slowly. How
 * hard it's stopped: gently, as a driver feeling for the platform would.
 * And recovery on top, as a fraction, for a check or a moment's lost time.
 */
const accelTo = (v: number) => (v > 50 * MPH ? 0.1 : 0.15);
const DECEL = 0.3;
const RECOVERY = 0.15;

const minute = (t: number) => Math.ceil(t / 60 - 1e-9) * 60;

/** Running time between two places `d` metres apart at `v`, starting and stopping as asked. */
function runningTime(d: number, v: number, start: boolean, stop: boolean): number {
  const t = Math.abs(d) / v + (start ? v / (2 * accelTo(v)) : 0) + (stop ? v / (2 * DECEL) : 0);
  return t * (1 + RECOVERY);
}

/** The day's trains, worked by their diagrams' engines. */
export function dayTimetable(network: Network, options: DayOptions = {}): TimetabledTrain[] {
  return workingDay(network, options).trains;
}

/**
 * What's to run from `from` for the next day and night, in order: the rest of
 * today's trains, and after midnight tomorrow's, on times past 24 hours.
 * Each train once, so a turn can be worked on round midnight.
 */
export function trainsFrom(day: TimetabledTrain[], from: GameTime): TimetabledTrain[] {
  const later = (t: TimetabledTrain, d: number): TimetabledTrain =>
    d === 0
      ? t
      : {
          ...t,
          enters: { ...t.enters, time: t.enters.time + d },
          calls: t.calls.map((c) => {
            const moved = { ...c };
            for (const f of ['arrive', 'depart', 'pass'] as const) if (c[f] !== undefined) moved[f] = c[f] + d;
            return moved;
          }),
        };
  const comes = (t: TimetabledTrain) => t.enters.time + (t.late ?? 0);
  return [-DAY, 0, DAY].flatMap((d) => day.filter((t) => comes(t) + d >= from && comes(t) + d < from + DAY).map((t) => later(t, d)));
}

export function workingDay(network: Network, options: DayOptions = {}): WorkingDay {
  const from = options.from ?? 5;
  const to = options.to ?? 23;
  const coast = isCoast(network.region);
  const service = coast && options.date ? serviceOn(options.date) : 'ordinary';
  const busy = service === 'summerSaturday';
  const thin = service === 'thin';
  const planned = planPattern(network.seed);
  // Out of season fewer trains run; and on a summer Saturday the goods keep out of the way till the evening, all but one,
  // and the stopping trains make room for the expresses.
  const pattern: Pattern = thin ? { ...planned, stoppers: 60, express: 'peaks' } : busy ? { ...planned, stoppers: 60, express: 'hourly', goods: planned.goods.slice(0, 1) } : planned;
  /** The hours whose trains all run: out of season, only the busiest of the morning and the evening. */
  const peak = (h: number) => (thin ? h === 8 || h === 17 : PEAK(h));
  const terminus = network.places.find((p) => p.kind === 'terminus' && !p.branch)!;
  const stations = network.places.filter((p) => p.kind === 'station' && !p.branch);
  // The expresses call at a through town's large station, and nowhere else between the terminus and the east.
  const large = new Set(network.stations.filter((s) => s.large).map((s) => stations.find((p) => p.name === s.name)?.id));
  const expressStops = (p: Place) => large.has(p.id);
  // The pick-up goods call at the goods yards; they run by the marshalling yard, whose traffic is the through goods's.
  const marshalling = new Set(network.yards.filter((y) => y.kind === 'marshalling').map((y) => `${y.name} Sidings`));
  const yards = network.places.filter((p) => p.kind === 'yard' && !p.branch && !marshalling.has(p.name));
  const depot = depotOf(network);
  // What each yard takes, by its kind: a country yard's traffic, a coal yard's, or a town's.
  const trafficOf = (id: string): YardTraffic => {
    const kind = network.yards.find((y) => `${y.name} Sidings` === network.places.find((p) => p.id === id)?.name)?.kind;
    return kind === 'coal' || kind === 'country' ? kind : 'town';
  };
  const worksAt = (id: string) => network.yards.find((y) => `${y.name} Sidings` === network.places.find((p) => p.id === id)?.name)?.works;
  const trains: TimetabledTrain[] = [];
  const counts = new Map<TrainKind, number>();
  const nth = (k: TrainKind) => {
    const n = counts.get(k) ?? 0;
    counts.set(k, n + 1);
    return n;
  };

  /**
   * One train. `stops` are the stations it calls at (the rest it passes).
   * Down trains leave the terminus at `time`; Up trains come on at the east end then.
   */
  /** At a yard off the Down main, what a Down goods needs to put its wagons off itself; an Up goods's are left to the yard. */
  const putOff = (p: Place, line: 'Down' | 'Up') => {
    const yard = line === 'Down' ? network.yards.find((y) => `${y.name} Sidings` === p.name)?.layout : undefined;
    if (!yard) return {};
    const points = yard.junction.points.replace(/P5$/, 'P0');
    return { yard: { disc: yard.sites.mainToYard, exit: yard.sites.yardExit, headshunt: yard.headshunt, points, junction: yard.junction.points } };
  };
  /** `into`: for an Up goods, the yard it goes into at the end of its run, if not the depot; `from`, where a goods is made up, if not the depot. */
  const add = (kind: Kind, line: 'Down' | 'Up', time: GameTime, formation: ConsistItem[], stops: (p: Place) => boolean, keep = true, into = depot.place, from?: YardStart): TimetabledTrain => {
    const v = SPEED[kind];
    const dwell = DWELL[kind];
    const calls: Call[] = [];
    let t = time;
    let c: number;
    let stopped: boolean;
    // A goods starts from, or runs in to, the depot.
    const goods = kind === 'goods' || kind === 'perishables';
    const origin = goods ? (from ?? (line === 'Down' ? depot : null)) : null;
    const made = origin?.start(formation, time) ?? null;
    if (made) {
      calls.push(made.call);
      c = origin!.place.chainage;
      stopped = true;
    } else if (line === 'Down') {
      calls.push({ place: terminus.id, name: terminus.name, at: roadOf(terminus, 'Down platform').at, depart: time, work: [] });
      c = terminus.chainage;
      stopped = true;
    } else {
      c = network.length;
      stopped = false;
    }
    // A goods runs by the stations and calls at the yards; passenger trains don't look at the yards.
    const beyond = (p: Place) => !origin || (line === 'Down' ? p.chainage > origin.place.chainage : p.chainage < origin.place.chainage);
    const along = goods ? [...stations, ...yards].filter((p) => p.chainage > into.chainage && beyond(p)).sort((a, b) => a.chainage - b.chainage) : stations;
    const route = line === 'Down' ? along : [...along].reverse();
    for (const p of route) {
      const stop = stops(p);
      const road = p.kind === 'yard' ? `${line} main` : `${line} platform`;
      t += runningTime(p.chainage - c, v, stopped, stop);
      c = p.chainage;
      stopped = stop;
      if (stop) {
        const arrive = minute(t);
        t = arrive + dwell;
        const here = formation.filter((c) => c.for === p.id).length;
        const work: Call['work'] =
          kind === 'goods' ? [{ type: 'detach', vehicles: 'front', count: here, road: 'Road 1', ...putOff(p, line) }] : [kind === 'parcels' ? { type: 'parcels', minutes: dwell / 60 } : { type: 'passengers' }];
        calls.push({ place: p.id, name: p.name, at: roadOf(p, road).at, arrive, depart: t, work });
      } else {
        calls.push({ place: p.id, name: p.name, at: roadOf(p, road).at, pass: minute(t), work: [] });
      }
    }
    if (line === 'Up' && goods) {
      t += runningTime(c - into.chainage, v, stopped, true);
      calls.push(intoYard(network, into).end(formation, minute(t)));
    } else if (line === 'Up') {
      t += runningTime(terminus.chainage - c, v, stopped, true);
      calls.push({ place: terminus.id, name: terminus.name, at: roadOf(terminus, 'Up platform').at, arrive: minute(t), work: [] });
    } else if (kind !== 'express') {
      // The last station it stops at is where it's going; it runs on off the line after. (An express runs on to
      // the east, whatever it calls at.)
      const last = [...calls].reverse().find((x) => x.arrive !== undefined);
      if (last) delete last.depart;
    }
    const end =
      line === 'Down' ? (kind === 'express' ? 'the east' : ([...calls].reverse().find((x) => x.arrive !== undefined)?.name ?? 'the east')) : goods ? into.name : terminus.name;
    const startName = origin ? origin.place.name : line === 'Down' ? terminus.name : 'the east';
    const what = kind === 'stopping' || kind === 'perishables' ? '' : ` ${kind}`;
    const train: TimetabledTrain = {
      id: `${line[0]}${kind[0]!.toUpperCase()}${railwayTime(time).replace('.', '')}`,
      name: `${railwayTime(time)} ${startName} to ${end}${what}`,
      kind: kind === 'perishables' ? 'parcels' : kind,
      enters: made
        ? { at: made.rearOf, time: time - origin!.lead, place: origin!.place.id }
        : line === 'Down'
          ? { at: network.starts.down, time: time - READY_BEFORE, place: terminus.id }
          : { at: network.starts.up, time },
      formation,
      calls,
      lineSpeed: v,
      crew: 'ai',
      // A goods calling at the yards: the yard signalmen give its engine the road back to it.
      ...(goods ? { route: 'main:pick-up' } : {}),
    };
    if (keep) trains.push(train);
    return train;
  };

  const all = () => true;
  const none = () => false;
  const parcelsAt = new Set(stations.filter((_, i) => i % 2 === 0).map((p) => p.id));
  /** Where a train is at each place it calls at or passes, s from its start. */
  const times = (t: TimetabledTrain) => new Map(t.calls.map((c) => [c.place, (c.arrive ?? c.pass ?? c.depart ?? 0) - (c.depart !== undefined && c === t.calls[0] ? c.depart : t.enters.time)]));
  /**
   * How long after a stopping train the express can follow it on a line,
   * minutes: far enough behind at every station that it doesn't catch it,
   * with a few minutes' margin; but no later than the next stopper allows.
   */
  const behind = (line: 'Down' | 'Up') => {
    const s = times(add('stopping', line, 0, [], all, false));
    // (Run non-stop: a call at a large station only slows it, which keeps it further behind.)
    const e = times(add('express', line, 0, [], none, false));
    let gap = 0;
    for (const [place, at] of s) gap = Math.max(gap, at - (e.get(place) ?? at));
    return Math.min(26, Math.max(4, Math.ceil(gap / 60) + 3));
  };
  const downExpress = behind('Down');
  const upExpress = behind('Up');
  const { down, up } = pattern;
  for (let h = from; h <= to; h++) {
    const half = pattern.stoppers === 30 || peak(h);
    for (const m of half ? [0, 30] : [0]) add('stopping', 'Down', h * 3600 + (down + m) * 60, stoppingTrain(nth('stopping'), busy), all);
    for (const m of half ? [0, 30] : [0]) add('stopping', 'Up', h * 3600 + (up + m) * 60, stoppingTrain(nth('stopping'), busy), all);
    if (h >= 7 && h <= 21) {
      if (pattern.express === 'hourly' || peak(h) || h % 2 === 0) {
        add('express', 'Down', h * 3600 + (down + downExpress) * 60, expressTrain(nth('express'), busy), expressStops);
        add('express', 'Up', h * 3600 + (up + upExpress) * 60, expressTrain(nth('express'), busy), expressStops);
      }
    } else if (h % 2 === 0) {
      // The parcels at night, out of the expresses' way.
      add('parcels', 'Down', h * 3600 + (down + 10) * 60, parcelsTrain(nth('parcels')), (p) => parcelsAt.has(p.id));
      add('parcels', 'Up', h * 3600 + (up + 10) * 60, parcelsTrain(nth('parcels')), (p) => parcelsAt.has(p.id));
    }
  }
  // The branch trains.
  for (const branch of network.branches) {
    const end = network.places.find((p) => p.branch === branch.name && p.kind === 'terminus')!;
    const junction = network.places.find((p) => p.kind === 'junction' && p.name === branch.junction)!;
    const short = stations.filter((p) => p.chainage < junction.chainage);
    /** The stations on the branch itself, from the junction out, and the junction for the line across the country. */
    const out = network.places.filter((p) => (p.kind === 'station' || p.kind === 'junction') && p.branch === branch.name).sort((a, b) => a.chainage - b.chainage);
    /** Them on a train's way: stopped at or run by, the junction always run by. */
    const along = (line: 'Down' | 'Up', through = false) =>
      (line === 'Down' ? out : [...out].reverse()).map((p) => (p.kind === 'junction' ? { p, road: `Branch ${line}`, pass: true } : { p, road: `${line} platform`, ...(through ? { pass: true } : {}) }));
    const v = SPEED.stopping;
    const passengers: Call['work'] = [{ type: 'passengers' }];
    /** Calls along a way: where it starts, places it stops at, where it passes the junction, where it ends. */
    const run = (time: GameTime, way: Array<{ p: Place; road: string; pass?: boolean }>, v = SPEED.stopping): Call[] => {
      const calls: Call[] = [];
      let t = time;
      way.forEach(({ p, road, pass }, i) => {
        const at = roadOf(p, road).at;
        if (i === 0) {
          calls.push({ place: p.id, name: p.name, at, depart: time, work: [] });
          return;
        }
        const prev = way[i - 1]!;
        t += runningTime(p.chainage - prev.p.chainage, v, !prev.pass, !pass);
        if (pass) {
          calls.push({ place: p.id, name: p.name, at, pass: minute(t), work: [] });
        } else if (i === way.length - 1) {
          calls.push({ place: p.id, name: p.name, at, arrive: minute(t), work: [] });
        } else {
          const arrive = minute(t);
          t = arrive + DWELL.stopping;
          calls.push({ place: p.id, name: p.name, at, arrive, depart: t, work: passengers });
        }
      });
      return calls;
    };
    const home: Parameters<typeof run>[1] = [
      { p: end, road: 'Up platform' },
      ...along('Up'),
      { p: junction, road: 'Branch Up', pass: true },
    ];
    /** From the branch terminus to the junction, s: trains up leave early enough to come on to the main in their path. */
    const toJunction = run(0, home).at(-1)!.pass!;
    for (let h = Math.max(from, 6); h <= Math.min(to, 21); h++) {
      // Out of season, every other hour between the morning and the evening.
      if (thin && h % 2 && !peak(h)) continue;
      // Behind the half-past stopper, and clear of the hour's express.
      const down = h * 3600 + (pattern.down + 35) * 60;
      const up = h * 3600 + (pattern.up + 30) * 60 + AT_JUNCTION - toJunction;
      trains.push(
        {
          id: `DB${railwayTime(down).replace('.', '')}`,
          name: `${railwayTime(down)} ${terminus.name} to ${end.name}`,
          kind: 'stopping',
          enters: { at: network.starts.down, time: down - READY_BEFORE, place: terminus.id },
          formation: stoppingTrain(nth('stopping')),
          calls: run(down, [
            { p: terminus, road: 'Down platform' },
            ...short.map((p) => ({ p, road: 'Down platform' })),
            { p: junction, road: 'Down main', pass: true },
            ...along('Down'),
            { p: end, road: 'Down platform' },
          ]),
          lineSpeed: v,
          crew: 'ai',
          route: 'branch',
        },
        {
          id: `UB${railwayTime(up).replace('.', '')}`,
          name: `${railwayTime(up)} ${end.name} to ${terminus.name}`,
          kind: 'stopping',
          enters: { at: branch.start, time: up - READY_BEFORE, place: end.id },
          formation: stoppingTrain(nth('stopping')),
          calls: run(up, [
            ...home,
            ...[...short].reverse().map((p) => ({ p, road: 'Up platform' })),
            { p: terminus, road: 'Up platform' },
          ]),
          lineSpeed: v,
          crew: 'ai',
          route: 'branch',
        },
      );
    }
    // A fishing harbour's fish train: the catch away inland every evening, straight up to the city, and the empties
    // back in the morning; each in the first path from its time clear of the other trains on its line.
    if (network.harbour?.name === branch.name) {
      const fast = SPEED.parcels;
      const fish = (line: 'Down' | 'Up', time: GameTime): TimetabledTrain =>
        line === 'Up'
          ? {
              id: `UF${railwayTime(time).replace('.', '')}`,
              name: `${railwayTime(time)} ${end.name} to ${terminus.name} fish`,
              kind: 'parcels',
              enters: { at: branch.start, time: time - READY_BEFORE, place: end.id },
              formation: fishTrain(true),
              calls: run(time, [
                { p: end, road: 'Up platform' },
                ...along('Up', true),
                { p: junction, road: 'Branch Up', pass: true },
                ...[...short].reverse().map((p) => ({ p, road: 'Up platform', pass: true })),
                { p: terminus, road: 'Up platform' },
              ], fast),
              lineSpeed: fast,
              crew: 'ai',
              route: 'branch',
            }
          : {
              id: `DF${railwayTime(time).replace('.', '')}`,
              name: `${railwayTime(time)} ${terminus.name} to ${end.name} empty fish vans`,
              kind: 'parcels',
              enters: { at: network.starts.down, time: time - READY_BEFORE, place: terminus.id },
              formation: fishTrain(false),
              calls: run(time, [
                { p: terminus, road: 'Down platform' },
                ...short.map((p) => ({ p, road: 'Down platform', pass: true })),
                { p: junction, road: 'Down main', pass: true },
                ...along('Down', true),
                { p: end, road: 'Down platform' },
              ], fast),
              lineSpeed: fast,
              crew: 'ai',
              route: 'branch',
            };
      for (const [line, from, until] of [
        ['Down', 6 * 3600, 10 * 3600],
        ['Up', 19 * 3600 + 30 * 60, 23 * 3600],
      ] as const) {
        const others = trains.filter((t) => (t.id[0] === 'D' ? 'Down' : 'Up') === line);
        const across = trains.filter((t) => (t.id[0] === 'D' ? 'Down' : 'Up') !== line).map(passing);
        for (let time = from; time <= until; time += 60) {
          const f = fish(line, time);
          const mine = passing(f);
          const start = f.enters.place!;
          // Nothing else being got ready where it's got ready, nor too close on its line; nor at the junction on the other.
          if (trains.some((t) => t.enters.place === start && Math.abs(t.enters.time - f.enters.time) < FISH_APART)) continue;
          if (!others.every((o) => clear(mine, passing(o)))) continue;
          const at = (m: Map<string, number>) => m.get(`${junction.id}>`);
          if (across.some((o) => at(o) !== undefined && Math.abs(at(o)! - at(mine)!) < HEADWAY)) continue;
          // The catch away from the quay itself, where there's a siding down to it: up from it in time for this path.
          const quay = line === 'Up' ? network.fishQuays?.find((q) => q.town === end.name) : undefined;
          trains.push(quay ? atQuay(network, f, quay, true) : f);
          break;
        }
      }
    }
  }
  // In the wakes weeks, an excursion from the mill towns, for the day: in from the east of a morning, by the last large
  // town, where the crew that knows the line takes over, and home again after tea.
  if (coast && options.date && excursionOn(options.date)) {
    // (From a mill town on this line, it calls at each of the town's stations to fill up, the furthest first.)
    const inLast = stations.filter((p) => p.chainage >= network.towns.at(-1)!.c0);
    const calledAt = network.towns.at(-1)!.kind === 'mill' ? inLast : inLast.slice(0, 1);
    const chainage = new Map(network.places.filter((p) => !p.branch).map((p) => [p.id, p.chainage]));
    const junctions = network.places.filter((p) => p.kind === 'junction' && !p.branch);
    const formation = excursionTrain(network.seed, new Set(trains.flatMap((t) => t.formation.filter((c) => c.spec.traction).map((c) => c.label))));
    let arrived = 0;
    for (const line of ['Up', 'Down'] as const) {
      const timed = trains.map((t) => ({ t, same: (t.id[0] === 'D') === (line === 'Down'), way: withRunBy(passing(t), t, network) }));
      const [from, until] = line === 'Up' ? [calledAt.length > 1 ? EXCURSION.outEarly : EXCURSION.out[0], EXCURSION.out[1]] : [Math.max(EXCURSION.home[0], arrived + EXCURSION.byTheSea), EXCURSION.home[1]];
      /** The trains in the way of it at a time. */
      const inTheWay = (base: TimetabledTrain): TimetabledTrain[] => {
        const mine = withRunBy(passing(base), base, network);
        const at = line === 'Up' ? base.calls.at(-1)!.arrive! : base.calls[0]!.depart!;
        // Room at the terminus to set the coaches back out of the way of the next train in, and to bring them in behind the last one out.
        const [before, after] = line === 'Up' ? [EXCURSION.before, EXCURSION.setBack] : [EXCURSION.bringIn, EXCURSION.before];
        return timed.filter(({ t, same, way }) => {
          const there = line === 'Up' ? t.calls.at(-1)! : t.calls[0]!;
          const time = line === 'Up' ? there.arrive : there.depart;
          if (same && there.place === terminus.id && time !== undefined && time > at - before && time < at + after) return true;
          if (same) return !clear(mine, way);
          return t.route === 'branch' && t.calls.some((c) => c.pass !== undefined && junctions.some((j) => j.id === c.place) && Math.abs((timeAt(base, chainage, chainage.get(c.place)!) ?? Infinity) - c.pass) < HEADWAY);
        }).map(({ t }) => t);
      };
      const ways: Array<{ base: TimetabledTrain; off: TimetabledTrain[] }> = [];
      for (let time = from; time <= until && !ways.some((w) => !w.off.length); time += 60) {
        const base = add('express', line, time, [], (p) => calledAt.includes(p), false);
        ways.push({ base, off: inTheWay(base) });
      }
      // On a full line, a stopping train's taken off to make way for it.
      const way = ways.find((w) => !w.off.length) ?? ways.find((w) => w.off.length === 1 && /^[DU]S/.test(w.off[0]!.id));
      if (way) {
        const { base, off } = way;
        for (const t of off) trains.splice(trains.indexOf(t), 1);
        trains.push({ ...base, id: base.id.replace(/^(.)E/, '$1W'), name: base.name.replace(/ express$/, ' excursion'), formation });
        if (line === 'Up') arrived = base.calls.at(-1)!.arrive!;
      }
      // Not brought to the sea, nobody to take home.
      if (!arrived) break;
    }
  }
  // A special, if there's one today, after the day's passenger trains and before the goods, which fit in round it.
  const special = options.date ? specialOn(options.date, network.seed, coast) : null;
  if (special) {
    const chainage = new Map(network.places.filter((p) => !p.branch).map((p) => [p.id, p.chainage]));
    const junctions = network.places.filter((p) => p.kind === 'junction' && !p.branch);
    const formation = specialTrain(special, network.seed, new Set(trains.flatMap((t) => t.formation.filter((c) => c.spec.traction).map((c) => c.label))));
    // To where the ground, the course or the theatre is, and on empty to be stabled; and back there for them after.
    const to = special.to && network.places.find((p) => p.id === specialTo(network, special.to!));
    let gone = false;
    for (const [line, hours] of [['Down', special.out], ['Up', special.home]] as const) {
      // Nobody taken there, nobody to bring home.
      if (!hours || (line === 'Up' && special.out && !gone)) continue;
      const timed = trains.map((t) => ({ t, same: (t.id[0] === 'D') === (line === 'Down'), way: withRunBy(passing(t), t, network) }));
      const terminusTime = (t: TimetabledTrain) => (line === 'Down' ? (t.enters.place === terminus.id ? t.calls[0]!.depart : undefined) : t.calls.at(-1)!.place === terminus.id ? t.calls.at(-1)!.arrive : undefined);
      const inTheWay = (base: TimetabledTrain) => {
        const mine = withRunBy(passing(base), base, network);
        const at = terminusTime(base)!;
        return timed.filter(({ t, same, way }) => {
          if (same) return Math.abs((terminusTime(t) ?? Infinity) - at) < SPECIAL_APART || !clear(mine, way);
          // The branch's trains cross the other line at the junction.
          return t.route === 'branch' && t.calls.some((c) => c.pass !== undefined && junctions.some((j) => j.id === c.place) && Math.abs((timeAt(base, chainage, chainage.get(c.place)!) ?? Infinity) - c.pass) < HEADWAY);
        }).map(({ t }) => t);
      };
      const ways: Array<{ base: TimetabledTrain; off: TimetabledTrain[] }> = [];
      for (let time = hours[0]; time <= hours[1] && !ways.some((w) => !w.off.length); time += 60) {
        const base = add('express', line, time, [], to ? (p) => p.id === to.id : none, false);
        ways.push({ base, off: inTheWay(base) });
      }
      // On a full line, a stopping train's taken off to make way for it.
      const way = ways.find((w) => !w.off.length) ?? ways.find((w) => w.off.length === 1 && /^[DU]S/.test(w.off[0]!.id));
      if (!way) continue;
      for (const t of way.off) trains.splice(trains.indexOf(t), 1);
      trains.push({ ...way.base, id: way.base.id.replace(/^(.)E/, '$1Z'), name: way.base.name.replace(/ express$/, ` ${special.name}`).replace('the east', to?.name ?? 'the east'), formation, about: special.about });
      gone = true;
    }
  }
  // On a summer Saturday the expresses run in two parts, where there's a path for the second.
  if (busy) {
    const chainage = new Map(network.places.filter((p) => !p.branch).map((p) => [p.id, p.chainage]));
    const junctions = network.places.filter((p) => p.kind === 'junction' && !p.branch);
    for (const line of ['Down', 'Up'] as const) {
      const mineToo = (t: TimetabledTrain) => (t.id[0] === 'D') === (line === 'Down');
      const others = trains.filter(mineToo).map((t) => withRunBy(passing(t), t, network));
      const starts = trains.filter((t) => t.enters.place === terminus.id).map((t) => t.calls[0]!.depart!);
      const ends = trains.filter((t) => t.calls.at(-1)!.place === terminus.id).map((t) => t.calls.at(-1)!.arrive!);
      // An excursion's coaches in the way: being put away once they're in, or brought in to go home.
      const wakes = trains.find((t) => mineToo(t) && /^.W/.test(t.id));
      const [from, to] = !wakes ? [0, 0] : line === 'Up' ? [wakes.calls.at(-1)!.arrive!, wakes.calls.at(-1)!.arrive! + EXCURSION.setBack] : [wakes.calls[0]!.depart! - EXCURSION.bringIn, wakes.calls[0]!.depart!];
      // The branch's trains cross the other line at the junction.
      const crossing = trains.filter((t) => t.route === 'branch' && !mineToo(t)).flatMap((t) => t.calls.filter((c) => c.pass !== undefined && junctions.some((j) => j.id === c.place)).map((c) => ({ place: c.place, at: c.pass! })));
      for (const h of RELIEF_HOURS) {
        for (let time = h * 3600; time < (h + 1) * 3600; time += 60) {
          const base = add('express', line, time, [], expressStops, false);
          const mine = withRunBy(passing(base), base, network);
          const apart = (times: number[], at: number) => times.every((t) => Math.abs(t - at) >= RELIEF_APART);
          const there = line === 'Down' ? time : base.calls.at(-1)!.arrive!;
          if (!apart(line === 'Down' ? starts : ends, there) || (there > from && there < to)) continue;
          if (!others.every((o) => clear(mine, o))) continue;
          if (crossing.some((x) => Math.abs((timeAt(base, chainage, chainage.get(x.place)!) ?? Infinity) - x.at) < HEADWAY)) continue;
          trains.push({ ...base, id: base.id.replace(/^(.)E/, '$1R'), name: base.name.replace(/ express$/, ' relief express'), formation: expressTrain(nth('express'), true) });
          others.push(mine);
          (line === 'Down' ? starts : ends).push(line === 'Down' ? time : base.calls.at(-1)!.arrive!);
          break;
        }
      }
    }
  }
  trains.push(...crossCountryTrains(network, trains, (i) => stoppingTrain(CROSS_COUNTRY_SETS + i)));
  // The goods, each in the first path at or after the time it would like that's clear of every other train.
  const lineOf = (t: TimetabledTrain) => (t.id[0] === 'D' ? 'Down' : 'Up');
  /** A train's running on a line: a mineral trip's out along the Down and back along the Up, each on its own. */
  const onLine = (t: TimetabledTrain, line: 'Down' | 'Up'): TimetabledTrain[] => {
    if (t.route === network.crossCountry?.description) return lineOf(t) === line ? [onMain(network, t)] : [];
    if (t.kind !== 'mineral') return lineOf(t) === line ? [t] : [];
    const x = t.calls.findIndex((c) => c.work.some((w) => w.type === 'exchange'));
    return [{ ...t, calls: line === 'Down' ? t.calls.slice(0, x) : t.calls.slice(x + 1) }];
  };
  // The goods's use of each yard (calls and refuges), and of the Down main by Up goods crossing to and from refuges.
  const yardUse: Uses = new Map();
  const downMainUse: Uses = new Map();
  const runGoods = (hour: number, i: number, night: boolean) => {
    for (const line of ['Down', 'Up'] as const) {
      const n = nth('goods');
      // A Down goods is made up in the depot, the yard beside the terminus, and calls at the rest with two to four
      // wagons for each, in the order it calls. The yards all lie off the Down main, where an Up goods can't put wagons
      // in without running round: it brings traffic for the depot, and only stops at a yard on the way to go inside
      // out of the way.
      const calls = line === 'Down' ? yards.filter((p) => p !== depot.place) : [];
      const drops =
        line === 'Down'
          ? calls.map((p, k) => ({ place: p.id, count: 2 + ((n * 5 + k * 3 + i) % 3), traffic: trafficOf(p.id), works: worksAt(p.id) }))
          : [{ place: depot.place.id, count: yards.reduce((sum, _, k) => sum + 2 + ((n * 5 + k * 3 + i) % 3), 0) }];
      const formation = goodsTrain(n, drops, line === 'Up');
      const preferred = Math.round(hour * 3600) + (line === 'Down' ? down : up) * 60;
      // Where it can, it waits in a yard on the way while faster trains go by.
      const g = pathIn(add('goods', line, 0, formation, (p) => calls.includes(p), false), line, preferred, night);
      if (g) trains.push(g);
    }
  };
  /** A goods's path from the time it would like, or none. `only`: within so long of it or not at all, s, however near another goods. */
  const pathIn = (base: TimetabledTrain, line: 'Down' | 'Up', preferred: GameTime, night: boolean, only?: number): TimetabledTrain | null => {
    let others = trains.flatMap((t) => onLine(t, line)).map((t) => withRunBy(passing(t), t, network));
    // Round midnight: the trains of the day before, and the day after.
    if (night) others = others.flatMap((o) => [o, ...[-DAY, DAY].map((d) => new Map([...o].map(([k, t]) => [k, t + d] as const)))]);
    const goodsTimes = only !== undefined ? [] : trains.filter((t) => t.kind === 'goods' && t.route !== 'branch' && lineOf(t) === line).map((t) => t.enters.time);
    const path = (held: number, within: number, from = 0) => pathGoods(network, base, {
      others,
      down: trains.filter((t) => lineOf(t) === 'Down').map((t) => onMain(network, t)),
      preferred,
      goodsTimes,
      yardUse,
      downMainUse,
      night,
      held,
      from,
      within,
    });
    let g: TimetabledTrain | null = null;
    if (only !== undefined) {
      for (const held of [...HELD, ...HELD_LONG]) g ??= path(held, only);
      return g;
    }
    let from = 0;
    for (const within of night ? [NIGHT_GOODS_WITHIN] : DAY_GOODS_WITHIN) {
      for (const held of HELD) g ??= path(held, within, from);
      from = within;
    }
    if (!night) for (const held of HELD_LONG) g ??= path(held, DAY_GOODS_WITHIN[0]!);
    if (!night) g ??= path(HELD_LONG.at(-1)!, DAY, DAY_GOODS_WITHIN[0]!);
    return g;
  };
  /**
   * A through goods from the rest of the railway, in from the east to the
   * marshalling yard to be remade: 30-odd wagons for the line's goods
   * yards, mixed as they were picked up, each labelled with the road it's
   * sorted on to there.
   */
  const sortRoads = marshallingRoads(network);
  const marshallingPlace = network.places.find((p) => marshalling.has(p.name));
  const docksPlace = network.places.find((p) => p.kind === 'docks');

  const runThrough = (hour: number, i: number, night: boolean) => {
    if (!marshallingPlace) return;
    const n = nth('goods');
    const drops: Array<{ place: string; count: number; traffic: YardTraffic }> = yards.map((p, k) => ({ place: p.id, count: Math.min(6, 4 + ((n * 3 + k * 5 + i) % 4)), traffic: trafficOf(p.id) }));
    if (docksPlace && sortRoads.place.has(docksPlace.id)) drops.push({ place: docksPlace.id, count: 4, traffic: 'docks' });
    let train = goodsTrain(n, drops);
    while (train.reduce((a, c) => a + c.spec.lengthOverBuffers, 0) > THROUGH_LENGTH) {
      // One fewer for whichever place has most.
      drops.reduce((a, b) => (b.count > a.count ? b : a)).count--;
      train = goodsTrain(n, drops);
    }
    const formation = throughGoods(train, n, sortRoads);
    const preferred = Math.round(hour * 3600) + up * 60;
    const base = add('goods', 'Up', 0, formation, () => false, false, marshallingPlace);
    const g = pathIn({ ...base, id: base.id.replace(/^UG/, 'UT'), name: base.name.replace(/ goods$/, ' through goods') }, 'Up', preferred, night);
    if (!g) return;
    trains.push(g);
    throughIn.push(g.calls.at(-1)!.arrive!);
  };
  /** When each through goods gets in to the marshalling yard. */
  const throughIn: GameTime[] = [];
  /**
   * A goods made up in the marshalling yard from the roads of its fan,
   * leaving after `after`: Down, calling at the goods yards beyond it, its
   * wagons for each next to the engine in the order it calls, and on with
   * the rest to the east; or Up, with those for the yards back towards the
   * city, for the depot to send on.
   */
  const runFromMarshalling = (line: 'Down' | 'Up', after: GameTime): TimetabledTrain | null => {
    const place = marshallingPlace!;
    const n = nth('goods');
    const mine = yards.filter((p) => sortRoads.place.has(p.id) && (line === 'Down' ? p.chainage > place.chainage : p.chainage < place.chainage));
    // Down: the farthest yard's fetched first, the nearest last, next to the engine; anything else first of all, at the back.
    const roads = line === 'Down' ? [{ road: sortRoads.other - 1 }, ...[...mine].reverse().map((p) => ({ road: sortRoads.place.get(p.id)! - 1, place: p.id }))] : mine.map((p) => ({ road: sortRoads.place.get(p.id)! - 1, place: p.id }));
    const makeUp = { roads, vans: sortRoads.vans - 1, van: line === 'Down' ? ('first' as const) : ('last' as const), ...(line === 'Up' ? { stow: RECEPTION_ROADS - 1 } : {}), length: line === 'Up' ? MADE_UP_FOR_UP : MADE_UP_LENGTH };
    const from = yardStart(network, place, line === 'Up', MAKE_UP_BEFORE, makeUp);
    const drops = mine.map((p, k) => ({ place: p.id, count: 4 + ((n * 3 + k * 5) % 3), traffic: trafficOf(p.id), works: line === 'Down' ? worksAt(p.id) : undefined }));
    const formation = goodsTrain(n, line === 'Down' ? drops : drops.reverse(), line === 'Up');
    const calls = line === 'Down' ? mine : [];
    const base = add('goods', line, 0, formation, (p) => calls.includes(p), false, depot.place, from);
    const night = after >= 20 * 3600 || after < 5.5 * 3600;
    return pathIn({ ...base, id: base.id.replace(/^(.)G/, '$1M') }, line, after, night);
  };
  /**
   * By the sea, what won't keep: from its yard inland to the markets, off the east end. It has its paths before the
   * goods; but on a day with no date after them all, so that they run as they always have.
   */
  const perishables = () => {
    if (!coast) return;
    const portYards = yards.filter((p) => network.towns.some((t) => t.kind === 'port' && p.chainage >= t.c0 && p.chainage <= t.c1));
    const country = yards.filter((p) => p !== depot.place && !portYards.includes(p));
    const special = (letter: string, called: string, line: 'Down' | 'Up', place: Place, { hour, within, night }: SpecialHours, formation: ConsistItem[]) => {
      const start = line === 'Down' ? yardStart(network, place, false, READY_BEFORE) : undefined;
      const base = add('perishables', line, 0, formation, () => false, false, line === 'Up' ? place : undefined, start);
      const named = { ...base, id: `${line[0]}${letter}${base.id.slice(2)}`, name: `${line === 'Down' ? base.name.replace(/ to .*$/, ' to the east') : base.name} ${called}` };
      const path = pathIn(named, line, hour * 3600, !!night, within * 3600);
      const quay = letter === 'F' && network.fishQuays?.find((q) => network.towns.some((t) => t.name === q.town && place.chainage >= t.c0 && place.chainage <= t.c1));
      const g = path && quay ? atQuay(network, path, quay) : path;
      // (Two ports' may be away at the same minute.)
      if (g) trains.push(trains.some((t) => t.id === g.id) ? { ...g, id: `${g.id}2` } : g);
    };
    if (options.date?.weekday !== 0) {
      portYards.forEach((p, i) => {
        special('F', 'empty fish vans', 'Up', p, FISH_HOURS.empties, fishTrain(false, 8, i));
        special('F', 'fish', 'Down', p, FISH_HOURS.away, fishTrain(true, 8, i));
      });
    }
    // The farms', from the first yard with country round it; in a line with none, the port's.
    const farms = country[0] ?? portYards[0];
    const crop = options.date && options.date.weekday !== 0 ? cropOn(options.date) : null;
    const perishable = (letter: string, called: string, what: Perishable, hour: SpecialHours, n: number, vans: number) => farms && special(letter, called, 'Down', farms, hour, perishablesTrain(what, n, vans));
    if (crop) perishable('V', crop.name, crop.crop, CROP_HOUR, 0, crop.crop === 'flowers' ? 5 : 10);
    if (options.date) perishable('K', 'milk', 'milk', MILK_HOUR, 1, 5);
  };
  if (options.date) perishables();
  pattern.goods.forEach((hour, i) => runGoods(hour, i, false));
  pattern.through.forEach((hour, i) => runThrough(hour, i, false));
  planTrips(network, trains, pattern, yardUse, downMainUse, (m) => m.kind !== 'steelworks');
  planBranchGoods(network, trains, yardUse, downMainUse);
  // A steelworks's trips after the other works's and the branch's goods, which run as they would without it.
  planTrips(network, trains, pattern, yardUse, downMainUse, (m) => m.kind === 'steelworks');
  // The night's, after everything else has its path.
  pattern.nightGoods.forEach((hour, i) => runGoods(hour, pattern.goods.length + i, true));
  pattern.nightThrough.forEach((hour, i) => runThrough(hour, pattern.through.length + i, true));
  // Once each's sorted, what it brought goes out again, with what was there already: the last of all. Not
  // soon after another the same way, though, put off till then: there'd be little left on its roads.
  for (const arrive of [...throughIn].sort((a, b) => a - b)) {
    for (const line of ['Down', 'Up'] as const) {
      const d = runFromMarshalling(line, (arrive + SORTING_STAND + MAKE_UP_BEFORE + 5 * 60) % DAY);
      const away = (t: TimetabledTrain) => t.calls[0]!.depart!;
      const near = (t: TimetabledTrain) => t.id.slice(0, 2) === d!.id.slice(0, 2) && [-DAY, 0, DAY].some((x) => Math.abs(away(t) + x - away(d!)) < MARSHALLING_APART);
      if (d && !trains.some(near)) trains.push(d);
    }
  }
  // The docks's goods last of all, over the short way from the marshalling yard, between everything else.
  if (marshallingPlace && docksPlace && sortRoads.place.has(docksPlace.id)) planDockGoods(network, trains, pattern, marshallingPlace, yardUse, downMainUse);
  // And to collect what the yards have done with, between everything else.
  let collecting = 0;
  for (const { hour, night } of COLLECT_HOURS) {
    if (collecting === COLLECTS) break;
    const n = nth('goods');
    // It starts with wagons for the rest of the railway, and has the rest of its length to fill.
    const formation = goodsTrain(n, [{ place: depot.place.id, count: COLLECT_STARTS_WITH }], true).map(({ for: to, ...c }) => (to ? { ...c, through: true } : c));
    const base = add('goods', 'Down', 0, formation, (p) => yards.includes(p) && p !== depot.place, false);
    const calls = base.calls.map((c): Call => {
      const w = c.work.find((x) => x.type === 'detach');
      if (w?.type !== 'detach' || !w.yard) return c;
      // Only its engine goes forward: it stands short of the yard's home signal, so the rest's in rear of it
      // however he stops, and the signalman can put back the main's road for her.
      const home = network.yards.find((y) => `${y.name} Sidings` === c.name)!.layout.sites.downHome;
      return { ...c, at: network.track.move(home, -SHORT_OF_HOME).position, work: [{ type: 'collect', length: COLLECT_LENGTH, yard: w.yard }] };
    });
    const g = pathIn({ ...base, calls, id: base.id.replace(/^DG/, 'DC'), name: base.name.replace(/ goods$/, ' collecting goods') }, 'Down', Math.round(hour * 3600) + down * 60, night);
    // Not soon after another: there'd be nothing more for it.
    if (!g || trains.some((t) => t.id.startsWith('DC') && [-DAY, 0, DAY].some((d) => Math.abs(t.enters.time + d - g.enters.time) < COLLECTS_APART))) continue;
    trains.push(g);
    collecting++;
  }
  if (!options.date) perishables();
  trains.sort((a, b) => a.enters.time - b.enters.time);
  const diagrams = planDiagrams(trains, network);
  if (network.company && network.company !== 'lms') {
    // All made up as the LMS would, and now worked by whoever's line it is.
    const worked = new WorkedBy(network.company);
    for (const t of trains) t.formation = worked.train(t.formation);
    for (const d of diagrams) [d.engine, d.spec] = [worked.engine(d.spec, d.engine), equalOf(network.company, d.spec)];
  }
  return { pattern, trains, diagrams };
}

/**
 * A refuge's moves, s: on from where it puts off wagons to its stand; in
 * (a Down goods setting back; an Up goods over the crossover on to the
 * Down main and into the yard); and whistling and coming out (an Up goods
 * back over the crossover on to the Up).
 */
const REFUGE = {
  Down: { move: 60, in: 3 * 60, out: 3 * 60 },
  Up: { move: 2 * 60, in: 9 * 60, out: 6 * 60 },
  longest: 100 * 60,
};
/** A Down goods's rear stands this far beyond the disc it sets back by, m; an Up goods's this far short of the Up disc:
 * more than a driver may pull up short of his mark, and the train's slack, or its own van's across the disc and keeps it on. */
const REFUGE_CLEAR = 15;
const UP_REFUGE_SHORT = 10;
/** Clear of a Down train by the yard while an Up goods is on the Down main, s: time enough to put the crossover back before its signals come off. */
const CROSSING_CLEAR = 2 * 60;

/** A goods in to the depot at the end of its run has it to itself this long, s: over the crossover and in, and then a few minutes for the pilot to clear the headshunt. */
const DEPOT_STAND = 16 * 60;
/** A through goods in to the marshalling yard has it to itself this long, s: in, on to a reception road, and sorted by the pilot. */
const SORTING_STAND = 2.5 * 3600;
/**
 * A goods leaving the marshalling yard is begun this long before its time,
 * s: the pilot fetching its cuts off the fan (a few minutes each), and its
 * engine coming off the engine siding on to it and out to the exit signal.
 */
const MAKE_UP_BEFORE = 60 * 60;
/** Trains made up there the same way leave at least this far apart, s. */
const MARSHALLING_APART = 3 * 3600;
/** The longest train made up there, m: what its neck takes, with the pilot and an engine on it. */
const MADE_UP_LENGTH = 360;
/** And one for the Up, without its engine, m: it sets back over the crossover, and its van's not to pass the Down starter 200 m on. */
const MADE_UP_FOR_UP = 165;

/**
 * The goods that collect from the yards: so many, by when they'd like to run,
 * h, by day if there's a path; at least so far apart, s; how many wagons they
 * start with; and the longest they may grow to, m.
 */
const COLLECTS = 2;
const COLLECT_HOURS = [{ hour: 11, night: false }, { hour: 15.5, night: false }, { hour: 20.5, night: true }, { hour: 0.5, night: true }];
const COLLECTS_APART = 4 * 3600;
/** It stops this far short of the home signal at each, m: a long loose-coupled train, with only the engine's brakes, may run on as much as that past its mark. */
const SHORT_OF_HOME = 40;
const COLLECT_STARTS_WITH = 4;
const COLLECT_LENGTH = 135;

/** The last night goods starts by now: after this the morning's trains are about. */
const NIGHT_GOODS_OVER = 5.5 * 3600;
/** And the last of the day's. */
const DAY_GOODS_OVER = 20 * 3600;

/** Time spans, by place. */
type Uses = Map<string, Array<[number, number]>>;
/** (And the same a day either side, for the trains that run round midnight.) */
const use = (u: Uses, place: string, from: number, to: number) => u.set(place, [...(u.get(place) ?? []), ...[-DAY, 0, DAY].map((d): [number, number] => [from + d, to + d])]);
/** Whether a span keeps a headway clear of every span at a place. */
const free = (u: Uses, place: string, from: number, to: number, margin = HEADWAY) => (u.get(place) ?? []).every(([a, b]) => to + margin <= a || from >= b + margin);

/** A point on a goods's run: its key as `passing` gives it, booked time from the start, and how many yards it has left behind. */
interface RunPoint {
  key: string;
  t: number;
  after: number;
  /** At a yard it calls at: which (in order), and its place. */
  yard?: number;
  place: string;
  /** A place it passes without stopping, or the east end. */
  pass?: boolean;
  /** Made up in the depot and away from it; or in to it at the end, over the crossover. */
  depot?: 'start' | 'end';
}

interface PathingContext {
  /** Every train on the goods's line, by its passing times. */
  others: Array<Map<string, number>>;
  /** The Down trains: an Up goods crosses the Down main to and from a refuge. */
  down: TimetabledTrain[];
  preferred: GameTime;
  /** When the other goods on its line start. */
  goodsTimes: GameTime[];
  yardUse: Uses;
  downMainUse: Uses;
  /** A night goods: it may start in the small hours, but not be put off till the day. */
  night: boolean;
  /** How long a train behind may be held at a yard while it gets inside (see HELD), s. */
  held: number;
  /** How long after the time it would like it may start, s: from, and to. */
  from: number;
  within: number;
}

/**
 * A goods's path, from the time it would like: the first start time from
 * which it can run, waiting in a yard on the way where a faster train
 * would otherwise catch it. Each stretch between refuges keeps clear of
 * every other train on its line; at a refuge it's inside, off the main,
 * by the time a train behind comes by, and comes out after. A yard takes
 * one goods at a time; and an Up goods crossing the Down main to and from
 * a refuge does it between Down trains.
 */
function pathGoods(network: Network, base: TimetabledTrain, ctx: PathingContext): TimetabledTrain | null {
  const line = base.id[0] === 'D' ? 'Down' : 'Up';
  const moves = REFUGE[line];
  // The run's points, at its times from a start at 0.
  const points: RunPoint[] = [];
  const yardIds: string[] = [];
  /** Whether the goods can leave each yard it calls at: not the last of a Down goods, which runs on off the line. */
  const canLeave: boolean[] = [];
  let yards = 0;
  if (!base.enters.place) points.push({ key: 'east', t: base.enters.time, after: 0, place: 'east', pass: true });
  const yardPlaces = new Set(network.places.filter((x) => x.kind === 'yard').map((x) => x.id));
  /** Made up in a yard: how long before its time it's put there, or made up. */
  const lead = base.enters.place ? (base.calls[0]!.depart ?? 0) - base.enters.time : 0;
  // A marshalling yard's neck is its pilot's, and the through goods's: nobody else waits there.
  const sorting = new Set(network.places.filter((x) => network.yards.some((y) => y.kind === 'marshalling' && `${y.name} Sidings` === x.name)).map((x) => x.id));
  base.calls.forEach((c, i) => {
    // A yard it calls at, or an Up goods runs by: either may be where it waits out of the way.
    const atYard = c.work.some((w) => w.type === 'detach' || w.type === 'collect') || (line === 'Up' && c.pass !== undefined && yardPlaces.has(c.place) && !sorting.has(c.place));
    if (c.pass !== undefined && !atYard) {
      points.push({ key: c.place, t: c.pass, after: yards, place: c.place, pass: true });
    } else if (!atYard) {
      // Its start, or its end: in the depot, if it's made up or goes in there.
      const depot = c.work.some((w) => w.type === 'refuge');
      if (c.depart !== undefined && i === 0) points.push({ key: `${c.place}<`, t: c.depart, after: 0, place: c.place, ...(depot ? { depot: 'start' as const } : {}) });
      if (c.arrive !== undefined) points.push({ key: `${c.place}>`, t: c.arrive, after: yards, place: c.place, ...(depot ? { depot: 'end' as const } : {}) });
    } else {
      yardIds.push(c.place);
      canLeave.push(c.depart !== undefined || c.pass !== undefined);
      points.push({ key: `${c.place}>`, t: c.arrive ?? c.pass!, after: yards, yard: yards, place: c.place });
      points.push({ key: `${c.place}<`, t: c.depart ?? c.pass ?? c.arrive! + DWELL.goods, after: yards + 1, yard: yards, place: c.place });
      yards++;
    }
  });

  /** The Down trains' times by each yard, s: where an Up goods crosses the Down main to go inside. */
  const downBy = new Map<string, number[]>();
  if (line === 'Up') {
    const chainage = new Map(network.places.map((p) => [p.id, p.chainage]));
    const ends = points.filter((p) => p.depot !== undefined).map((p) => p.place);
    for (const id of [...yardIds, ...ends]) downBy.set(id, ctx.down.map((t) => timeAt(t, chainage, chainage.get(id)!)).filter((x): x is number => x !== null).flatMap((x) => [x - DAY, x, x + DAY]));
  }

  /** For a start at `t0` and refuge departures, up to `upto` yards on: the stretches between refuges, as `passing` maps, and what it does at the yards. */
  const plan = (t0: number, refuges: Array<number | undefined>, upto: number) => {
    const legs = [new Map<string, number>()];
    const ready: number[] = [];
    const inYard: Array<[string, number, number]> = [];
    const onDownMain: Array<[string, number, number]> = [];
    const byYards: Array<[string, number]> = [];
    let shift = t0;
    let arrived = 0;
    for (const p of points) {
      if (p.after > upto) break;
      const leg = legs.at(-1)!;
      const t = p.t + shift;
      if (p.pass) {
        if (p.key === 'east') leg.set('east', t);
        else {
          leg.set(`${p.key}>`, t);
          leg.set(`${p.key}<`, t);
        }
        if (line === 'Down' && yardPlaces.has(p.place)) byYards.push([p.place, t]);
        continue;
      }
      if (p.depot === 'start') {
        // Made up inside, and out on to the main: an Up goods back out over the Down main and the crossover.
        leg.set(p.key, t);
        inYard.push([p.place, t - lead - 60, t + moves.out]);
        if (line === 'Up') onDownMain.push([p.place, t - moves.out, t]);
        continue;
      }
      if (p.depot === 'end') {
        // Over the crossover and in: off the main by then, and the yard's till it's been dealt with.
        leg.set(p.key, t);
        leg.set(`${p.place}<`, t + moves.move + moves.in);
        inYard.push([p.place, t, t + (sorting.has(p.place) ? SORTING_STAND : DEPOT_STAND)]);
        onDownMain.push([p.place, t + moves.move, t + moves.move + moves.in]);
        continue;
      }
      if (p.yard === undefined || p.key.endsWith('>')) {
        leg.set(p.key, t);
        arrived = t;
        continue;
      }
      // Away from a yard it called at.
      if (line === 'Down') {
        inYard.push([p.place, arrived, t]);
        byYards.push([p.place, t]);
      }
      ready[p.yard] = t + moves.move + moves.in + moves.out;
      const d = refuges[p.yard];
      if (d === undefined) {
        leg.set(p.key, t);
        continue;
      }
      // Inside: the main's clear behind it from then. Then out, on a new stretch.
      const inside = t + moves.move + moves.in;
      leg.set(p.key, inside);
      inYard.push([p.place, t + moves.move, d]);
      if (line === 'Up') {
        onDownMain.push([p.place, t + moves.move, inside]);
        onDownMain.push([p.place, d - moves.out, d]);
      }
      shift = d - p.t;
      legs.push(new Map([[p.key, d]]));
    }
    return { legs, ready, inYard, onDownMain, byYards };
  };
  /** The trains about while it runs from a start time: the only ones it could meet. */
  const span = points.at(-1)!.t - points[0]!.t + REFUGE.longest * yards;
  let near: Array<readonly [Map<string, number>, number, number]> = [];
  /** So far apart in time that they can't be in each other's way. */
  const APART = Math.max(HEADWAY, BY_YARD, -ctx.held);
  const clearOfAll = (leg: Map<string, number>) => {
    let first = Infinity;
    let last = -Infinity;
    for (const t of leg.values()) {
      if (t < first) first = t;
      if (t > last) last = t;
    }
    return near.every(([o, from, to]) => first - to >= APART || from - last >= APART || clear(leg, o, ctx.held));
  };
  const about = ctx.others.map((o) => [o, Math.min(...o.values()), Math.max(...o.values())] as const);
  const ok = (t0: number, refuges: Array<number | undefined>, upto: number) => {
    const r = plan(t0, refuges, upto);
    // (The quickest to tell first: the other trains on its line last.)
    if (!r.inYard.every(([p, a, b]) => free(ctx.yardUse, p, a, b))) return false;
    // An Up goods crosses the Down main between Down trains; a Down goods doesn't run by while one does.
    if (!r.onDownMain.every(([p, a, b]) => (downBy.get(p) ?? []).every((x) => x + CROSSING_CLEAR <= a || x >= b + CROSSING_CLEAR))) return false;
    return r.byYards.every(([p, x]) => free(ctx.downMainUse, p, x, x, CROSSING_CLEAR)) && r.legs.every(clearOfAll);
  };

  /** Times away from a refuge, by its yard, that lead nowhere: what's beyond depends on nothing before. */
  const dead = new Set<string>();
  /**
   * Whether it can run on from `upto` yards on to the end, filling in the refuges it waits in. Where it
   * can't from one yard, whenever it leaves there, it tries leaving the one before later, and so on back.
   */
  const search = (t0: number, refuges: Array<number | undefined>, upto: number): boolean => {
    if (upto > yards) return true;
    if (ok(t0, refuges, upto) && search(t0, refuges, upto + 1)) return true;
    // Caught on the way to the next yard: wait in the last one, as long as need be.
    const j = upto - 1;
    if (j < 0 || !canLeave[j]) return false;
    const from = plan(t0, refuges, upto).ready[j]!;
    for (let d = from; d <= from + REFUGE.longest; d += 120) {
      const key = `${j} ${d}`;
      if (dead.has(key)) continue;
      refuges[j] = d;
      if (ok(t0, refuges, upto)) {
        if (search(t0, refuges, upto + 1)) return true;
        dead.add(key);
      }
    }
    refuges[j] = undefined;
    return false;
  };

  for (let k = Math.ceil(ctx.from / 240); k * 240 < ctx.within; k++) {
    const t0 = (ctx.preferred + k * 240) % DAY;
    // Not just after midnight: it'd be put in the platform (or made up) the day before.
    if (t0 < (ctx.night ? Math.max(2 * READY_BEFORE, lead + READY_BEFORE) : 3 * 3600)) continue;
    if (ctx.night && t0 > NIGHT_GOODS_OVER && t0 < 18 * 3600) continue;
    // A day goods is never put off into the night: there are goods enough then, with clear paths of their own.
    if (!ctx.night && t0 >= DAY_GOODS_OVER) continue;
    // Goods a fair way apart, so the yards aren't all called on at once.
    if (ctx.goodsTimes.some((g) => [-DAY, 0, DAY].some((d) => Math.abs(g + d - t0) < GOODS_APART))) continue;
    const from = t0 + points[0]!.t - 3600;
    near = about.filter(([, first, last]) => last >= from && first <= from + 3600 + span + 3600);
    const refuges: Array<number | undefined> = [];
    if (!search(t0, refuges, 0)) continue;
    const r = plan(t0, refuges, yards);
    for (const [p, a, b] of r.inYard) use(ctx.yardUse, p, a, b);
    for (const [p, a, b] of r.onDownMain) use(ctx.downMainUse, p, a, b);
    return withRefuges(network, base, line, t0, yardIds, refuges);
  }
  return null;
}

/** The docks's goods, by when they'd like to be away from the marshalling yard, h. */
const DOCK_HOURS = [6.5, 11, 15.5];
/** How long after that they may be put off, s; and how long the cranes want with what one leaves before the next takes it, s. */
const DOCK_WITHIN = 4 * 3600;
const DOCK_TURN_ROUND = 2 * 3600;
/** On the Up main at the docks from when it stops there till it's in clear, s; and time to swap its wagons and be ready to go. */
const DOCK_IN = 7 * 60;
const DOCK_SWAP = 22 * 60;
/** How long it may wait there for a path home, s. */
const DOCK_WAIT = 2 * 3600;
/** If there's no path for any of them so: at any hour from here on, s, and a longer wait. */
const DOCK_ANY = { from: 4 * 3600, until: 22.5 * 3600, wait: 6 * 3600 };
/** Clear of other Up trains by the docks, ahead and behind, s. */
const BY_DOCKS = 4 * 60;
/** Its wagons and van, m: what's left of the longest train that calls there, the engine taken off. */
const DOCK_RAKE = DOCK.train - 25;

/** Hoppers of ore among what waits there, for a steelworks. */
const DOCK_HOPPERS = 5;

/** What stands on the north quay as a day begins, loaded off the ships for the first of them to take: van first, then up towards the main. */
export function dockWaiting(network: Network): ConsistItem[] {
  const depot = depotOf(network).place;
  const items = goodsTrain(700, [{ place: depot.id, count: 11, traffic: 'docks' }]).filter((c) => !c.spec.traction && c.spec.kind !== 'tender');
  // Where there's a steelworks, some of them its own hoppers, with ore.
  const steel = network.minerals.find((m) => m.kind === 'steelworks')?.name.split(' ')[0];
  return items.map((c, k) => {
    const w = steel !== undefined && k > 0 && k <= DOCK_HOPPERS ? { ...c, spec: ORE_HOPPER, label: `${steel} ${301 + 3 * k}` } : c;
    return { ...w, ...importFor(w.spec, w.label, k) };
  });
}

/**
 * The docks's goods: what the through goods bring on for export, made up in
 * the marshalling yard by its pilot from the road for the docks; down to
 * the quays, set back in off the Up main, and swapped for the wagons the
 * cranes have loaded since the last; and on with those to the city's depot,
 * for the Down goods to take out again.
 */
function planDockGoods(network: Network, trains: TimetabledTrain[], pattern: Pattern, from: Place, yardUse: Uses, downMainUse: Uses): void {
  const depot = depotOf(network);
  const home = depot.place;
  const docks = network.places.find((p) => p.kind === 'docks')!;
  const roads = marshallingRoads(network);
  const main = network.places.filter((p) => !p.branch && p.kind !== 'works');
  const chainage = new Map(main.map((p) => [p.id, p.chainage]));
  const short = main.filter((p) => (p.kind === 'station' || p.kind === 'yard') && p.chainage < docks.chainage && p.chainage > home.chainage).sort((a, b) => b.chainage - a.chainage);
  const x = (t: TimetabledTrain) => t.calls.findIndex((c) => c.work.some((w) => w.type === 'exchange'));
  const line = (t: TimetabledTrain, way: 'D' | 'U') => (t.kind === 'mineral' ? [{ ...t, calls: way === 'D' ? t.calls.slice(0, x(t)) : t.calls.slice(x(t) + 1) }] : t.id[0] === way ? [onMain(network, t)] : []);
  const ups = trains.flatMap((t) => line(t, 'U'));
  const downs = trains.flatMap((t) => line(t, 'D'));
  const around = (xs: Array<number | null>) => xs.filter((t): t is number => t !== null).flatMap((t) => [t - DAY, t, t + DAY]);
  const by = (of: TimetabledTrain[], at: number) => around(of.map((t) => timeAt(t, chainage, at)));
  const upByDocks = by(ups, docks.chainage);
  const upByYard = by(ups, from.chainage);
  const downByYard = by(downs, from.chainage);
  const downByHome = by(downs, home.chainage);
  const others = ups.map((t) => withRunBy(passing(t), t, network));
  const out = REFUGE.Up;
  const run = runningTime(from.chainage - docks.chainage, SPEED.goods, true, true);
  const none = (times: number[], a: number, b: number) => times.every((t) => t <= a || t >= b);
  /** Every Up train keeps its place ahead of it or behind it from the yard to the docks. */
  const overtakes = (t0: number, t1: number) => ups.some((t) => {
    const a = timeAt(t, chainage, from.chainage);
    const b = timeAt(t, chainage, docks.chainage);
    return a !== null && b !== null && [-DAY, 0, DAY].some((d) => (a + d < t0) !== (b + d < t1));
  });
  let ready = 0;
  const plan = (i: number, preferred: number, until: number, wait: number): void => {
    const makeUp = { roads: [{ road: roads.place.get(docks.id)! - 1, place: docks.id }], vans: roads.vans - 1, van: 'last' as const, stow: RECEPTION_ROADS - 1, length: DOCK_RAKE };
    const start = yardStart(network, from, true, MAKE_UP_BEFORE, makeUp);
    const formation = goodsTrain(600 + i * 3, [{ place: docks.id, count: 10, traffic: 'docks' }]);
    for (let t0 = Math.ceil(preferred / 60) * 60; t0 <= until; t0 += 60) {
      // Out of the marshalling yard, over the Down main, to itself while it's made up there.
      if (!free(yardUse, from.id, t0 - MAKE_UP_BEFORE - 60, t0 + out.out)) continue;
      if (!none(downByYard, t0 - out.out - CROSSING_CLEAR, t0 + CROSSING_CLEAR) || !free(downMainUse, from.id, t0 - out.out, t0, CROSSING_CLEAR)) continue;
      if (!none(upByYard, t0 - HEADWAY, t0 + HEADWAY)) continue;
      const arrive = minute(t0 + run);
      if (!none(upByDocks, arrive - BY_DOCKS, arrive + DOCK_IN + BY_DOCKS) || overtakes(t0, arrive)) continue;
      for (let d = arrive + DOCK_SWAP; d <= arrive + DOCK_SWAP + wait; d += 60) {
        if (!none(upByDocks, d - BY_DOCKS, d + BY_DOCKS)) continue;
        const back: Call[] = [];
        let t = d;
        let c = docks.chainage;
        for (const p of short) {
          t += runningTime(c - p.chainage, SPEED.goods, c === docks.chainage, false);
          c = p.chainage;
          back.push({ place: p.id, name: p.name, at: roadOf(p, p.kind === 'yard' ? 'Up main' : 'Up platform').at, pass: minute(t), work: [] });
        }
        const end = minute(t + runningTime(c - home.chainage, SPEED.goods, false, true));
        // (Where the longest of them stands: what it takes is whatever's been loaded.)
        const last = depot.end(formation, end);
        const disc = depot.layout.sites.crossover!.up!.disc;
        back.push({ ...last, at: network.track.move({ ...disc, dir: -disc.dir as 1 | -1 }, UP_REFUGE_SHORT + DOCK.train).position });
        const way = passing({ calls: back, enters: { place: docks.id } } as TimetabledTrain);
        // (By the docks as it comes off them, for what's ahead and behind by the first place it's timed at.)
        if (!others.every((o) => clear(way, o))) continue;
        const first = back[0]!;
        const passed = around([first.pass ?? first.arrive!])[1]!;
        if (ups.some((u) => {
          const a = timeAt(u, chainage, docks.chainage);
          const b = timeAt(u, chainage, chainage.get(first.place)!);
          return a !== null && b !== null && [-DAY, 0, DAY].some((k) => (a + k < d) !== (b + k < passed));
        })) continue;
        const [x0, x1] = [end + out.move, end + out.move + out.in];
        if (!none(downByHome, x0 - CROSSING_CLEAR, x1 + CROSSING_CLEAR) || !free(downMainUse, home.id, x0, x1, CROSSING_CLEAR)) continue;
        if (!free(yardUse, home.id, end, end + DEPOT_STAND)) continue;
        const made = start.start(formation, t0);
        trains.push({
          id: `UQ${railwayTime(t0).replace('.', '')}`,
          name: `${railwayTime(t0)} ${from.name} to ${docks.name} and ${home.name} goods`,
          kind: 'goods',
          enters: { at: made.rearOf, time: t0 - MAKE_UP_BEFORE, place: from.id },
          formation,
          calls: [made.call, { place: docks.id, name: docks.name, at: roadOf(docks, 'Up main').at, arrive, depart: d, work: [network.docks!.working] }, ...back],
          lineSpeed: SPEED.goods,
          crew: 'ai',
        });
        use(yardUse, from.id, t0 - MAKE_UP_BEFORE - 60, t0 + out.out);
        use(downMainUse, from.id, t0 - out.out, t0);
        use(yardUse, home.id, end, end + DEPOT_STAND);
        use(downMainUse, home.id, x0, x1);
        ready = d + DOCK_TURN_ROUND;
        return;
      }
    }
  };
  DOCK_HOURS.forEach((hour, i) => {
    const preferred = Math.max(Math.round(hour * 3600) + pattern.up * 60, ready);
    plan(i, preferred, preferred + DOCK_WITHIN, DOCK_WAIT);
  });
  if (!ready) plan(DOCK_HOURS.length, DOCK_ANY.from, DOCK_ANY.until, DOCK_ANY.wait);
}

/** A train's time at a chainage it runs by, s, from the places either side; null if it doesn't. */
/**
 * A fish train that's to start from its port's quay, or finish there, in
 * place of the port's yard: up from the market road in time to take its path
 * from the siding's points, or down there from them.
 */
function atQuay(network: Network, t: TimetabledTrain, quay: FishQuay, loaded = t.id.startsWith('D')): TimetabledTrain {
  const { track } = network;
  const place = network.places.find((p) => p.name === quayName(quay.town))!;
  const market = roadOf(place, 'Market road').at;
  const segments = [track.points(quay.points).reverse.seg, ...quay.line, ...(quay.fan ? [track.points(quay.fan).normal.seg] : []), quay.roads.market];
  const length = segments.reduce((sum, id) => sum + track.segment(id).length, 0);
  const slow = { segments, speed: FISH_QUAY.speed };
  const chainage = new Map(network.places.filter((p) => !p.branch).map((p) => [p.id, p.chainage]));
  const [first, last] = [t.calls[0]!, t.calls.at(-1)!];
  if (!loaded) {
    const at = timeAt(t, chainage, quay.toe) ?? last.arrive!;
    const calls = t.calls.slice(0, -1).filter((c) => chainage.get(c.place)! > quay.toe);
    const name = t.name.replace(last.name.replace(/ \(into the yard\)$/, ''), place.name);
    return { ...t, name, route: quay.junction.via, slow, calls: [...calls, { place: place.id, name: place.name, at: market, arrive: minute(at + length / slow.speed - QUAY_IN), work: [] }] };
  }
  // The time it's to be away over the crossover, and time to come up to the exit signal and be given the road.
  const at = timeAt(t, chainage, quay.toe) ?? first.depart! - 30;
  const depart = minute(at - length / slow.speed - QUAY_EXIT);
  const out: TrackPosition = { ...market, dir: -market.dir as 1 | -1 };
  const front = track.move(out, laidLength(t.formation)).position;
  return {
    ...t,
    id: `${t.id.slice(0, 2)}${railwayTime(depart).replace('.', '')}`,
    name: t.name.replace(/^\S+ .*? to /, `${railwayTime(depart)} ${place.name} to `),
    slow,
    enters: { at: out, time: t.enters.time + depart - first.depart!, place: place.id },
    // (Off a branch, it calls or passes everywhere it did after its end.)
    calls: [{ place: place.id, name: place.name, at: front, depart, work: [] }, ...t.calls.slice(1).filter((c) => t.route === 'branch' || chainage.get(c.place)! > quay.toe)],
  };
}

function timeAt(t: TimetabledTrain, chainage: Map<string, number>, at: number): number | null {
  const marks: Array<[number, number]> = [];
  for (const c of t.calls) {
    const x = chainage.get(c.place);
    if (x === undefined) continue;
    const a = c.arrive ?? c.pass ?? c.depart;
    const b = c.depart ?? c.pass ?? c.arrive;
    if (a !== undefined) marks.push([x, a]);
    if (b !== undefined && b !== a) marks.push([x, b]);
  }
  for (let i = 1; i < marks.length; i++) {
    const [x0, t0] = marks[i - 1]!;
    const [x1, t1] = marks[i]!;
    if ((at - x0) * (at - x1) > 0 || x0 === x1) continue;
    return t0 + ((t1 - t0) * (at - x0)) / (x1 - x0);
  }
  return null;
}

/** The goods's calls at a start of `t0`, with its refuges: after putting off its wagons at a yard, into it until the time it leaves. */
function withRefuges(network: Network, base: TimetabledTrain, line: 'Down' | 'Up', t0: number, yardIds: string[], refuges: Array<number | undefined>): TimetabledTrain {
  // A Down goods puts its wagons off as it goes: its length at each yard is what it has left.
  const dropped = new Set<string>();
  // (One that collects may be as long as it's allowed to be.)
  const collects = base.calls.flatMap((c) => c.work.flatMap((w) => (w.type === 'collect' ? [w.length] : [])))[0];
  const lengthNow = () => collects ?? base.formation.filter((c) => !c.for || !dropped.has(c.for)).reduce((s, c) => s + c.spec.lengthOverBuffers, 0);
  const moves = REFUGE[line];
  let shift = t0;
  const calls: Call[] = [];
  const at = (x: number | undefined) => (x === undefined ? undefined : x + shift);
  for (const c of base.calls) {
    // A yard it calls at; or for an Up goods, one it runs by unless it's to wait there.
    const byYard = line === 'Up' && c.pass !== undefined;
    const k = (c.arrive !== undefined && c.depart !== undefined) || byYard ? yardIds.indexOf(c.place) : -1;
    const moved: Call = { ...c };
    for (const f of ['arrive', 'depart', 'pass'] as const) if (c[f] !== undefined) moved[f] = at(c[f]);
    const away = moved.depart ?? moved.pass!;
    if (!(byYard && k >= 0 && refuges[k] !== undefined)) calls.push(moved);
    if (line === 'Down' && c.work.some((w) => w.type === 'detach' && w.yard)) dropped.add(c.place);
    const d = k >= 0 ? refuges[k] : undefined;
    if (d === undefined) continue;
    const yard = network.yards.find((y) => `${y.name} Sidings` === c.name)!.layout;
    const disc = yard.sites.mainToYard;
    const up = yard.sites.crossover?.up;
    const work: Work = { type: 'refuge', disc, exit: yard.sites.yardExit, headshunt: yard.headshunt, points: yard.junction.points.replace(/P5$/, 'P0') };
    if (line === 'Up') work.over = { disc: up!.disc, back: yard.sites.crossover!.disc };
    calls.push({
      place: c.place,
      name: `${c.name} (into the yard)`,
      // A Down goods beyond the yard's points, its rear clear of the disc; an Up goods beyond the crossover, its rear short of the Up disc.
      at:
        line === 'Down'
          ? network.track.move({ ...disc, dir: (-disc.dir) as 1 | -1 }, REFUGE_CLEAR + lengthNow()).position
          : network.track.move({ ...up!.disc, dir: (-up!.disc.dir) as 1 | -1 }, UP_REFUGE_SHORT + lengthNow()).position,
      arrive: away + moves.move,
      depart: d,
      work: [work],
    });
    shift = d - (c.depart ?? c.pass!);
  }
  // Made up in a yard: by its time away, and put there (or made up) as long before as it was.
  const made = base.enters.place !== undefined;
  const lead = made ? (base.calls[0]!.depart ?? 0) - base.enters.time : 0;
  const time = made ? calls[0]!.depart! : base.enters.time + t0;
  return {
    ...base,
    id: `${base.id.slice(0, 2)}${railwayTime(time).replace('.', '')}`,
    name: base.name.replace(/^\d+\.\d+/, railwayTime(time)),
    enters: { ...base.enters, time: time - lead },
    calls,
  };
}

/** A mineral trip's speed, m/s; and the time allowed at the works for the swap, s. */
const TRIP_SPEED = 25 * MPH;
const EXCHANGE_TIME = 20 * 60;
/** No trip out of the depot before this, s. */
const TRIP_EARLIEST = 5 * 3600;
/** How long it may wait at the works for a path back, s. */
const TRIP_WAIT = 3 * 3600;
/** How long a steelworks has to turn round what a trip left before the next gets there, s: it's a long way to some of its roads. */
const TURN_ROUND = 65 * 60;
/** Trips run out of the terminus between these hours. */
const TRIP_HOURS = [6.5, 13];
/** Wagons on a trip, by the kind of works. */
const TRIP_WAGONS: Record<NetworkMineral['kind'], number> = { colliery: 14, powerStation: 16, brickworks: 8, quarry: 12, steelworks: 14 };

/**
 * What a trip brings and what it takes away, as fractions of what a wagon
 * carries: empties out to a colliery, quarry or brickworks and loads back;
 * coal out to a power station or a steelworks and its empties back. (A
 * steelworks's other trips are in `STEEL_TRIPS`.)
 */
const TRIP_LOADS: Record<NetworkMineral['kind'], { out: number; back: number; cargo: Cargo }> = {
  colliery: { out: 0, back: 1, cargo: 'coal' },
  quarry: { out: 0, back: 1, cargo: 'stone' },
  brickworks: { out: 0, back: 0.8, cargo: 'bricks' },
  powerStation: { out: 1, back: 0, cargo: 'coal' },
  steelworks: { out: 1, back: 0, cargo: 'coal' },
};

/** A trip's or the works's wagons, along the train from the engine: owners' wagons from a colliery or quarry, the company's opens else. */
function tripWagons(m: NetworkMineral, n: number): Array<{ spec: typeof OPEN_WAGON_12T; label: string; cargo: Cargo }> {
  const own = m.kind === 'colliery' || m.kind === 'quarry';
  const base = m.name.split(' ')[0]!;
  return Array.from({ length: TRIP_WAGONS[m.kind] }, (_, k) => ({
    spec: OPEN_WAGON_12T,
    label: own ? `${base} ${100 + ((n * 37 + k * 11) % 400)}` : `LMS ${300000 + ((n * 409 + k * 23) % 9000)}`,
    cargo: TRIP_LOADS[m.kind].cargo,
  }));
}

/** A wagon on a trip, how full it is, and what it's for. */
type TripWagon = { spec: VehicleSpec; label: string; cargo: Cargo; load: number };

/** What a steelworks's trips bring it. */
type SteelTraffic = 'ore' | 'steel' | 'coal';

/**
 * What a steelworks's trips bring, in order through the day, as many as
 * there are paths for: iron ore and limestone, landed at the docks; empty
 * bolster wagons for its steel; and coal for its coke ovens. Each takes away
 * what the one before it brought, turned round: so the steel goes out on the
 * one after the bolsters, or the next morning's first. And when they'd like
 * to run, h.
 */
const STEEL_TRIPS: SteelTraffic[] = ['ore', 'steel', 'coal'];
const STEEL_HOURS = [6.5, 9.5, 13];
const STEEL_TRAIN = { ore: 8, limestone: 2, bolsters: 6 };

/** The wagons of one of them, as it comes. There are two sets of each: the one that's standing at the works as a day begins is the other. */
function steelWagons(m: NetworkMineral, what: SteelTraffic, set: 0 | 1): TripWagon[] {
  const row = (count: number, of: (k: number) => TripWagon) => Array.from({ length: count }, (_, k) => of(k));
  if (what === 'coal') return tripWagons(m, 2000 + set).map((w) => ({ ...w, load: 1 }));
  if (what === 'steel') return row(STEEL_TRAIN.bolsters, (k) => ({ spec: BOGIE_BOLSTER, label: `LMS ${729100 + 40 * set + 7 * k}`, cargo: 'steel', load: 0 }));
  const base = m.name.split(' ')[0]!;
  return row(STEEL_TRAIN.ore + STEEL_TRAIN.limestone, (k) => ({ spec: ORE_HOPPER, label: `${base} ${201 + 40 * set + 3 * k}`, cargo: k < STEEL_TRAIN.ore ? 'ore' : 'stone', load: 1 }));
}

/**
 * What stands in a works's Road 3 for a trip to take away (`trip` is its
 * next one, of the day's trains), along it from the loop end, all but the van.
 */
export function tripWaiting(network: Network, m: NetworkMineral, day: TimetabledTrain[] = [], trip?: TimetabledTrain): TripWagon[] {
  const { back } = TRIP_LOADS[m.kind];
  if (m.kind !== 'steelworks') return tripWagons(m, 1000 + network.minerals.indexOf(m)).map((w) => wagonOf(network.company ?? 'lms', { ...w, load: back }));
  const trips = day.filter((t) => t.route === m.description).sort((a, b) => a.enters.time - b.enters.time);
  const k = trip ? trips.findIndex((t) => t.id === trip.id) : 0;
  const before = trips.at(k - 1);
  const cargo = before?.formation.find((c) => c.for)?.cargo ?? 'steel';
  return steelWagons(m, cargo === 'steel' || cargo === 'coal' ? cargo : 'ore', 1).map((w) => ({ ...w, load: w.load ? 0 : 1 }));
}

/**
 * A works's exchange sidings as play starts, at `from` in the day: what the
 * next trip will take away, waiting in Road 3.
 */
export function mineralSidingsSpec(network: Network, m: NetworkMineral, day: TimetabledTrain[] = [], from: GameTime = 0): MineralSidingsSpec {
  const works = network.places.find((p) => p.kind === 'works' && p.branch === m.name)!;
  const i = network.minerals.indexOf(m);
  return {
    description: m.description,
    points: m.exchange,
    road1: roadOf(works, 'Road 1').at.seg,
    road3Stand: roadOf(works, 'Road 3').at,
    waiting: [...tripWaiting(network, m, day, day.filter((t) => t.route === m.description && t.enters.time >= from).sort((a, b) => a.enters.time - b.enters.time)[0]), wagonOf(network.company ?? 'lms', { spec: BRAKE_VAN_20T, label: `LMS ${731000 + i * 7}` })],
    load: TRIP_LOADS[m.kind].back,
    cargo: TRIP_LOADS[m.kind].cargo,
    ...(m.kind === 'steelworks' ? { swaps: true } : {}),
  };
}

/** A works's track as its own engine works it. */
export function worksPilotSpec(network: Network, m: NetworkMineral): WorksPilotSpec {
  const works = network.places.find((p) => p.kind === 'works' && p.branch === m.name)!;
  const { west, road3, east } = m.exchange;
  return {
    points: { west, road3, east, fan: west.replace(/5$/, '7') },
    road1: roadOf(works, 'Road 1').at.seg,
    road3Stand: roadOf(works, 'Road 3').at,
    siding1Stand: roadOf(works, 'Works siding 1').at,
    siding2Stand: roadOf(works, 'Works siding 2').at,
    ...(m.tippler ? { tippler: m.tippler } : {}),
    ...(m.steelworks ? { berths: steelBerths(m.steelworks, (n) => west.replace(/5$/, `${n}`)) } : {}),
  };
}

/** Where a steelworks's engine takes a trip's wagons: ore and limestone under the stockyard's crane, and bolsters under the mills'. */
function steelBerths({ iron, steel }: NonNullable<NetworkMineral['steelworks']>, p: (n: number) => string): WorksBerth[] {
  const berth = (cargo: Cargo[], road: InternalRoad, line: WorksBerth['points']): WorksBerth => ({ cargo, stand: road.stand, points: [...line, ...road.points] });
  const named = (w: typeof iron, name: string) => w.roads.find((r) => r.name === name)!;
  return [
    berth(['ore', 'stone'], named(iron, 'Ore road 1'), [[p(9), 'normal'], [p(10), 'reverse']]),
    berth(['steel'], named(steel, 'Rail road'), [[p(9), 'reverse']]),
  ];
}

/** How many wagons a rake on a colliery's own railway has: of coal from the pit, and of dirt for the tip. */
const INTERNAL_RAKES = { coal: 6, dirt: 4 };
/** And of ash from a power station's boilers; its engine has long waits between, s. */
const ASH = { wagons: 4, rest: 15 * 60 };

const coalFor = ({ stabling }: { stabling?: Stabling }): Pick<InternalRailwaySpec, 'coal'> => (stabling ? { coal: { ...stabling.coal, reach: COAL_REACH } } : {});

/**
 * A large works's own railway, as its engine works it: at a colliery, coal
 * from the second pit's two roads to the washery, and the washery's dirt to
 * the tip; at a power station, ash from the hoppers to its tip. The wagons are the works's own, worn out on the main line.
 */
export function internalRailwaySpec(m: NetworkMineral): InternalRailwaySpec {
  let n = 900;
  const rake = (home: string, to: string, count: number, cargo: Cargo) => ({ home, to, cargo, labels: Array.from({ length: count }, () => `${m.name} ${++n}`) });
  if (m.kind === 'powerStation') {
    return { roads: m.internal!.roads, rakes: ['Ash road 1', 'Ash road 2'].map((r) => rake(r, 'Ash tip', ASH.wagons, 'ash')), engineRoad: 'Engine road', ...coalFor(m.internal!), rest: ASH.rest };
  }
  return {
    roads: m.internal!.roads,
    rakes: [
      rake('Pit road 1', 'Washery coal', INTERNAL_RAKES.coal, 'coal'),
      rake('Washery dirt', 'Tip', INTERNAL_RAKES.dirt, 'dirt'),
      rake('Pit road 2', 'Washery coal', INTERNAL_RAKES.coal, 'coal'),
    ],
    engineRoad: 'Engine road',
    ...coalFor(m.internal!),
  };
}

/** The engine on the `line`th (from 0) of a large works's own railways. */
export function internalEngine(network: Network, m: NetworkMineral, line: number): { spec: VehicleSpec; label: string } {
  return worksEngine(m.kind, m.name, 4 + 3 * line + ((network.seed + network.minerals.indexOf(m)) % 3));
}

/**
 * A steelworks's rakes, and how long each wagon takes to fill and to empty,
 * s: ladles of iron run from the furnace at a cast, and charged into the
 * steel furnaces; slag run off before it, and tipped down the bank; and
 * ingots cast in their moulds, and drawn out of them at the soaking pits.
 */
const STEEL_RAKES = {
  iron: { count: 3, fill: 8 * 60, empty: 3 * 60 },
  slag: { count: 4, fill: 5 * 60, empty: 75 },
  ingots: { count: 5, fill: 4 * 60, empty: 2 * 60 },
};

/**
 * Every railway of a large works's own, each worked by an engine of its own:
 * at a steelworks, hot metal from the blast furnaces to the melting shop and
 * slag to the tip, on the one; and ingots from the melting shop to the
 * soaking pits on the other.
 */
export function internalRailwaySpecs(m: NetworkMineral): InternalRailwaySpec[] {
  if (m.internal) return [internalRailwaySpec(m)];
  if (!m.steelworks) return [];
  const rake = (what: string, home: string, to: string, cargo: Cargo, wagon: VehicleSpec, t: { count: number; fill: number; empty: number }) => ({
    home,
    to,
    cargo,
    wagon,
    fill: t.fill,
    empty: t.empty,
    ...(cargo === 'slag' ? { tips: true } : {}),
    labels: Array.from({ length: t.count }, (_, k) => `${m.name} ${what} ${k + 1}`),
  });
  const { iron, steel } = m.steelworks;
  // The first two roads of each are worked from the exchange sidings, and their points left to the engine there.
  const own = ({ roads }: typeof iron): InternalRoad[] => {
    const theirs = new Set(roads.slice(0, 2).flatMap((r) => r.points.map(([id]) => id)));
    return roads.slice(2).map((r) => ({ ...r, points: r.points.filter(([id]) => !theirs.has(id)) }));
  };
  return [
    {
      roads: own(iron),
      rakes: [
        rake('Ladle', 'Iron road', 'Hot metal road', 'iron', HOT_METAL_LADLE, STEEL_RAKES.iron),
        rake('Slag', 'Slag road', 'Slag tip', 'slag', SLAG_LADLE, STEEL_RAKES.slag),
      ],
      engineRoad: 'Iron engine road',
      ...coalFor(iron),
    },
    {
      roads: own(steel),
      rakes: [rake('Ingot', 'Casting road', 'Pits road', 'ingots', INGOT_CAR, STEEL_RAKES.ingots)],
      engineRoad: 'Steel engine road',
      ...coalFor(steel),
    },
  ];
}

/**
 * The mineral trips: two a day to each works, and three to a steelworks, each in the first path at or
 * after the time it would like that's clear of every other train on the
 * main, out and back. One engine in steam: a works's second trip doesn't go
 * up the branch till its first is off it, nor a steelworks's till it's had
 * time to turn round what that one left. For the works that are `which`.
 */
function planTrips(network: Network, trains: TimetabledTrain[], pattern: Pattern, yardUse: Uses, downMainUse: Uses, which: (m: NetworkMineral) => boolean): void {
  const depot = depotOf(network);
  const home = depot.place;
  const along = network.places.filter((p) => (p.kind === 'station' || p.kind === 'yard') && !p.branch && p.chainage > home.chainage).sort((a, b) => a.chainage - b.chainage);
  const chainage = new Map(network.places.map((p) => [p.id, p.chainage]));
  /** The Down trains by the depot: a trip back crosses the Down main to go in. */
  const downByDepot = trains.filter((t) => t.id[0] === 'D').map((t) => timeAt(onMain(network, t), chainage, home.chainage)).filter((x): x is number => x !== null).flatMap((x) => [x - DAY, x, x + DAY]);
  const lineOf = (t: TimetabledTrain) => (t.id[0] === 'D' ? 'Down' : 'Up');
  /** What of a train runs on a line: of another trip, its way out, or back. */
  const running = (t: TimetabledTrain, line: 'Down' | 'Up'): TimetabledTrain[] => {
    if (t.kind !== 'mineral') return lineOf(t) === line ? [onMain(network, t)] : [];
    const x = t.calls.findIndex((c) => c.work.some((w) => w.type === 'exchange'));
    return [{ ...t, calls: line === 'Down' ? t.calls.slice(0, x) : t.calls.slice(x + 1) }];
  };
  const others = {
    Down: trains.flatMap((t) => running(t, 'Down')).map((t) => withRunBy(passing(t), t, network)),
    Up: trains.flatMap((t) => running(t, 'Up')).map((t) => withRunBy(passing(t), t, network)),
  };
  let n = 0;
  const mine = network.minerals.filter(which);
  const planned = network.minerals.filter((m) => !which(m) && trains.some((t) => t.route === m.description)).length;
  mine.forEach((m, k) => {
    const i = planned + k;
    const works = network.places.find((p) => p.kind === 'works' && p.branch === m.name)!;
    const junction = network.places.find((p) => p.kind === 'junction' && p.name === m.junction)!;
    const short = along.filter((p) => p.chainage < junction.chainage);
    const road = (p: Place, line: 'Down' | 'Up') => roadOf(p, p.kind === 'yard' ? `${line} main` : `${line} platform`).at;
    const v = TRIP_SPEED;
    /** Out from the depot at `t0`: its calls to the works, and when it's there. */
    const out = (t0: number, formation: ConsistItem[]) => {
      const made = depot.start(formation, t0);
      const calls: Call[] = [made.call];
      let t = t0;
      let c = home.chainage;
      let first = true;
      for (const p of [...short, junction]) {
        t += runningTime(p.chainage - c, v, first, false);
        first = false;
        c = p.chainage;
        calls.push({ place: p.id, name: p.name, at: p === junction ? roadOf(junction, 'Down main').at : road(p, 'Down'), pass: minute(t), work: [] });
      }
      t += runningTime(m.length, v, false, true);
      return { calls, arrive: minute(t), rearOf: made.rearOf };
    };
    /** Back from the works at `d`: its calls to the depot, where it goes in over the crossover. */
    const back = (d: number, formation: ConsistItem[]) => {
      const calls: Call[] = [];
      let t = d + runningTime(m.length, v, true, false);
      calls.push({ place: junction.id, name: junction.name, at: roadOf(junction, 'Branch').at, pass: minute(t), work: [] });
      let c = junction.chainage;
      for (const p of [...short].reverse()) {
        t += runningTime(p.chainage - c, v, false, false);
        c = p.chainage;
        calls.push({ place: p.id, name: p.name, at: road(p, 'Up'), pass: minute(t), work: [] });
      }
      t += runningTime(c - home.chainage, v, false, true);
      calls.push(depot.end(formation, minute(t)));
      return calls;
    };
    const legs = (calls: Call[]) => passing({ calls, enters: { place: home.id } } as TimetabledTrain);
    const moves = REFUGE.Up;
    /** Off the branch: a later trip to the same works can't go up it before. */
    let offBranch = 0;
    /** When what the last one left is ready to go. */
    let turned = 0;
    /** What the last one brought a steelworks; and the first one's place to stop, back at the depot, when it's known what it takes from the day before. */
    let before: SteelTraffic | null = null;
    let settle: ((last: SteelTraffic) => void) | null = null;
    let run = 0;
    for (const hour of m.kind === 'steelworks' ? STEEL_HOURS : TRIP_HOURS) {
      const brings = m.kind === 'steelworks' ? STEEL_TRIPS[run]! : null;
      const preferred = Math.round(hour * 3600 + (pattern.down + 15 + 25 * i) * 60);
      // Made up the same whichever path it gets.
      const wagons = brings ? steelWagons(m, brings, 0) : tripWagons(m, n).map((w) => ({ ...w, load: TRIP_LOADS[m.kind].out }));
      const formation: ConsistItem[] = [
        { spec: BRAKE_VAN_20T, label: `LMS ${732000 + n * 11}`, load: 0 },
        ...[...wagons].reverse().map((w) => ({ ...w, for: works.id })),
        ...engineAtFront(FOWLER_4F, engineLabel(FOWLER_4F, n + 40)),
      ];
      // What a steelworks's takes away: what was left by the last (or, the first, by yesterday's last).
      const taking = (what: SteelTraffic) => [formation[0]!, ...steelWagons(m, what, 1), ...formation.slice(1 + wagons.length)];
      const taken = brings ? taking(before ?? STEEL_TRIPS.at(-1)!) : formation;
      let found: TimetabledTrain | null = null;
      // From the time it would like, later; failing that, a little earlier. Every few minutes at first, and if there's
      // no path at any of them, more closely.
      const tries = [240, 120].flatMap((step) =>
        [...Array.from({ length: (90 * 240) / step }, (_, k) => k), ...Array.from({ length: (22 * 240) / step }, (_, k) => -1 - k)].map((k) => ({ t0: preferred + k * step, step })),
      );
      for (const { t0, step } of tries) {
        if (found) break;
        if (t0 < offBranch || t0 < TRIP_EARLIEST) continue;
        // Out of the depot: made up inside while nothing else is there.
        if (!free(yardUse, home.id, t0 - READY_BEFORE - 60, t0 + REFUGE.Down.out)) continue;
        const o = out(t0, formation);
        if (o.arrive < turned) continue;
        const down = legs(o.calls);
        if (!others.Down.every((x) => clear(down, x))) continue;
        for (let d = o.arrive + EXCHANGE_TIME; d <= o.arrive + EXCHANGE_TIME + TRIP_WAIT; d += step) {
          const b = back(d, taken);
          const up = legs(b);
          if (!others.Up.every((x) => clear(up, x))) continue;
          // Back into the depot: over the Down main between its trains, and the yard to itself a while.
          const home_ = b.at(-1)!.arrive!;
          const [x0, x1] = [home_ + moves.move, home_ + moves.move + moves.in];
          if (!downByDepot.every((x) => x + CROSSING_CLEAR <= x0 || x >= x1 + CROSSING_CLEAR)) continue;
          if (!free(yardUse, home.id, home_, home_ + DEPOT_STAND)) continue;
          if (!free(downMainUse, home.id, x0, x1, CROSSING_CLEAR)) continue;
          const id = `MT${railwayTime(t0).replace('.', '')}${i}`;
          found = {
            id,
            name: `${railwayTime(t0)} ${home.name} to ${m.name} and back`,
            kind: 'mineral',
            enters: { at: o.rearOf, time: t0 - READY_BEFORE, place: home.id },
            formation,
            calls: [
              ...o.calls,
              { place: works.id, name: works.name, at: roadOf(works, 'Road 1').at, arrive: o.arrive, depart: d, work: [{ type: 'exchange', points: m.exchange }] },
              ...b,
            ],
            lineSpeed: v,
            crew: 'ai',
            route: m.description,
          };
          use(yardUse, home.id, t0 - READY_BEFORE - 60, t0 + REFUGE.Down.out);
          use(yardUse, home.id, home_, home_ + DEPOT_STAND);
          use(downMainUse, home.id, x0, x1);
          others.Down.push(down);
          others.Up.push(up);
          offBranch = b[0]!.pass!;
          if (brings) turned = d + TURN_ROUND;
          n++;
          break;
        }
      }
      if (!found) continue;
      trains.push(found);
      if (!brings) continue;
      const { calls } = found;
      settle ??= (last) => void calls.push(depot.end(taking(last), calls.pop()!.arrive!));
      before = brings;
      run++;
    }
    if (before) settle?.(before);
  });
}

/** When the branch's goods would like to leave the depot, hours; and how much later they may, s. */
const BRANCH_GOODS_HOURS = [5.25, 12.75];
const BRANCH_GOODS_WITHIN = 4 * 3600;
/** The wagons on one: what a 4F takes over the hills. */
const BRANCH_GOODS_WAGONS = { least: 9, spread: 4 };
/** At the branch's yard between getting in and going home, s: the wagons shunted, the engine turned round and watered. */
const BRANCH_GOODS_SHUNT = 90 * 60;
/** Their wagons are numbered from here: not the other goods's. */
const BRANCH_GOODS_SETS = 300;
/** How far clear of anything on its road by the yard it is, moving between there and the yard, s. */
const BY_BRANCH_YARD = 3 * 60;

/**
 * The goods each branch has: from the depot to the yard at its town, and
 * back. Out, it sets back into the yard off the Down, its train's end; home,
 * it's made up there and goes over the crossover on to the Up, and into the
 * depot as the main's goods do. Each takes the first path that's clear of
 * the other trains on the main, at the junctions and on the branch; and it
 * doesn't run out without a path home.
 */
function planBranchGoods(network: Network, trains: TimetabledTrain[], yardUse: Uses, downMainUse: Uses): void {
  network.branches.forEach((branch, i) => {
    BRANCH_GOODS_HOURS.forEach((hour, k) => {
      const turn = branchGoods(network, trains, branch, hour * 3600, BRANCH_GOODS_SETS + 10 * i + 2 * k, yardUse, downMainUse);
      if (turn) trains.push(...turn);
    });
  });
}

function branchGoods(network: Network, trains: TimetabledTrain[], branch: NetworkBranch, preferred: GameTime, n: number, yardUse: Uses, downMainUse: Uses): TimetabledTrain[] | null {
  const depot = depotOf(network);
  const home = depot.place;
  const yard = network.places.find((p) => p.kind === 'yard' && p.branch === branch.name)!;
  const start = yardStart(network, yard, true, READY_BEFORE);
  const inYard = intoYard(network, yard);
  const end = network.places.find((p) => p.kind === 'terminus' && p.branch === branch.name)!;
  const junction = network.places.find((p) => p.kind === 'junction' && p.name === branch.junction)!;
  const main = network.places
    .filter((p) => (p.kind === 'station' || p.kind === 'yard') && !p.branch && p.chainage > home.chainage && p.chainage < junction.chainage)
    .sort((a, b) => a.chainage - b.chainage);
  const out = network.places.filter((p) => (p.kind === 'station' || p.kind === 'junction') && p.branch === branch.name).sort((a, b) => a.chainage - b.chainage);
  const v = SPEED.goods;
  const moves = { in: REFUGE.Down.move + REFUGE.Down.in, out: REFUGE.Up.out };
  const roadAt = (p: Place, line: 'Down' | 'Up') => roadOf(p, p.kind === 'yard' ? `${line} main` : p === junction ? (line === 'Down' ? 'Down main' : 'Branch Up') : p.kind === 'junction' ? `Branch ${line}` : `${line} platform`).at;
  /** Run by everything from one yard to the other: where it passes, and when it's there. */
  const run = (from: Place, to: Place, way: Place[], line: 'Down' | 'Up', t0: GameTime) => {
    const calls: Call[] = [];
    let t = t0;
    let c = from.chainage;
    way.forEach((p, i) => {
      t += runningTime(p.chainage - c, v, i === 0, false);
      c = p.chainage;
      calls.push({ place: p.id, name: p.name, at: roadAt(p, line), pass: minute(t), work: [] });
    });
    return { calls, arrive: minute(t + runningTime(to.chainage - c, v, false, true)) };
  };
  const wagons = BRANCH_GOODS_WAGONS.least + (n * 7 + network.seed) % BRANCH_GOODS_WAGONS.spread;
  const names = (time: GameTime, line: 'D' | 'U', from: Place, to: Place) => ({ id: `${line}L${railwayTime(time).replace('.', '')}`, name: `${railwayTime(time)} ${from.name} to ${to.name} goods` });
  const common = { kind: 'goods' as const, lineSpeed: v, crew: 'ai' as const, route: 'branch' };
  const loadsOut = goodsTrain(n, [{ place: yard.id, count: wagons, traffic: 'country' }]);
  const loadsHome = goodsTrain(n + 1, [{ place: home.id, count: wagons }], true);

  const goingOut = (t0: GameTime): TimetabledTrain => {
    const made = depot.start(loadsOut, t0);
    const { calls, arrive } = run(home, yard, [...main, junction, ...out], 'Down', t0);
    const disc = inYard.layout.sites.mainToYard;
    const at = network.track.move({ ...disc, dir: (-disc.dir) as 1 | -1 }, REFUGE_CLEAR + laidLength(loadsOut)).position;
    return {
      ...common,
      ...names(t0, 'D', home, yard),
      enters: { at: made.rearOf, time: t0 - READY_BEFORE, place: home.id },
      formation: loadsOut,
      calls: [made.call, ...calls, { place: yard.id, name: `${yard.name} (into the yard)`, at, arrive, work: [inYard.work(false)] }],
    };
  };
  const goingHome = (t0: GameTime): TimetabledTrain => {
    const made = start.start(loadsHome, t0);
    const { calls, arrive } = run(yard, home, [...out].reverse().concat(junction, [...main].reverse()), 'Up', t0);
    return {
      ...common,
      ...names(t0, 'U', yard, home),
      enters: { at: made.rearOf, time: t0 - READY_BEFORE, place: yard.id },
      formation: loadsHome,
      calls: [made.call, ...calls, depot.end(loadsHome, arrive)],
    };
  };

  // Every other train on each of the branch's roads and on the main short of the junction. One across the country runs
  // on the branch between its junction and the town: out to the main by the Up road, and from it by the Down.
  const x = network.crossCountry;
  const last = out.at(-1)!;
  const mainline = new Map(network.places.filter((p) => !p.branch && p.kind !== 'works').map((p) => [p.id, p.chainage]));
  const about = trains.map((t) => {
    const across = x !== undefined && t.route === x.description;
    const down = (t.id[0] === 'D') !== across;
    const by = timeAt({ ...t, calls: t.calls.filter((c) => c.place === last.id || c.place === end.id) }, new Map([last, end].map((p) => [p.id, p.chainage])), yard.chainage);
    return { t, across, down, by, atJunction: across ? null : timeAt(t, mainline, junction.chainage) };
  });
  const times = (line: 'Down' | 'Up') =>
    about.flatMap(({ t, across, down, by }) => {
      // A mineral trip's out on the one road and back on the other.
      if (t.kind === 'mineral') {
        const i = t.calls.findIndex((c) => c.work.some((w) => w.type === 'exchange'));
        const part = { ...t, calls: line === 'Down' ? t.calls.slice(0, i) : t.calls.slice(i + 1) };
        return [withRunBy(passing(part), part, network)];
      }
      if (down !== (line === 'Down')) return [];
      const at = across ? passing({ ...t, calls: t.calls.filter((c) => c.place === last.id || c.place === end.id) }) : withRunBy(passing(t), t, network);
      at.delete('east');
      if (by !== null) at.set(`${yard.id}<`, by).set(`${yard.id}>`, by);
      return [at];
    });
  const others = { Down: times('Down'), Up: times('Up') };
  /** Nothing by the yard on one of the branch's roads between two times. */
  const quiet = (down: boolean, from: number, to: number) => about.every((o) => o.by === null || o.down !== down || o.by <= from - BY_BRANCH_YARD || o.by >= to + BY_BRANCH_YARD);
  /** Nothing going the other way over a junction as it does: it's crossed on the level. */
  const crossing = (t: number, at: (o: (typeof about)[number]) => number | null) => about.every((o) => {
    const u = at(o);
    return u === null || Math.abs(u - t) >= HEADWAY;
  });
  const passes = (t: TimetabledTrain, p: Place) => t.calls.find((c) => c.place === p.id)!.pass!;
  const depotDown = about.map(({ t }) => (t.id[0] === 'U' ? null : timeAt(onMain(network, t), mainline, home.chainage))).filter((u): u is number => u !== null);

  for (let t0 = preferred; t0 <= preferred + BRANCH_GOODS_WITHIN; t0 += 120) {
    if (!free(yardUse, home.id, t0 - READY_BEFORE - 60, t0 + REFUGE.Down.out)) continue;
    const a = goingOut(t0);
    const there = a.calls.at(-1)!.arrive!;
    if (!free(yardUse, yard.id, there, there + BRANCH_GOODS_SHUNT)) continue;
    const mine = passing(a);
    mine.set(`${yard.id}<`, there + moves.in);
    if (!others.Down.every((o) => clear(mine, o)) || !quiet(true, there, there + moves.in)) continue;
    // Off the main, it crosses in front of nothing: the branch's Up trains cross it, coming on.
    if (!crossing(passes(a, junction), ({ t, down }) => (t.route === 'branch' && !down ? (t.calls.find((c) => c.place === junction.id)?.pass ?? null) : null))) continue;
    const from = there + moves.in + BRANCH_GOODS_SHUNT;
    for (let t1 = from; t1 <= from + BRANCH_GOODS_WITHIN; t1 += 120) {
      const b = goingHome(t1);
      const back = b.calls.at(-1)!.arrive!;
      const theirs = passing(b);
      if (!others.Up.every((o) => clear(theirs, o))) continue;
      // Out over the Down road to the crossover, then on to the Up.
      if (!quiet(true, t1 - moves.out, t1) || !quiet(false, t1 - 60, t1 + 60)) continue;
      // On to the main over its Down line; and by the junction where the trains across the country come in over the Up.
      if (!crossing(passes(b, junction), (o) => (o.t.kind !== 'mineral' && o.t.id[0] === 'D' ? o.atJunction : null))) continue;
      if (x && !crossing(passes(b, last), (o) => (o.across && o.down ? (o.t.calls.find((c) => c.place === last.id)?.pass ?? null) : null))) continue;
      // Into the depot: over the Down main between its trains, and the yard to itself a while.
      const [x0, x1] = [back + REFUGE.Up.move, back + REFUGE.Up.move + REFUGE.Up.in];
      if (!depotDown.every((u) => u + CROSSING_CLEAR <= x0 || u >= x1 + CROSSING_CLEAR)) continue;
      if (!free(yardUse, home.id, back, back + DEPOT_STAND) || !free(downMainUse, home.id, x0, x1, CROSSING_CLEAR)) continue;
      use(yardUse, home.id, t0 - READY_BEFORE - 60, t0 + REFUGE.Down.out);
      use(yardUse, home.id, back, back + DEPOT_STAND);
      use(downMainUse, home.id, x0, x1);
      use(yardUse, yard.id, there, t1 + moves.out);
      return [a, b];
    }
  }
  return null;
}

/** When the trains across the country would like to leave the branch's town, and the east end, hours. */
const CROSS_COUNTRY_HOURS = { Down: [7, 10, 13, 16, 19], Up: [8, 11, 14, 17, 20] };
/** Their trains are numbered from here: not the same stock as the other stopping trains'. */
const CROSS_COUNTRY_SETS = 500;
/** They run within this of it, s. */
const CROSS_COUNTRY_WITHIN = 2 * 3600;

/**
 * The trains across the country: from the branch's town over the line to
 * the main by the last town and off the east end, and back; calling
 * everywhere. Each takes the first path clear of the other trains: on the
 * branch between its town and the junction, over both junctions'
 * crossings, and on the main beyond.
 */
function crossCountryTrains(network: Network, trains: TimetabledTrain[], formation: (i: number) => ConsistItem[]): TimetabledTrain[] {
  const x = network.crossCountry;
  if (!x) return [];
  const branch = network.branches[0]!;
  const end = network.places.find((p) => p.kind === 'terminus' && p.branch === branch.name)!;
  const off = network.places.find((p) => p.name === x.junctions.branch)!;
  const on = network.places.find((p) => p.name === x.junctions.main)!;
  const villages = network.places.filter((p) => p.kind === 'station' && p.branch === x.name);
  const town = network.places.filter((p) => p.kind === 'station' && !p.branch && p.chainage > on.chainage).sort((a, b) => a.chainage - b.chainage);
  // Every place on the way, eastward, and how far along it is, m. (The line's own length is between the junctions' curves.)
  const turnouts = villages.length ? villages[0]!.chainage - off.chainage - x.stations[0]!.from : 0;
  const length = x.length + 2 * turnouts;
  const way = [
    { p: end, at: off.chainage - end.chainage, stop: true },
    { p: off, at: 0, stop: false },
    ...villages.map((p) => ({ p, at: p.chainage - off.chainage, stop: true })),
    { p: on, at: length, stop: false },
    ...town.map((p) => ({ p, at: length + p.chainage - on.chainage, stop: true })),
  ];
  const last = length + network.length - on.chainage;
  const v = SPEED.stopping;
  const train = (line: 'Down' | 'Up', time: GameTime): TimetabledTrain => {
    const down = line === 'Down';
    const road = (p: Place) =>
      roadOf(p, p === off ? (down ? 'Branch Up' : 'Up line') : p === on ? (down ? 'Down line' : 'Up main') : p === end ? (down ? 'Up platform' : 'Down platform') : `${line} platform`).at;
    const calls: Call[] = [];
    let t = time;
    let from = down ? way[0]!.at : last;
    let stopped = down;
    (down ? way : [...way].reverse()).forEach(({ p, at, stop }, i, all) => {
      const call = { place: p.id, name: p.name, at: road(p), work: [] as Call['work'] };
      if (down && i === 0) {
        calls.push({ ...call, depart: time });
        return;
      }
      t += runningTime(at - from, v, stopped, stop);
      from = at;
      stopped = stop;
      if (!stop) {
        calls.push({ ...call, pass: minute(t) });
        return;
      }
      const arrive = minute(t);
      t = arrive + DWELL.stopping;
      if (i === all.length - 1) calls.push({ ...call, arrive });
      else calls.push({ ...call, arrive, depart: t, work: [{ type: 'passengers' }] });
    });
    const to = calls.at(-1)!.name;
    return {
      id: `${line[0]}X${railwayTime(time).replace('.', '')}`,
      name: `${railwayTime(time)} ${down ? end.name : 'the east'} to ${to}`,
      kind: 'stopping',
      enters: down ? { at: branch.start, time: time - READY_BEFORE, place: end.id } : { at: network.starts.up, time },
      formation: [],
      calls,
      lineSpeed: v,
      crew: 'ai',
      route: x.description,
    };
  };

  const chainage = new Map(network.places.filter((p) => !p.branch).map((p) => [p.id, p.chainage]));
  const here = `${on.id}>`;
  const about = trains.map((t) => {
    const byBranch = t.route === 'branch';
    const at = passing(t);
    // (The main's trains aren't timed at the junction: between the stations either side.)
    const by = byBranch ? null : timeAt(t, chainage, on.chainage);
    if (by !== null) at.set(here, by);
    return { t, byBranch, down: t.id[0] === 'D', at };
  });
  const starts = trains.filter((t) => t.enters.place === end.id).map((t) => t.calls[0]!.depart!);
  const ends = trains.filter((t) => t.calls.at(-1)!.place === end.id).map((t) => t.calls.at(-1)!.arrive!);
  const apart = (times: number[], time: number, by: number) => times.every((o) => Math.abs(o - time) >= by);
  const out: TimetabledTrain[] = [];
  for (const line of ['Down', 'Up'] as const) {
    for (const hour of CROSS_COUNTRY_HOURS[line]) {
      for (let time = hour * 3600; time <= hour * 3600 + CROSS_COUNTRY_WITHIN; time += 60) {
        const t = train(line, time);
        const mine = passing(t);
        const down = line === 'Down';
        // On the same rails: on the main those going its way; on the branch, going out to the main by it is coming home to the city's.
        if (!about.every((o) => (o.byBranch ? o.down === down : o.down !== down) || clear(mine, o.at))) continue;
        if (down ? !apart(starts, time, FISH_APART) : !apart(ends, t.calls.at(-1)!.arrive!, FISH_APART)) continue;
        // Coming off, it crosses the main's Down line, and the branch's trains from its town.
        const crossed = (key: string, others: typeof about) => apart(others.flatMap((o) => o.at.get(key) ?? []), mine.get(key)!, HEADWAY);
        if (!down && !(crossed(here, about.filter((o) => !o.byBranch && o.down)) && crossed(`${off.id}>`, about.filter((o) => o.byBranch && !o.down)))) continue;
        out.push({ ...t, formation: formation(out.length) });
        break;
      }
    }
  }
  return out;
}

/** A train as the main line sees it: one across the country, from where it joins it or as far as where it leaves it. */
function onMain(network: Network, t: TimetabledTrain): TimetabledTrain {
  const x = network.crossCountry;
  if (!x || t.route !== x.description) return t;
  const i = t.calls.findIndex((c) => c.name === x.junctions.main);
  return { ...t, calls: t.id[0] === 'D' ? t.calls.slice(i) : t.calls.slice(0, i + 1) };
}

/** Where a train is at each place it calls at or passes, and at the east end if it comes on there, s. */
function passing(t: TimetabledTrain): Map<string, number> {
  const out = new Map<string, number>();
  if (!t.enters.place) out.set('east', t.enters.time);
  for (const c of t.calls) {
    // At a call, the whole time it stands there.
    if (c.arrive !== undefined) out.set(`${c.place}>`, c.arrive);
    if (c.depart !== undefined) out.set(`${c.place}<`, c.depart);
    if (c.pass !== undefined) {
      out.set(`${c.place}>`, c.pass);
      out.set(`${c.place}<`, c.pass);
    }
  }
  return out;
}

/**
 * A train's passing times with the yards and junctions it runs by added,
 * between the places it's timed at: a goods stands on the main at a yard,
 * and has to be inside before the next train comes by there, not at the
 * next station; and a mineral trip comes off its branch at a junction.
 */
function withRunBy(times: Map<string, number>, t: TimetabledTrain, network: Network): Map<string, number> {
  // Along the main line: not the branches and works, whose chainages are measured up their own lines.
  const chainage = new Map(network.places.filter((p) => !p.branch && p.kind !== 'works').map((p) => [p.id, p.chainage]));
  for (const y of network.places) {
    if ((y.kind !== 'yard' && y.kind !== 'junction') || y.branch || times.has(`${y.id}>`) || times.has(`${y.id}<`)) continue;
    const at = timeAt(t, chainage, y.chainage);
    if (at === null) continue;
    times.set(`${y.id}|>`, at);
    times.set(`${y.id}|<`, at);
  }
  return times;
}

/** The key of a place a train runs by without being timed there (`withRunBy`), for its key as `passing` gives it. */
function runBy(place: string): string {
  let key = RUN_BY.get(place);
  if (key === undefined) RUN_BY.set(place, (key = `${place.slice(0, -1)}|${place.slice(-1)}`));
  return key;
}
const RUN_BY = new Map<string, string>();

/**
 * Two trains on the same line (by their passing times) keep their order at
 * every place they both reach, a headway apart. Where the second only runs
 * by a junction the first joins or leaves the line at, or a yard the first, a goods, calls at, it may find the goods still there
 * and be held by it, for up to `held` s (less than none: it must be gone by that much).
 */
function clear(pa: Map<string, number>, pb: Map<string, number>, held = -BY_YARD): boolean {
  let order = 0;
  for (const [place, ta] of pa) {
    const timed = pb.get(place);
    const tb = timed ?? pb.get(runBy(place));
    if (tb === undefined) continue;
    const d = ta - tb;
    if (timed === undefined) {
      // The goods ahead: in off the main, or not long after. Behind: not there till the other's gone by.
      if (order === 0 && Math.abs(d) >= BY_YARD) order = Math.sign(d);
      else if (!(order < 0 ? d <= held : order > 0 && d >= BY_YARD)) return false;
      continue;
    }
    if (Math.abs(d) < HEADWAY) return false;
    const s = Math.sign(d);
    if (order === 0) order = s;
    else if (s !== order) return false;
  }
  return true;
}

/** The places the wagons out of sight are for, and whose they are. */
export function stockPlaces(network: Network): StockPlaces {
  return {
    depot: depotOf(network).place.id,
    ...(network.docks ? { docks: network.places.find((p) => p.kind === 'docks')!.id } : {}),
    pits: network.minerals.filter((m) => m.kind === 'colliery' || m.kind === 'quarry').map((m) => m.name.split(' ')[0]!),
  };
}
