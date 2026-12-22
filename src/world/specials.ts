import { BOGIE_VAN, CRAB, engineAtFront, engineLabel, excursionTrain, LMS_BRAKE_THIRD, LMS_THIRD, type ConsistItem } from '../sim';
import { excursionOn, serviceOn, type GameDate } from './calendar';
import { mulberry32 } from './random';

/**
 * Special trains, on top of the day's own: a football excursion on a
 * winter Saturday, a race special, racing pigeons to be let go a long way
 * from home, scouts off to camp, a theatre company moving on of a Sunday,
 * and the circus of a Monday. Which there is, if any, goes by the date and the seed; the
 * timetable finds it a path between everything else, or it doesn't run.
 */
export interface Special {
  /** As its train's named: 'football special'. */
  name: string;
  /** For the driver: who's on it, and what they're like. */
  about: string;
  /** From the terminus in the first path between these, s; and home again. Either may not be. */
  out?: [number, number];
  home?: [number, number];
  stock: 'coaches' | 'pigeons' | 'theatre' | 'circus';
  /** What it's to, in a town on the line: it calls there, and runs on empty. Otherwise it's away to the east. */
  to?: 'football' | 'races' | 'theatre' | 'circus';
}

const H = 3600;
const month = (d: GameDate, from: number, to: number) => (from <= to ? d.month >= from && d.month <= to : d.month >= from || d.month <= to);

const SPECIALS: Array<{ on: (d: GameDate) => boolean; chance: number; special: Special }> = [
  { on: (d) => d.weekday === 6 && month(d, 9, 4), chance: 0.75, special: { name: 'football special', about: 'Eight coaches of supporters off to the match, scarves and rattles and all: they want to be there by the kick-off.', out: [11 * H, 13.5 * H], home: [17.5 * H, 20 * H], stock: 'coaches', to: 'football' } },
  { on: (d) => d.weekday === 6 && month(d, 5, 8), chance: 0.5, special: { name: 'pigeon special', about: 'Vans of racing pigeons in their baskets, with the men who mind them, to be let go a long way from home.', out: [6 * H, 10 * H], stock: 'pigeons' } },
  { on: (d) => d.weekday >= 2 && d.weekday <= 5 && month(d, 3, 10), chance: 0.2, special: { name: 'race special', about: 'Eight coaches for the races, all wanting the first at two o’clock.', out: [10 * H, 12.5 * H], home: [17 * H, 19.5 * H], stock: 'coaches', to: 'races' } },
  { on: (d) => d.weekday !== 0 && month(d, 7, 8), chance: 0.2, special: { name: 'scouts’ special', about: 'Scouts by the hundred off to camp, with their tents and trek carts in the brake.', out: [9 * H, 12 * H], stock: 'coaches' } },
  { on: (d) => d.weekday === 0, chance: 0.6, special: { name: 'theatrical special', about: 'A theatre company moving on to its next town of a Sunday: the players in two coaches, and the scenery in the vans behind them.', out: [10 * H, 14 * H], stock: 'theatre', to: 'theatre' } },
  { on: (d) => d.weekday === 1 && month(d, 4, 10), chance: 0.4, special: { name: 'circus special', about: 'The circus on the move: the big top, the horses and an elephant or two in the vans, and the company in two coaches behind them. They’ve the tent to get up before the first house.', out: [5.5 * H, 9.5 * H], stock: 'circus', to: 'circus' } },
];

/** The day's special, if there is one: none on a day the line's full of its own visitors. */
export function specialOn(date: GameDate, seed: number, bySea: boolean): Special | null {
  if (bySea && (serviceOn(date) === 'summerSaturday' || excursionOn(date))) return null;
  const rng = mulberry32((seed ^ (date.month * 131 + date.day * 7919) ^ 0x59ec1a1) >>> 0);
  for (const { on, chance, special } of SPECIALS) {
    const drawn = rng();
    if (on(date) && drawn < chance) return special;
  }
  return null;
}

/** What it's made up of, rear first, behind an engine that's not at work already. */
export function specialTrain({ stock }: Special, n: number, taken: ReadonlySet<string>): ConsistItem[] {
  if (stock === 'coaches') return excursionTrain(n, taken);
  let k = n;
  while (k < n + 40 && taken.has(engineLabel(CRAB, k))) k++;
  const van = (i: number, load: number): ConsistItem => ({ spec: BOGIE_VAN, label: `LMS ${31800 + i}`, load });
  const engine = engineAtFront(CRAB, engineLabel(CRAB, k));
  if (stock === 'pigeons') return [{ spec: LMS_BRAKE_THIRD, label: 'LMS 25612', load: 0.2 }, ...[0, 1, 2, 3, 4, 5].map((i) => van(i, 0.35)), ...engine];
  if (stock === 'circus') return [{ spec: LMS_BRAKE_THIRD, label: 'LMS 25612', load: 0.4 }, { spec: LMS_THIRD, label: 'LMS 11849', load: 0.6 }, ...[0, 1, 2, 3, 4, 5, 6].map((i) => van(i, 0.8)), ...engine];
  return [van(0, 0.6), van(1, 0.6), van(2, 0.5), { spec: LMS_THIRD, label: 'LMS 11849', load: 0.5 }, { spec: LMS_BRAKE_THIRD, label: 'LMS 25612', load: 0.4 }, ...engine];
}
