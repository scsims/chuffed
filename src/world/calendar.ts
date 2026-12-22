import { mulberry32 } from './random';
import { isCoast, type RegionKind } from './regions';
import type { DayKind } from './weather';

/**
 * The day's date, in the year the game's set in: chosen, or left to the
 * seed. By the sea it tells how busy the line is, and what the farms are
 * sending away.
 */
export const YEAR = 1934;

export interface GameDate {
  /** 1 to 12. */
  month: number;
  day: number;
  /** 0 on Sunday to 6 on Saturday. */
  weekday: number;
  /** The weather asked for, where the day's own is something else. */
  sky?: DayKind;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY = 24 * 3600 * 1000;

const fromTime = (t: number): GameDate => {
  const d = new Date(t);
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
};

/** The date of a month and day of the year, if there is one. */
export function dateOn(month: number, day: number): GameDate | null {
  const d = fromTime(Date.UTC(YEAR, month - 1, day));
  return d.month === month && d.day === day ? d : null;
}

const two = (n: number) => String(n).padStart(2, '0');
/** '1934-08-04', as an address or a date field has it. */
export const dateText = ({ month, day }: GameDate) => `${YEAR}-${two(month)}-${two(day)}`;
/** The date from that, whatever year's given; null if it isn't one. */
export function dateFrom(text: string | null): GameDate | null {
  const m = /^\d{4}-(\d\d)-(\d\d)$/.exec(text ?? '');
  return m ? dateOn(Number(m[1]), Number(m[2])) : null;
}
/** 'Saturday 4 August 1934'. */
export const tellDate = ({ month, day, weekday }: GameDate) => `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]} ${YEAR}`;

/** Days into the year, from 0. */
export const intoYear = ({ month, day }: GameDate) => Math.round((Date.UTC(YEAR, month - 1, day) - Date.UTC(YEAR, 0, 1)) / DAY);
const within = (d: GameDate, from: [number, number], to: [number, number]) => {
  const at = (x: [number, number]) => intoYear({ month: x[0], day: x[1], weekday: 0 });
  return intoYear(d) >= at(from) && intoYear(d) <= at(to);
};

/** The day before. */
export const dayBefore = (d: GameDate) => fromTime(Date.UTC(YEAR, d.month - 1, d.day) - DAY);

/** How often a seed's own day is one of the summer's Saturdays, the busiest there are. */
const SATURDAYS = 0.2;

/** The day a seed chooses for itself, from a stream of its own: any time of the year, but never a Sunday. */
export function dateOfSeed(seed: number): GameDate {
  const rng = mulberry32((seed ^ 0xda7e5) >>> 0);
  const saturday = rng() < SATURDAYS;
  const days = Array.from({ length: 365 }, (_, i) => fromTime(Date.UTC(YEAR, 0, 1) + i * DAY)).filter((d) => (saturday ? serviceOn(d) === 'summerSaturday' : d.weekday !== 0));
  return days[Math.floor(rng() * days.length)]!;
}

/** How busy a line by the sea is: a thin service out of season and on Sundays, and all the visitors at once on a summer Saturday. */
export type Service = 'thin' | 'ordinary' | 'summerSaturday';
export function serviceOn(d: GameDate): Service {
  if (d.weekday === 6 && within(d, [6, 23], [9, 15])) return 'summerSaturday';
  return d.weekday === 0 || d.month <= 3 || d.month >= 11 ? 'thin' : 'ordinary';
}

/** Whether the mills are shut for the wakes somewhere, and an excursion's run to the sea: any day of the summer but a Sunday. */
export const excursionOn = (d: GameDate): boolean => d.weekday !== 0 && within(d, [6, 9], [9, 15]);

/** What the farms by the sea send away by the trainload, and when. */
export type Crop = 'broccoli' | 'flowers' | 'potatoes' | 'fruit' | 'apples';
const CROPS: Array<{ crop: Crop; name: string; from: [number, number]; to: [number, number] }> = [
  { crop: 'broccoli', name: 'broccoli', from: [1, 1], to: [2, 20] },
  { crop: 'flowers', name: 'spring flowers', from: [2, 21], to: [3, 31] },
  { crop: 'broccoli', name: 'broccoli', from: [4, 1], to: [4, 30] },
  { crop: 'potatoes', name: 'early potatoes', from: [5, 15], to: [6, 24] },
  { crop: 'fruit', name: 'soft fruit', from: [6, 25], to: [8, 15] },
  { crop: 'apples', name: 'apples', from: [9, 1], to: [10, 31] },
  { crop: 'broccoli', name: 'broccoli', from: [12, 1], to: [12, 31] },
];
/** What's in season on a day, or nothing by the trainload. */
export const cropOn = (d: GameDate) => CROPS.find((c) => within(d, c.from, c.to)) ?? null;

/** What the date means for the trains, in a few words: nothing in the mill towns, whose trains are the same all the year. */
export function aboutDay(d: GameDate, region: RegionKind): string {
  if (!isCoast(region)) return '';
  const service = { thin: d.weekday === 0 ? 'a Sunday service' : 'out of season, with fewer trains', ordinary: '', summerSaturday: 'a summer Saturday, with visitors by the trainload' }[serviceOn(d)];
  const crop = cropOn(d);
  const wakes = excursionOn(d) ? `the wakes weeks, with an excursion ${region === 'wakes' ? 'from the mills to the sea and home' : 'from the mill towns'}` : '';
  return [service, wakes, crop ? `${crop.name} in season` : ''].filter(Boolean).join('; ');
}
