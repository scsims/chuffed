import { expressTrain, goodsTrain, MPH, parcelsTrain, railwayTime, stoppingTrain, type Call, type ConsistItem, type GameTime, type TimetabledTrain, type TrainKind } from '../sim';
import { planDiagrams, type Diagram } from './diagrams';
import { mulberry32 } from './random';
import type { Network } from './network';
import { roadOf, type Place } from './places';

/**
 * The day's working timetable for the line, generated from the network's
 * seed: a pattern of stopping trains each way every half hour or every hour
 * (half-hourly in the peaks), expresses through the day (hourly, or only in
 * the peaks and every other hour between), parcels trains early and late,
 * and pick-up goods calling at the yards, each put in a path between the
 * passenger trains where it neither holds one up nor is caught. There are no
 * loops to pass in, so each express is put in behind a stopping train far
 * enough that it doesn't catch it before the end of the line. Times are worked out from the
 * distances between places and how fast each kind of train runs, with a
 * little recovery time, and rounded to the minute as the railway did.
 *
 * Down trains start from the terminus; Up trains come on from the east, as
 * if from the rest of the railway, and run in to the terminus.
 *
 * Each branch has a train each way every hour: down the main from the
 * terminus, calling at the stations short of the junction, and out along
 * the branch to its terminus; and back, from the branch terminus to the
 * main's.
 */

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
}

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
  return { stoppers, down, up, express, goods };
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
}

type Kind = 'stopping' | 'express' | 'parcels' | 'goods';
const SPEED: Record<Kind, number> = { stopping: 45 * MPH, express: 60 * MPH, parcels: 40 * MPH, goods: 25 * MPH };
/** Booked dwell at a station, s (at parcels stations, the time to load the vans; at a yard, to put off the goods's wagons). */
const DWELL: Record<Kind, number> = { stopping: 60, express: 60, parcels: 180, goods: 8 * 60 };
/** Trains on the same line keep at least this far apart at every place, s. */
const HEADWAY = 4 * 60;
/** Goods on the same line start at least this far apart, s. */
const GOODS_APART = 40 * 60;
/** Before departure, when a train starting at the terminus is put in the platform, s. */
const READY_BEFORE = 4 * 60;
/** Allowance per run between stops for starting and stopping, and recovery on top, as fractions and seconds. */
const ACCEL = 0.25;
const DECEL = 0.45;
const RECOVERY = 0.12;

const minute = (t: number) => Math.ceil(t / 60 - 1e-9) * 60;

/** Running time between two places `d` metres apart at `v`, starting and stopping as asked. */
function runningTime(d: number, v: number, start: boolean, stop: boolean): number {
  const t = Math.abs(d) / v + (start ? v / (2 * ACCEL) : 0) + (stop ? v / (2 * DECEL) : 0);
  return t * (1 + RECOVERY);
}

/** The day's trains, worked by their diagrams' engines. */
export function dayTimetable(network: Network, options: DayOptions = {}): TimetabledTrain[] {
  return workingDay(network, options).trains;
}

