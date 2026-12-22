import type { RailCondition } from '../sim';
import { dayBefore, type GameDate } from './calendar';
import { mulberry32, type Rng } from './random';
import { isCoast, type RegionKind } from './regions';

/**
 * The day's weather, from its date, its region and the seed: what sort of
 * day it is, settled, showery, wet, dull, foggy or snowy, and how it goes
 * hour by hour, with the wind and how cold it is. The same day always has
 * the same weather, and it comes round to where it began at midnight.
 */
export interface Weather {
  /** How much of the sky's covered, 0 to 1. */
  cloud: number;
  /** How hard it's raining, 0 to 1. */
  rain: number;
  /** How hard it's snowing, 0 to 1. */
  snow: number;
  /** Mist or fog, 0 to 1. */
  fog: number;
  /** The wind: how strong, m/s, and where it's from, radians round from north by the east. */
  wind: { speed: number; from: number };
  /** The air, °C. */
  temperature: number;
}

/** What sort of day it is. */
export const DAY_KINDS = ['settled', 'showers', 'wet', 'dull', 'fog', 'snow'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

/** The middle of the day's warmth and the night's cold through the year, °C: inland, in the north; the sea keeps its towns milder. */
const WARMEST = [6, 6, 9, 12, 15, 18, 20, 19, 17, 13, 9, 7];
const COLDEST = [0, 0, 1, 3, 6, 9, 11, 11, 9, 6, 3, 1];
const MILDER = { day: 1, night: 3.5 };

/** How likely each sort of day is, by how wintry the month is, 0 in July to 1 in January. */
function chances(region: RegionKind, winter: number, month: number): Record<DayKind, number> {
  const cold = month === 12 || month <= 2 ? 1 : month === 3 || month === 11 ? 0.4 : 0;
  const coast = isCoast(region);
  return {
    settled: 0.42 - 0.2 * winter,
    showers: 0.24,
    wet: 0.14 + 0.14 * winter,
    dull: 0.14 + 0.04 * winter,
    // Smoke and still cold air in the towns inland; a fret off the sea on the coast.
    fog: coast ? 0.05 : 0.03 + 0.13 * winter,
    snow: cold * (coast ? 0.02 : 0.12),
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const rangeOf = (rng: Rng, a: number, b: number) => a + rng() * (b - a);

/** It's fixed every so many hours, and passes from one to the next. */
const STEP = 1.5;
const STEPS = 24 / STEP;
const TURN = Math.PI * 2;

type Spell = Omit<Weather, 'temperature' | 'snow'>;

export class DayWeather {
  readonly kind: DayKind;
  private readonly spells: Spell[];
  private readonly low: number;
  private readonly high: number;

  constructor(date: GameDate, region: RegionKind, seed: number) {
    const rng = mulberry32((seed ^ (date.month * 131 + date.day * 7919) ^ 0x3ea7e4) >>> 0);
    const winter = 0.5 + 0.5 * Math.cos(((date.month - 1 + date.day / 31) / 12) * TURN);
    const weights = Object.entries(chances(region, winter, date.month)) as Array<[DayKind, number]>;
    let at = rng() * weights.reduce((s, [, w]) => s + w, 0);
    this.kind = date.sky ?? weights.find(([, w]) => (at -= w) < 0)?.[0] ?? 'dull';
    const { kind } = this;
    const coast = isCoast(region);
    // Clear nights are the coldest, and cloud keeps the day cool.
    const swing = rangeOf(rng, -3, 3);
    this.high = WARMEST[date.month - 1]! + (coast ? MILDER.day : 0) + swing + (kind === 'settled' ? 1.5 : kind === 'fog' ? -3 : -1);
    this.low = COLDEST[date.month - 1]! + (coast ? MILDER.night : 0) + swing + (kind === 'settled' || kind === 'fog' ? -3.5 : 1);
    if (kind === 'snow') {
      this.high = rangeOf(rng, -0.5, 1);
      this.low = rangeOf(rng, -5, -1.5);
    }
    // Mostly out of the south-west; the snow and some settled spells from the north and east.
    const from = kind === 'snow' ? rangeOf(rng, -0.1, 0.28) * TURN : kind === 'settled' && rng() < 0.4 ? rng() * TURN : rangeOf(rng, 0.5, 0.8) * TURN;
    const windy = { settled: [1, 4.5], showers: [4, 10], wet: [6, 15], dull: [2, 7], fog: [0.2, 1.2], snow: [2, 9] }[kind] as [number, number];
    const blow = rangeOf(rng, ...windy) * (coast && kind !== 'fog' ? 1.2 : 1);
    /** A wet day's rain comes over about this hour, for so many either side of it. */
    const front = rangeOf(rng, 6, 20);
    const breadth = rangeOf(rng, 3, 6);
    this.spells = Array.from({ length: STEPS }, (_, i): Spell => {
      const hour = i * STEP;
      const r = rng();
      const near = clamp(1.15 - Math.abs(hour - front) / breadth);
      // The wind gets up as the front comes, and goes round to the west once it's by.
      const wind = { speed: blow * (0.75 + 0.5 * rng()) * (kind === 'wet' ? 0.6 + 0.5 * near : 1), from: from + (kind === 'wet' && hour > front ? 0.6 : 0) + (rng() - 0.5) * 0.3 };
      switch (kind) {
        case 'settled':
          return { cloud: 0.05 + 0.4 * r * r, rain: 0, fog: hour >= 4 && hour <= 7 && winter > 0.35 ? 0.3 * rng() : 0, wind };
        case 'showers':
          return { cloud: 0.4 + 0.5 * r, rain: r > 0.68 ? 0.3 + 0.7 * rng() : 0, fog: 0, wind };
        case 'wet':
          return { cloud: 0.6 + 0.4 * near, rain: near > 0.15 ? near * (0.45 + 0.55 * r) : 0, fog: near * 0.12, wind };
        case 'dull':
          return { cloud: 0.88 + 0.12 * r, rain: r > 0.72 ? 0.15 + 0.15 * rng() : 0, fog: 0.12 * r, wind };
        case 'fog': {
          // Thickest at dawn, and thinning towards the middle of the day; but inland in the depth of winter, with every
          // chimney smoking, it hangs about all day.
          const thick = Math.max(coast || winter < 0.85 ? 0 : 0.7, clamp(1 - Math.abs(hour - (hour > 19 ? 28 : 5)) / 9));
          return { cloud: 0.35 + 0.5 * thick, rain: 0, fog: (0.35 + 0.65 * r) * thick, wind };
        }
        case 'snow':
          return { cloud: 0.8 + 0.2 * r, rain: r > 0.35 ? 0.25 + 0.75 * rng() : 0, fog: 0.1 * r, wind };
      }
    });
  }

  /** The weather at an hour, 0 to 24 and round again. */
  readonly at = (hours: number): Weather => {
    const h = ((hours % 24) + 24) % 24;
    const i = Math.floor(h / STEP) % STEPS;
    const [a, b] = [this.spells[i]!, this.spells[(i + 1) % STEPS]!];
    const k = smooth(h / STEP - Math.floor(h / STEP));
    // Coldest an hour before the sun's up, warmest at three.
    const warmth = h >= 5 && h <= 15 ? 0.5 - 0.5 * Math.cos((Math.PI * (h - 5)) / 10) : 0.5 + 0.5 * Math.cos((Math.PI * (((h + 9) % 24) / 14)));
    const temperature = lerp(this.low, this.high, clamp(warmth));
    const falling = lerp(a.rain, b.rain, k);
    const snowing = temperature < 1.2 && this.kind === 'snow';
    // The wind's direction the short way round.
    const turn = ((((b.wind.from - a.wind.from) % TURN) + 1.5 * TURN) % TURN) - TURN / 2;
    return {
      cloud: lerp(a.cloud, b.cloud, k),
      rain: snowing ? 0 : falling,
      snow: snowing ? falling : 0,
      fog: lerp(a.fog, b.fog, k),
      wind: { speed: lerp(a.wind.speed, b.wind.speed, k), from: a.wind.from + turn * k },
      temperature,
    };
  };

  /** What it's done to the rails. */
  rail(hours: number): RailCondition {
    return railOf(this.at(hours), ((hours % 24) + 24) % 24, this.at(hours - 1));
  }
}

/** What's lying: snow on the low ground and on the tops, and frost, each 0 to 1. */
export interface Lying {
  snow: number;
  tops: number;
  frost: number;
}

/** What lies on the ground through a day: the day's own snow, what's left of yesterday's, the snow on the hills in a cold spell, and the frost till the sun's on it. */
export function lyingOn(date: GameDate, region: RegionKind, seed: number): (hours: number) => Lying {
  const day = new DayWeather(date, region, seed);
  const left = new DayWeather(dayBefore(date), region, seed).kind === 'snow';
  const hills = region === 'mill' && (date.month >= 12 || date.month <= 3) && day.at(15).temperature < 5;
  return (hours) => {
    const h = ((hours % 24) + 24) % 24;
    const t = day.at(h).temperature;
    // It thaws through a mild day.
    const thaw = clamp((day.at(15).temperature - 1) / 5) * clamp((h - 7) / 9);
    const snow = day.kind === 'snow' ? 0.85 : left ? 0.6 * (1 - thaw) : 0;
    const sun = Math.max(1 - 0.75 * clamp((h - 8.5) / 2), clamp((h - 17) / 3));
    return { snow, tops: Math.max(snow, hills ? 0.65 : 0), frost: clamp((0.8 - t) / 2.5) * sun };
  };
}

/** Which way the wind carries things, and how fast: x east, z south, m/s. */
export const windVector = ({ speed, from }: Weather['wind']) => ({ x: -Math.sin(from) * speed, z: Math.cos(from) * speed });

/** The day of an address with no date in it: as every day was before they'd weather of their own. */
export const ORDINARY: Weather = { cloud: 0.3, rain: 0, snow: 0, fog: 0, wind: { speed: 1.39, from: 5.24 }, temperature: 13 };

/** Frost is off the rails by this hour, once there's a sun on them. */
const THAWED = 9.5;

/** What the weather does to the rails: `before` is what it was an hour ago, for what's not dried off yet. */
export function railOf(w: Weather, hour: number, before: Weather = w): RailCondition {
  if (w.snow > 0.05 || (before.snow > 0.05 && w.temperature < 2)) return 'snow';
  if (w.rain > 0.45) return 'wet';
  if (w.rain > 0.04 || before.rain > 0.1 || w.fog > 0.5) return 'damp';
  if (w.temperature <= 0 && (hour < THAWED || hour > 19 || w.temperature < -2)) return 'frost';
  return 'dry';
}

const QUARTERS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** 'A fresh south-westerly': the wind in words. */
export function tellWind({ speed, from }: Weather['wind']): string {
  if (speed < 1) return 'calm';
  const quarter = QUARTERS[((Math.round((from / TURN) * 8) % 8) + 8) % 8]!;
  if (speed >= 14) return `a gale from the ${quarter}`;
  return `${speed < 3.4 ? 'a light' : speed < 8 ? 'a moderate' : speed < 10.8 ? 'a fresh' : 'a strong'} ${quarter}erly`;
}

/** The sky in a few words. */
export function tellSky(w: Weather): string {
  if (w.snow > 0.05) return w.snow > 0.5 ? 'heavy snow' : 'light snow';
  if (w.rain > 0.05) return w.rain > 0.6 ? 'heavy rain' : w.rain > 0.3 ? 'rain' : 'drizzle';
  if (w.fog > 0.5) return 'fog';
  if (w.fog > 0.2) return 'mist';
  return w.cloud > 0.8 ? 'overcast' : w.cloud > 0.35 ? 'broken cloud' : 'clear';
}

export const tellWeather = (w: Weather) => `${tellSky(w)}, ${tellWind(w.wind)}, ${Math.round(w.temperature)} °C`;

/** What sort of day it is, in a few words, for the start screen. */
export function tellDay({ kind, at }: DayWeather): string {
  const words = { settled: 'fair', showers: 'showers', wet: 'rain coming over', dull: 'dull and grey', fog: 'foggy early', snow: 'snow' }[kind];
  return `${words}, ${tellWind(at(12).wind)}`;
}

/** What the player can ask for in place of the day's own. */
export const SKIES: Array<{ name: string; weather: Weather }> = [
  { name: 'clear', weather: { cloud: 0.12, rain: 0, snow: 0, fog: 0, wind: { speed: 2.5, from: 4.2 }, temperature: 15 } },
  { name: 'overcast', weather: { cloud: 1, rain: 0, snow: 0, fog: 0, wind: { speed: 5, from: 4 }, temperature: 11 } },
  { name: 'drizzle', weather: { cloud: 1, rain: 0.25, snow: 0, fog: 0.1, wind: { speed: 4, from: 4 }, temperature: 10 } },
  { name: 'heavy rain', weather: { cloud: 1, rain: 1, snow: 0, fog: 0.1, wind: { speed: 9, from: 3.9 }, temperature: 9 } },
  { name: 'a gale', weather: { cloud: 0.85, rain: 0.35, snow: 0, fog: 0, wind: { speed: 17, from: 4.3 }, temperature: 9 } },
  { name: 'fog', weather: { cloud: 0.8, rain: 0, snow: 0, fog: 0.85, wind: { speed: 0.6, from: 1.5 }, temperature: 5 } },
  { name: 'frost', weather: { cloud: 0.1, rain: 0, snow: 0, fog: 0.05, wind: { speed: 1, from: 0.4 }, temperature: -4 } },
  { name: 'snow', weather: { cloud: 1, rain: 0, snow: 0.8, fog: 0.1, wind: { speed: 5, from: 0.6 }, temperature: -1 } },
];
