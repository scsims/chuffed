import { expressTrain, MPH, parcelsTrain, railwayTime, stoppingTrain, type Call, type ConsistItem, type GameTime, type TimetabledTrain, type TrainKind } from '../sim';
import type { Network } from './network';
import { roadOf, type Place } from './places';

/**
 * The day's working timetable for the line: stopping trains each way every
 * twenty minutes, an express each way every hour, and a few parcels trains,
 * from early morning to late evening. Times are worked out from the
 * distances between places and how fast each kind of train runs, with a
 * little recovery time, and rounded to the minute as the railway did.
 *
 * Down trains start from the terminus; Up trains come on from the east, as
 * if from the rest of the railway, and run in to the terminus.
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
  const terminus = network.places.find((p) => p.kind === 'terminus')!;
  const stations = network.places.filter((p) => p.kind === 'station');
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
  const add = (kind: 'stopping' | 'express' | 'parcels', line: 'Down' | 'Up', time: GameTime, formation: ConsistItem[], stops: (p: Place) => boolean) => {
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
        calls.push({ place: p.id, name: p.name, pass: minute(t), work: [] });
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
    trains.push({
      id: `${line[0]}${kind[0]!.toUpperCase()}${railwayTime(time).replace('.', '')}`,
      name: `${railwayTime(time)} ${origin} to ${end}${what}`,
      kind,
      enters: line === 'Down' ? { at: network.starts.down, time: time - READY_BEFORE, place: terminus.id } : { at: network.starts.up, time },
      formation,
      calls,
      lineSpeed: v,
      crew: 'ai',
    });
  };

  const all = () => true;
  const parcelsAt = new Set(stations.filter((_, i) => i % 2 === 0).map((p) => p.id));
  for (let h = from; h <= to; h++) {
    for (const m of [0, 20, 40]) add('stopping', 'Down', h * 3600 + m * 60, stoppingTrain(nth('stopping')), all);
    for (const m of [10, 30, 50]) add('stopping', 'Up', h * 3600 + m * 60, stoppingTrain(nth('stopping')), all);
    if (h >= 7 && h <= 21) {
      add('express', 'Down', h * 3600 + 50 * 60, expressTrain(nth('express')), () => false);
      add('express', 'Up', h * 3600 + 20 * 60, expressTrain(nth('express')), () => false);
    }
    if (h % 4 === 2) {
      add('parcels', 'Down', h * 3600 + 5 * 60, parcelsTrain(nth('parcels')), (p) => parcelsAt.has(p.id));
      add('parcels', 'Up', h * 3600 + 35 * 60, parcelsTrain(nth('parcels')), (p) => parcelsAt.has(p.id));
    }
  }
  return trains.sort((a, b) => a.enters.time - b.enters.time);
}