export function workingDay(network: Network, options: DayOptions = {}): WorkingDay {
  const from = options.from ?? 5;
  const to = options.to ?? 23;
  const pattern = planPattern(network.seed);
  const terminus = network.places.find((p) => p.kind === 'terminus' && !p.branch)!;
  const stations = network.places.filter((p) => p.kind === 'station' && !p.branch);
  const yards = network.places.filter((p) => p.kind === 'yard');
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
  const add = (kind: Kind, line: 'Down' | 'Up', time: GameTime, formation: ConsistItem[], stops: (p: Place) => boolean, keep = true): TimetabledTrain => {
    const v = SPEED[kind];
    const dwell = DWELL[kind];
    const calls: Call[] = [];
    let t = time;
    let c: number;
    let stopped: boolean;
    if (line === 'Down') {
      calls.push({ place: terminus.id, name: terminus.name, at: roadOf(terminus, 'Down platform').at, depart: time, work: [] });
      c = terminus.chainage;
      stopped = true;
    } else {
      c = network.length;
      stopped = false;
    }
    // A goods runs by the stations and calls at the yards; passenger trains don't look at the yards.
    const along = kind === 'goods' ? [...stations, ...yards].sort((a, b) => a.chainage - b.chainage) : stations;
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
          kind === 'goods' ? [{ type: 'detach', vehicles: 'front', count: here, road: 'Road 1' }] : [kind === 'parcels' ? { type: 'parcels', minutes: dwell / 60 } : { type: 'passengers' }];
        calls.push({ place: p.id, name: p.name, at: roadOf(p, road).at, arrive, depart: t, work });
      } else {
        calls.push({ place: p.id, name: p.name, at: roadOf(p, road).at, pass: minute(t), work: [] });
      }
    }
    if (line === 'Up') {
      t += runningTime(terminus.chainage - c, v, stopped, true);
      calls.push({ place: terminus.id, name: terminus.name, at: roadOf(terminus, 'Up platform').at, arrive: minute(t), work: [] });
    } else {
      // The last station it stops at is where it's going; it runs on off the line after.
      const last = [...calls].reverse().find((x) => x.arrive !== undefined);
      if (last) delete last.depart;
    }
    const end = line === 'Down' ? [...calls].reverse().find((x) => x.arrive !== undefined)?.name ?? 'the east' : terminus.name;
    const origin = line === 'Down' ? terminus.name : 'the east';
    const what = kind === 'stopping' ? '' : ` ${kind}`;
    const train: TimetabledTrain = {
      id: `${line[0]}${kind[0]!.toUpperCase()}${railwayTime(time).replace('.', '')}`,
      name: `${railwayTime(time)} ${origin} to ${end}${what}`,
      kind,
      enters: line === 'Down' ? { at: network.starts.down, time: time - READY_BEFORE, place: terminus.id } : { at: network.starts.up, time },
      formation,
      calls,
      lineSpeed: v,
      crew: 'ai',
      // A goods calling at the yards: the yard signalmen give its engine the road back to it.
      ...(kind === 'goods' ? { route: 'main:pick-up' } : {}),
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
    const e = times(add('express', line, 0, [], none, false));
    let gap = 0;
    for (const [place, at] of s) gap = Math.max(gap, at - (e.get(place) ?? at));
    return Math.min(26, Math.max(4, Math.ceil(gap / 60) + 3));
  };
  const downExpress = behind('Down');
  const upExpress = behind('Up');
  const { down, up } = pattern;
  for (let h = from; h <= to; h++) {
    const half = pattern.stoppers === 30 || PEAK(h);
    for (const m of half ? [0, 30] : [0]) add('stopping', 'Down', h * 3600 + (down + m) * 60, stoppingTrain(nth('stopping')), all);
    for (const m of half ? [0, 30] : [0]) add('stopping', 'Up', h * 3600 + (up + m) * 60, stoppingTrain(nth('stopping')), all);
    if (h >= 7 && h <= 21) {
      if (pattern.express === 'hourly' || PEAK(h) || h % 2 === 0) {
        add('express', 'Down', h * 3600 + (down + downExpress) * 60, expressTrain(nth('express')), none);
        add('express', 'Up', h * 3600 + (up + upExpress) * 60, expressTrain(nth('express')), none);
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
    const v = SPEED.stopping;
    const passengers: Call['work'] = [{ type: 'passengers' }];
    /** Calls along a way: where it starts, places it stops at, where it passes the junction, where it ends. */
    const run = (time: GameTime, way: Array<{ p: Place; road: string; pass?: boolean }>): Call[] => {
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
    for (let h = Math.max(from, 6); h <= Math.min(to, 21); h++) {
      // Behind the half-past stopper, and clear of the hour's express.
      const down = h * 3600 + (pattern.down + 35) * 60;
      const up = h * 3600 + (pattern.up + 30) * 60;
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
            { p: end, road: 'Up platform' },
            { p: junction, road: 'Branch Up', pass: true },
            ...[...short].reverse().map((p) => ({ p, road: 'Up platform' })),
            { p: terminus, road: 'Up platform' },
          ]),
          lineSpeed: v,
          crew: 'ai',
          route: 'branch',
        },
      );
    }
  }
  // The goods, each in the first path at or after the time it would like that's clear of every other train.
  const lineOf = (t: TimetabledTrain) => (t.id[0] === 'D' ? 'Down' : 'Up');
  pattern.goods.forEach((hour, i) => {
    for (const line of ['Down', 'Up'] as const) {
      const n = nth('goods');
      // A Down goods starts beyond the first yard, beside the terminus (it's the home yard, where its train was made up).
      const calls = line === 'Down' ? yards.slice(1) : [...yards].reverse();
      // Two to four wagons for each yard; the drops in the order it calls.
      const drops = calls.map((p, k) => ({ place: p.id, count: 2 + ((n * 5 + k * 3 + i) % 3) }));
      const formation = goodsTrain(n, drops);
      const preferred = hour * 3600 + (line === 'Down' ? down : up) * 60;
      const others = trains.filter((t) => lineOf(t) === line).map(passing);
      if (line === 'Down') {
        // A Down goods can wait in a yard on the way while faster trains go by.
        const g = pathDownGoods(network, add('goods', line, 0, formation, (p) => calls.includes(p), false), others, preferred, trains.filter((t) => t.kind === 'goods' && lineOf(t) === line).map((t) => t.enters.time));
        if (g) trains.push(g);
        continue;
      }
      const goods = trains.filter((t) => t.kind === 'goods' && lineOf(t) === line).map((t) => t.enters.time);
      // The run, once: its times shift with the time it starts.
      const shape = passing(add('goods', line, 0, formation, (p) => calls.includes(p), false));
      // Through the rest of the day, then from the small hours back up to the time it wanted.
      for (let k = 0; k < 24 * 30; k++) {
        const time = (preferred + k * 120) % (24 * 3600);
        if (time < 3 * 3600) continue;
        // Goods a fair way apart, so the yards aren't all called on at once.
        if (goods.some((g) => Math.abs(g - time) < GOODS_APART)) continue;
        const at = new Map([...shape].map(([p, x]) => [p, x + time]));
        if (others.every((o) => clear(at, o))) {
          const g = add('goods', line, time, formation, (p) => calls.includes(p), false);
          trains.push(g);
          break;
        }
      }
    }
  });
  trains.sort((a, b) => a.enters.time - b.enters.time);
  const diagrams = planDiagrams(trains, network);
  return { pattern, trains, diagrams };
}

