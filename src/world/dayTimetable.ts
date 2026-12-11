import { expressTrain, MPH, parcelsTrain, railwayTime, stoppingTrain, type Call, type ConsistItem, type GameTime, type TimetabledTrain, type TrainKind } from '../sim';
import type { Network } from './network';
import { roadOf, type Place } from './places';

/**
 * The day's working timetable for the line: stopping trains each way every
 * half hour, an express each way every hour through the day, and parcels
 * trains early and late, from early morning to late evening. There are no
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

export interface DayOptions {
  /** First and last hours trains start in. */
  from?: number;
  to?: number;
}

const SPEED: Record<'stopping' | 'express' | 'parcels', number> = { stopping: 45 * MPH, express: 60 * MPH, parcels: 40 * MPH };
/** Booked dwell at a station, s (and at parcels stations, the time to load the vans). */
const DWELL = { stopping: 60, parcels: 180 };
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

export function dayTimetable(network: Network, options: DayOptions = {}): TimetabledTrain[] {
  const from = options.from ?? 5;
  const to = options.to ?? 23;
  const terminus = network.places.find((p) => p.kind === 'terminus' && !p.branch)!;
  const stations = network.places.filter((p) => p.kind === 'station' && !p.branch);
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
  const add = (kind: 'stopping' | 'express' | 'parcels', line: 'Down' | 'Up', time: GameTime, formation: ConsistItem[], stops: (p: Place) => boolean, keep = true): TimetabledTrain => {
    const v = SPEED[kind];
    const dwell = kind === 'parcels' ? DWELL.parcels : DWELL.stopping;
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
    const route = line === 'Down' ? stations : [...stations].reverse();
    for (const p of route) {
      const stop = stops(p);
      t += runningTime(p.chainage - c, v, stopped, stop);
      c = p.chainage;
      stopped = stop;
      if (stop) {
        const arrive = minute(t);
        t = arrive + dwell;
        calls.push({ place: p.id, name: p.name, at: roadOf(p, `${line} platform`).at, arrive, depart: t, work: [kind === 'parcels' ? { type: 'parcels', minutes: dwell / 60 } : { type: 'passengers' }] });
      } else {
        calls.push({ place: p.id, name: p.name, at: roadOf(p, `${line} platform`).at, pass: minute(t), work: [] });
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
  for (let h = from; h <= to; h++) {
    for (const m of [0, 30]) add('stopping', 'Down', h * 3600 + m * 60, stoppingTrain(nth('stopping')), all);
    for (const m of [15, 45]) add('stopping', 'Up', h * 3600 + m * 60, stoppingTrain(nth('stopping')), all);
    if (h >= 7 && h <= 21) {
      add('express', 'Down', h * 3600 + downExpress * 60, expressTrain(nth('express')), none);
      add('express', 'Up', h * 3600 + (15 + upExpress) * 60, expressTrain(nth('express')), none);
    } else if (h % 2 === 0) {
      // The parcels at night, out of the expresses' way.
      add('parcels', 'Down', h * 3600 + 10 * 60, parcelsTrain(nth('parcels')), (p) => parcelsAt.has(p.id));
      add('parcels', 'Up', h * 3600 + 25 * 60, parcelsTrain(nth('parcels')), (p) => parcelsAt.has(p.id));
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
      const down = h * 3600 + 35 * 60;
      const up = h * 3600 + 45 * 60;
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
  return trains.sort((a, b) => a.enters.time - b.enters.time);
}
