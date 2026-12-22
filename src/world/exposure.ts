/**
 * How much of the wind's felt at a place: more up on a viaduct or a bank,
 * less down in a cutting, by how the ground lies about it. 1 on the level.
 */
const REACH = 32;
/** So much more for each metre it stands above the ground about it, and the least and the most it comes to. */
const PER_METRE = 0.04;
const LEAST = 0.35;
const MOST = 1.5;

export function exposure(ground: (x: number, z: number) => number, x: number, y: number, z: number): number {
  const about = (ground(x + REACH, z) + ground(x - REACH, z) + ground(x, z + REACH) + ground(x, z - REACH)) / 4;
  return Math.max(LEAST, Math.min(MOST, 1 + PER_METRE * (y - about)));
}