/** A refuge's moves, s: on from where it puts off wagons to beyond the yard's points; setting back inside; whistling and coming out. */
const REFUGE = { move: 2 * 60, setBack: 5 * 60, out: 3 * 60, longest: 100 * 60 };
/** The rear of a goods stands this far beyond the disc it sets back by, m. */
const REFUGE_CLEAR = 15;

/** A point on a goods's run: its key as `passing` gives it, booked time from the start, and how many yards it has left behind. */
interface RunPoint {
  key: string;
  t: number;
  after: number;
  /** At a yard: which (in order), and the edge of its stay. */
  yard?: number;
}

/**
 * A Down goods's path, from the time it would like: the first start time
 * from which it can run, waiting in a yard on the way where a faster train
 * would otherwise catch it. Each stretch between refuges keeps clear of
 * every other train; at a refuge it's inside, off the main, by the time a
 * train behind comes by, and comes out after.
 */
function pathDownGoods(network: Network, base: TimetabledTrain, others: Array<Map<string, number>>, preferred: GameTime, goodsTimes: GameTime[]): TimetabledTrain | null {
  // The run's points, at its times from a start at 0.
  const points: RunPoint[] = [];
  const yardIds: string[] = [];
  let yards = 0;
  base.calls.forEach((c, i) => {
    if (c.pass !== undefined) {
      points.push({ key: c.place, t: c.pass, after: yards });
    } else if (i === 0) {
      points.push({ key: `${c.place}<`, t: c.depart!, after: 0 });
    } else {
      yardIds.push(c.place);
      points.push({ key: `${c.place}>`, t: c.arrive!, after: yards, yard: yards });
      points.push({ key: `${c.place}<`, t: c.depart ?? c.arrive! + DWELL.goods, after: yards + 1, yard: yards });
      yards++;
    }
  });

  /** The stretches between refuges, as `passing` maps, for a start at `t0` and refuge departures; points up to `upto` yards on. */
  const legs = (t0: number, refuges: Array<number | undefined>, upto: number) => {
    const out = [new Map<string, number>()];
    const ready: number[] = [];
    let shift = t0;
    for (const p of points) {
      if (p.after > upto) break;
      const leg = out.at(-1)!;
      if (p.yard !== undefined && p.key.endsWith('<')) {
        const leave = p.t + shift;
        ready[p.yard] = leave + REFUGE.move + REFUGE.setBack + REFUGE.out;
        const d = refuges[p.yard];
        if (d !== undefined) {
          // Inside: the main is clear behind it from then. Then out, on a new stretch.
          leg.set(p.key, leave + REFUGE.move + REFUGE.setBack);
          shift = d - p.t;
          out.push(new Map([[p.key, d]]));
          continue;
        }
        leg.set(p.key, leave);
      } else if (p.yard !== undefined) {
        leg.set(p.key, p.t + shift);
      } else if (p.key.endsWith('<')) {
        leg.set(p.key, p.t + shift);
      } else {
        leg.set(`${p.key}>`, p.t + shift);
        leg.set(`${p.key}<`, p.t + shift);
      }
    }
    return { legs: out, ready };
  };
  const ok = (t0: number, refuges: Array<number | undefined>, upto: number) => legs(t0, refuges, upto).legs.every((leg) => others.every((o) => clear(leg, o)));

  for (let k = 0; k < 24 * 30; k++) {
    const t0 = (preferred + k * 120) % (24 * 3600);
    if (t0 < 3 * 3600) continue;
    if (goodsTimes.some((g) => Math.abs(g - t0) < GOODS_APART)) continue;
    const refuges: Array<number | undefined> = [];
    let failed = false;
    for (let upto = 0; upto <= yards && !failed; upto++) {
      if (ok(t0, refuges, upto)) continue;
      // Caught on the way to the next yard: wait in the last one, as long as need be.
      const j = upto - 1;
      // Not in the last yard: it's done there, and runs on off the line.
      if (j < 0 || j === yards - 1) {
        failed = true;
        break;
      }
      const from = refuges[j] !== undefined ? refuges[j]! + 60 : legs(t0, refuges, upto).ready[j]!;
      failed = true;
      for (let d = from; d <= from + REFUGE.longest; d += 60) {
        refuges[j] = d;
        if (ok(t0, refuges, upto)) {
          failed = false;
          break;
        }
      }
    }
    if (!failed) return withRefuges(network, base, t0, yardIds, refuges);
  }
  return null;
}

