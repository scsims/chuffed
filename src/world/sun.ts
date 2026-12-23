import { YEAR, type GameDate } from './calendar';

/**
 * Where the sun is, by the date and the railway's clocks: worked out from the
 * earth's going round it, to a minute or so. The country's between the mill
 * towns and the Welsh coast, some way west of Greenwich, so that the sun's
 * behind the clock; and the clocks go forward for the summer.
 */
const RAD = Math.PI / 180;
const LATITUDE = 53.5 * RAD;
/** Degrees west of Greenwich. */
const WEST = 3;
/** The earth's tilt. */
const TILT = 23.45 * RAD;
/** Rising and setting, the sun's rim is on the horizon, and the air lifts it: its middle is this far below. */
const RIM = -0.833 * RAD;

/** Summer time in 1934, from the one Sunday to the other. */
const SUMMER_TIME = { from: [4, 22], to: [10, 7] } as const;
export function summerTime({ month, day }: GameDate): boolean {
  const at = (m: number, d: number) => m * 100 + d;
  return at(month, day) >= at(...SUMMER_TIME.from) && at(month, day) < at(...SUMMER_TIME.to);
}

/** What the sun does on a day: how far north of the equator it is, radians, the hour by the clock it's due south, and how far north we are. */
interface SunsDay {
  north: number;
  noon: number;
  latitude: number;
}

/** A day with no date: up at six and down at six, and about 40° high at noon. */
const ORDINARY_DAY: SunsDay = { north: 0, noon: 12, latitude: Math.PI / 2 - 0.7 };

const known = new Map<number, SunsDay>();
function sunsDay(date: GameDate | null): SunsDay {
  if (!date) return ORDINARY_DAY;
  const key = date.month * 100 + date.day;
  let found = known.get(key);
  if (!found) {
    // Days from noon on the first of January 2000, whose place in the sky the figures are for.
    const days = (Date.UTC(YEAR, date.month - 1, date.day, 12) - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
    const mean = 280.46 + 0.9856474 * days;
    const round = (357.528 + 0.9856003 * days) * RAD;
    const along = (mean + 1.915 * Math.sin(round) + 0.02 * Math.sin(2 * round)) * RAD;
    const across = Math.atan2(Math.cos(TILT) * Math.sin(along), Math.cos(along)) / RAD;
    // How far the sun's ahead of the clock, degrees: up to four, one way or the other.
    const ahead = ((((mean - across) % 360) + 540) % 360) - 180;
    found = {
      north: Math.asin(Math.sin(TILT) * Math.sin(along)),
      noon: 12 + (WEST - ahead) / 15 + (summerTime(date) ? 1 : 0),
      latitude: LATITUDE,
    };
    known.set(key, found);
  }
  return found;
}

/** The sun at an hour by the clock: its height, and its compass bearing (0 north, π/2 east), radians. */
export function sunAt(hours: number, date: GameDate | null = null): { elevation: number; bearing: number } {
  const { north, noon, latitude } = sunsDay(date);
  const turned = ((hours - noon) * Math.PI) / 12;
  const [s, c] = [Math.sin(latitude), Math.cos(latitude)];
  const up = s * Math.sin(north) + c * Math.cos(north) * Math.cos(turned);
  const toNorth = c * Math.sin(north) - s * Math.cos(north) * Math.cos(turned);
  return { elevation: Math.asin(Math.max(-1, Math.min(1, up))), bearing: Math.atan2(-Math.cos(north) * Math.sin(turned), toNorth) };
}

/** When it rises and sets, hours by the clock. */
export function sunTimes(date: GameDate): { rises: number; sets: number } {
  const { north, noon, latitude } = sunsDay(date);
  const half = (Math.acos((Math.sin(RIM) - Math.sin(latitude) * Math.sin(north)) / (Math.cos(latitude) * Math.cos(north))) * 12) / Math.PI;
  return { rises: noon - half, sets: noon + half };
}

const clock = (hours: number) => {
  const minutes = Math.round(hours * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};
/** 'sunrise 05:35, sunset 20:57'. */
export function tellSun(date: GameDate): string {
  const { rises, sets } = sunTimes(date);
  return `sunrise ${clock(rises)}, sunset ${clock(sets)}`;
}
