import type { Vec2 } from './city';
import type { Network } from './network';

/** The flat ground goes at least this far each way from the middle, and this far on past the railway and the water, further than can be seen, m. */
const LEAST = 10000;
const BEYOND = 5000;

export interface Extent {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** How far the ground has to go: under every line of the railway, however far off a branch ends, and every stretch of water. */
export function groundExtent(network: Pick<Network, 'centreline' | 'branches' | 'minerals' | 'crossCountry'>, waters: readonly Vec2[][]): Extent {
  const e = { x0: -LEAST, x1: LEAST, z0: -LEAST, z1: LEAST };
  const lines: ReadonlyArray<readonly Vec2[]> = [network.centreline, ...[...network.branches, ...network.minerals].map((l) => l.centreline), network.crossCountry?.centreline ?? [], ...waters];
  for (const line of lines) {
    for (const { x, z } of line) {
      e.x0 = Math.min(e.x0, x - BEYOND);
      e.x1 = Math.max(e.x1, x + BEYOND);
      e.z0 = Math.min(e.z0, z - BEYOND);
      e.z1 = Math.max(e.z1, z + BEYOND);
    }
  }
  return e;
}
