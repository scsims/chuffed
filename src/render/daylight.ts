/**
 * Where the sun is and how light it is at a time of day, for a spring day in
 * the north of England: up at six, down at six, never very high.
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

const SUNRISE = 6;
const SUNSET = 18;
/** The sun's height at noon, radians (about 40°). */
const NOON_HEIGHT = 0.7;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Wrap any hour into 0–24. */
export const wrapHours = (h: number) => ((h % 24) + 24) % 24;

export function daylightAt(hours: number): Daylight {
  const h = wrapHours(hours);
  const phase = (Math.PI * (h - SUNRISE)) / (SUNSET - SUNRISE);
  const elevation = NOON_HEIGHT * Math.sin(phase);
  return {
    elevation,
    bearing: Math.PI / 2 + phase,
    // Light lingers through twilight, until the sun is some 8° down.
    daylight: smoothstep(-0.14, 0.25, elevation),
    lamps: 1 - smoothstep(-0.04, 0.1, elevation),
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
