import { sunAt } from '../world/sun';
import type { GameDate } from '../world/calendar';

/**
 * How light it is at a time of day, by where the sun is on the date
 * (`world/sun.ts`); with no date, up at six and down at six.
 */

export interface Daylight {
  /** The sun's height above the horizon, radians; negative once it has set. */
  elevation: number;
  /** The sun's compass bearing, radians: 0 north, π/2 east, π south. */
  bearing: number;
  /** How much the sky lights the scene: 0 at dead of night, 1 in full day. */
  daylight: number;
  /** How far the lamps are lit: 0 by day, 1 once the lamplighter has been round. */
  lamps: number;
  /** The reddening of dawn and dusk: strongest with the sun at the horizon. */
  glow: number;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Wrap any hour into 0–24. */
export const wrapHours = (h: number) => ((h % 24) + 24) % 24;

export function daylightAt(hours: number, date: GameDate | null = null): Daylight {
  const { elevation, bearing } = sunAt(hours, date);
  return {
    elevation,
    bearing,
    // It's still fairly light as the sun goes down, and light lingers through twilight, until it's some 9° below.
    daylight: smoothstep(-0.16, 0.12, elevation),
    // The lamps are lit as it sets.
    lamps: 1 - smoothstep(-0.06, 0.03, elevation),
    glow: Math.max(0, 1 - Math.abs(elevation - 0.03) / 0.22),
  };
}

/** The sun's direction in the world (x east, y up, z south), unit length. */
export function sunDirection(d: Daylight): [number, number, number] {
  const c = Math.cos(d.elevation);
  return [Math.sin(d.bearing) * c, Math.sin(d.elevation), -Math.cos(d.bearing) * c];
}

/** "14:05" */
export function clockText(hours: number): string {
  const minutes = Math.floor(wrapHours(hours) * 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
