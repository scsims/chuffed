import { dateOn, YEAR, type GameDate } from './calendar';
import { mulberry32 } from './random';
import type { RegionKind } from './regions';
import { DayWeather, type DayKind } from './weather';

/**
 * The seasons and the weathers there are to choose from on the start
 * screen. One's picked, and a day like it found in the seed's own year, so
 * the trains, the light, the trees and the weather are all of a piece.
 */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface Condition {
  id: string;
  season: Season;
  sky: DayKind;
  name: string;
}

const MONTHS: Record<Season, number[]> = { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2] };
export const SEASON_NAMES: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };

const kinds = (season: Season, names: Partial<Record<DayKind, string>>): Condition[] =>
  (Object.entries(names) as Array<[DayKind, string]>).map(([sky, name]) => ({ id: `${season}-${sky}`, season, sky, name: `${SEASON_NAMES[season]}, ${name}` }));

export const CONDITIONS: Condition[] = [
  ...kinds('spring', { settled: 'fair', showers: 'showers', wet: 'rain', dull: 'dull and grey' }),
  ...kinds('summer', { settled: 'fair', showers: 'showers', wet: 'rain', dull: 'dull and grey' }),
  ...kinds('autumn', { settled: 'fair', showers: 'showers', wet: 'rain', dull: 'dull and grey', fog: 'fog' }),
  ...kinds('winter', { settled: 'fair and frosty', wet: 'rain', dull: 'dull and grey', fog: 'fog', snow: 'snow' }),
];

/** A day of the season with that weather, by the seed. In the rare year that has none, one of the season's days is given it. */
export function dayLike({ season, sky }: Condition, region: RegionKind, seed: number): GameDate {
  const days = MONTHS[season].flatMap((month) => Array.from({ length: new Date(Date.UTC(YEAR, month, 0)).getUTCDate() }, (_, i) => dateOn(month, i + 1)!));
  const first = Math.floor(mulberry32((seed ^ 0x5ea50) >>> 0)() * days.length);
  const inTurn = days.map((_, i) => days[(first + i) % days.length]!);
  const like = inTurn.find((d) => {
    const weather = new DayWeather(d, region, seed);
    return weather.kind === sky && (season !== 'winter' || sky !== 'settled' || weather.at(6).temperature < 0);
  });
  return like ?? { ...inTurn[0]!, sky };
}
