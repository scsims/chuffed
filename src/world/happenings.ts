import type { TimetabledTrain } from '../sim';
import { mulberry32 } from './random';
import type { GameDate } from './calendar';
import type { DayWeather } from './weather';

/**
 * How the day turns out, as against how it was booked: which of the trains
 * coming on from the rest of the railway are running late, and by how much.
 * The same for a seed and a date every time. Most days it's a few, a few
 * minutes down; some days there's been trouble up the line, and it's more;
 * and in fog it's half of them. Trains starting out on the line here get
 * away when they're booked, if their engines are back for them.
 */

/** No train's later on than this, s: well inside what the timetable gives up after. */
export const LATEST = 14 * 60;
/** Passenger trains and parcels: the goods have hours in hand, and wait in yards till it's their time. */
const KINDS = new Set<TimetabledTrain['kind']>(['express', 'stopping', 'parcels']);

export function asItTurnsOut(day: TimetabledTrain[], date: GameDate, seed: number, weather: DayWeather): TimetabledTrain[] {
  const rng = mulberry32((seed ^ (date.month * 131 + date.day * 7919) ^ 0x1a7e) >>> 0);
  const trouble = rng() < 0.25;
  return day.map((t) => {
    // (Drawn for every train, so one going or coming doesn't change the rest.)
    const [chance, how] = [rng(), rng()];
    if (t.enters.place || !KINDS.has(t.kind)) return t;
    const fog = weather.at(t.enters.time / 3600).fog;
    const likely = Math.max(trouble ? 0.35 : 0.14, fog > 0.3 ? 0.5 : 0);
    if (chance >= likely) return t;
    const most = trouble || fog > 0.3 ? LATEST : 7 * 60;
    // More of them a little late than very.
    return { ...t, late: Math.round((2 * 60 + (most - 2 * 60) * how * how) / 30) * 30 };
  });
}