/** The goods's calls at a start of `t0`, with its refuges: after putting off its wagons at a yard, into it until the time it leaves. */
function withRefuges(network: Network, base: TimetabledTrain, t0: number, yardIds: string[], refuges: Array<number | undefined>): TimetabledTrain {
  const length = base.formation.reduce((s, c) => s + c.spec.lengthOverBuffers, 0);
  let shift = t0;
  const calls: Call[] = [];
  const at = (x: number | undefined) => (x === undefined ? undefined : x + shift);
  for (const c of base.calls) {
    const k = c.arrive !== undefined && c.depart !== undefined ? yardIds.indexOf(c.place) : -1;
    const moved: Call = { ...c };
    for (const f of ['arrive', 'depart', 'pass'] as const) if (c[f] !== undefined) moved[f] = at(c[f]);
    calls.push(moved);
    const d = k >= 0 ? refuges[k] : undefined;
    if (d === undefined) continue;
    const yard = network.yards.find((y) => `${y.name} Sidings` === c.name)!.layout;
    const disc = yard.sites.mainToYard;
    calls.push({
      place: c.place,
      name: `${c.name} (into the yard)`,
      // Beyond the yard's points, its rear clear of the disc.
      at: network.track.move({ ...disc, dir: (-disc.dir) as 1 | -1 }, REFUGE_CLEAR + length).position,
      arrive: moved.depart! + REFUGE.move,
      depart: d,
      work: [{ type: 'refuge', disc, exit: yard.sites.yardExit, headshunt: yard.headshunt, points: yard.junction.points.replace(/P5$/, 'P0') }],
    });
    shift = d - c.depart!;
  }
  const time = calls[0]!.depart!;
  return {
    ...base,
    id: `DG${railwayTime(time).replace('.', '')}`,
    name: base.name.replace(/^\d+\.\d+/, railwayTime(time)),
    enters: { ...base.enters, time: time - READY_BEFORE },
    calls,
  };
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

/** Two trains on the same line (by their passing times) keep their order at every place they both reach, a headway apart. */
function clear(pa: Map<string, number>, pb: Map<string, number>): boolean {
  let order = 0;
  for (const [place, ta] of pa) {
    const tb = pb.get(place);
    if (tb === undefined) continue;
    const d = ta - tb;
    if (Math.abs(d) < HEADWAY) return false;
    const s = Math.sign(d);
    if (order === 0) order = s;
    else if (s !== order) return false;
  }
  return true;
}
