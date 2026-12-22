import { intoYear, type GameDate } from './calendar';

/**
 * How the year goes on trees and in the fields: what's in leaf, what's
 * turned, and what's growing, by the day. How it looks is `render/season.ts`'s.
 */

const day = (month: number, d: number) => intoYear({ month, day: d, weekday: 0 });
/** From 0 at one day of the year to 1 at another. */
const ramp = (from: number, to: number, at: number) => Math.max(0, Math.min(1, (at - from) / (to - from)));

const YEAR_ROUND = {
  budding: day(4, 14), inLeaf: day(5, 6), darkened: day(6, 12),
  turning: day(9, 28), turned: day(10, 20), falling: day(10, 24), bare: day(11, 14),
};
/** One tree's before or behind the next by up to so many days. */
const VARIES = 12;

export interface TreeLook {
  /** How much of its leaf it carries, 0 to 1. */
  leaf: number;
  /** The fresh green of spring, 0 to 1. */
  fresh: number;
  /** Gone to gold and brown, 0 to 1. */
  gold: number;
}

/** A tree that sheds, on a day; `vary`, 0 to 1, its own forwardness. */
export function treeOn(date: GameDate, vary: number): TreeLook {
  const at = intoYear(date) + (vary - 0.5) * 2 * VARIES;
  const y = YEAR_ROUND;
  return {
    leaf: at < y.falling ? ramp(y.budding, y.inLeaf, at) : 1 - ramp(y.falling, y.bare, at),
    fresh: at < y.falling ? 1 - ramp(y.inLeaf, y.darkened, at) : 0,
    gold: ramp(y.turning, y.turned, at),
  };
}
/** With less leaf than this it's drawn bare. */
export const BARE = 0.3;

/** What's in the arable fields. */
export type Tillage = 'plough' | 'shoots' | 'green' | 'ripe' | 'stubble';
export function tillageOn(date: GameDate, vary: number): Tillage {
  const at = intoYear(date) + (vary - 0.5) * 2 * VARIES;
  if (at < day(4, 1) || at >= day(10, 20)) return 'plough';
  if (at < day(5, 5)) return 'shoots';
  if (at < day(7, 18)) return 'green';
  if (at < day(8, 25)) return 'ripe';
  return 'stubble';
}

/** And in the hay meadows: growing, standing for the scythe, new mown, and the grass come again. */
export type Hay = 'short' | 'growing' | 'standing' | 'mown';
export function hayOn(date: GameDate, vary: number): Hay {
  const at = intoYear(date) + (vary - 0.5) * 2 * VARIES;
  if (at < day(4, 20) || at >= day(8, 5)) return 'short';
  if (at < day(6, 5)) return 'growing';
  return at < day(6, 30) ? 'standing' : 'mown';
}

/** How green the grass is: `lush`, 1 in May, and `sere`, 1 in the depth of winter. */
export function grassOn(date: GameDate): { lush: number; sere: number } {
  const at = intoYear(date);
  return {
    lush: Math.min(ramp(day(3, 25), day(5, 5), at), 1 - ramp(day(6, 15), day(8, 1), at)),
    sere: Math.max(1 - ramp(day(2, 25), day(4, 15), at), ramp(day(10, 10), day(12, 10), at)),
  };
}
