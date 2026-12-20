import type { Vec2 } from './city';
import type { Network } from './network';
import { smoothstep } from './relief';
import { branchTownBounds, townBounds } from './townBounds';

/**
 * How clear the air is. Over the towns hangs the smoke of their mills and
 * hearths, and nothing can be seen beyond a few hundred metres; it thins
 * with the distance from them, across the farmland, and up in the hills
 * it's clear for miles. Over an estuary there's mist.
 */
export interface Clarity {
  /** How far can be seen on a dry day, m. */
  sight: number;
  /** 0 in the towns' smoke, 1 in the clearest of the hills: for the haze's colour. */
  clear: number;
}

/** How far can be seen in a town, out in the country, and in the hills, m. */
export const SIGHT = { town: 460, country: 1300, hills: 2600, coast: 3400, resort: 1100 };
/** Out of a town, sight lengthens by this much for each metre from it: so that a town's never seen but through its own smoke. */
const THINS = 0.62;
/** An estuary has a mist of its own about its bridge, out to `within`, thinning beyond: so that the ships come up out of it, m. */
const MIST = { sight: 1050, within: 500 };
/** The hills' air comes in over this distance about their ends, m. */
const HILLS = { before: 900, within: 900 };

export class Air {
  private readonly towns: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;

  /** The middle of the great bridge, if there is one. */
  private readonly estuary: Vec2 | null;

  constructor(private readonly network: Network) {
    const swing = network.river?.great?.swing;
    this.estuary = swing ? network.terrain.at((swing.c0 + swing.c1) / 2) : null;
    this.towns = [...townBounds(network), ...network.branches.map(branchTownBounds)];
  }

  /** How far a place is outside the nearest town, m: 0 in one. */
  fromTown({ x, z }: Vec2): number {
    return Math.min(...this.towns.map((t) => Math.hypot(Math.max(t.minX - x, 0, x - t.maxX), Math.max(t.minZ - z, 0, z - t.maxZ))));
  }

  /** 1 up in the hills a branch goes over, 0 away from them. */
  private inHills({ x, z }: Vec2): number {
    let best = 0;
    for (const { dale } of this.network.terrain.dales) {
      const f = dale.line.locate(x, z);
      if (!f) continue;
      const { c0, c1 } = dale.plan;
      best = Math.max(best, smoothstep(c0 - HILLS.before, c0 + HILLS.within, f.c) * (1 - smoothstep(c1 - HILLS.within, c1 + HILLS.before, f.c)) * (1 - smoothstep(800, 1200, Math.abs(f.t))));
    }
    return best;
  }

  at(p: Vec2): Clarity {
    // Off the sea the air's clear, and the towns by it have only their hearths to smoke.
    if (this.network.shore) {
      const sight = Math.min(SIGHT.coast, SIGHT.resort + THINS * 2 * this.fromTown(p));
      return { sight, clear: Math.min(1, (sight - SIGHT.town) / (SIGHT.hills - SIGHT.town)) };
    }
    const out = SIGHT.country + (SIGHT.hills - SIGHT.country) * this.inHills(p);
    const mist = this.estuary ? MIST.sight + THINS * Math.max(0, Math.hypot(p.x - this.estuary.x, p.z - this.estuary.z) - MIST.within) : Infinity;
    const sight = Math.min(out, mist, SIGHT.town + THINS * this.fromTown(p));
    return { sight, clear: (sight - SIGHT.town) / (SIGHT.hills - SIGHT.town) };
  }
}
