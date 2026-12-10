import { GALLON } from '../units';

/**
 * Water columns: a cast-iron standpipe beside the line with a swinging arm
 * and a leather bag. An engine stopped with a tank filler within the arm's
 * reach can put the bag in and fill up.
 */
export interface WaterColumn {
  /** Where the column stands, in the world. */
  x: number;
  y: number;
  z: number;
  /** The way the line runs past it, radians: the arm lies along it when not in use. */
  heading: number;
}

/** How far from the column's foot the arm can put the bag, m. */
export const COLUMN_REACH = 2.9;

/** A column delivers about 1,000 gallons a minute, kg/s. */
export const COLUMN_RATE = (1000 * GALLON) / 60;

/** Fillers within reach: the nearest column to any of them, with the filler it reaches, or null. */
export function columnInReach(
  columns: readonly WaterColumn[],
  fillers: ReadonlyArray<{ x: number; z: number }>,
  reach = COLUMN_REACH,
): { column: number; filler: number; distance: number } | null {
  let best: { column: number; filler: number; distance: number } | null = null;
  columns.forEach((c, column) => {
    fillers.forEach((f, filler) => {
      const distance = Math.hypot(f.x - c.x, f.z - c.z);
      if (distance <= reach && (!best || distance < best.distance)) best = { column, filler, distance };
    });
  });
  return best;
}
