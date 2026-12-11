import { generateCity, mergeCities, type City, type CityOptions, type Vec2 } from './city';
import type { Network } from './network';

/** How far a town's streets reach beyond its first and last features along the line, m. */
const TOWN_REACH = 400;
/** And either side of the line, m. */
const TOWN_BREADTH = 1000;

/**
 * What each town along the line is to be built from: its stretch of the
 * line, the ground about it, and a seed of its own.
 */
export function townOptions(network: Network, seed: number, rail: Vec2[]): CityOptions[] {
  const open = network.terrain.ground();
  return network.towns.map((t, k) => {
    // The first town reaches back past the terminus, so it stands in the streets.
    const from = k === 0 ? -250 : t.c0 - TOWN_REACH;
    const to = k === network.towns.length - 1 ? t.c1 - 100 : t.c1 + TOWN_REACH;
    const line = network.centreline.filter((p) => p.chainage >= Math.max(0, from) && p.chainage <= to);
    const xs = line.map((p) => p.x);
    const zs = line.map((p) => p.z);
    const bounds = {
      minX: Math.min(...xs) + Math.min(0, from),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs) - TOWN_BREADTH,
      maxZ: Math.max(...zs) + TOWN_BREADTH,
    };
    const inside = (p: Vec2) => p.x > bounds.minX - 60 && p.x < bounds.maxX + 60 && p.z > bounds.minZ - 60 && p.z < bounds.maxZ + 60;
    return {
      seed: k === 0 ? seed : (seed ^ Math.imul(k, 0x9e3779b1)) >>> 0,
      rail: rail.filter(inside),
      line: network.centreline,
      bounds,
      // Nobody builds on the hills.
      open: open.filter(inside),
    };
  });
}

/** Every town along the line, as one city. */
export function generateTowns(network: Network, seed: number, rail: Vec2[]): City {
  return mergeCities(townOptions(network, seed, rail).map((o) => generateCity(o)));
}
