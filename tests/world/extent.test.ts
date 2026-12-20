import { expect, it } from 'vitest';
import { generateNetwork, groundExtent, sampleTrack, type RegionKind } from '../../src/world';

// (Seed 1934's branch on the coast ends nearly 11 km north of the main line: its terminus had no ground under it.)
it.each<[RegionKind, number[]]>([
  ['coast', [1934, 42, 1930, 3, 7, 11, 21]],
  ['mill', [1934, 42, 1930, 3, 7, 1924, 4]],
])('the ground goes under the whole railway, and on out of sight (%s)', (region, seeds) => {
  for (const seed of seeds) {
    const n = generateNetwork(seed, region);
    const e = groundExtent(n, n.shore ? [n.shore.outline] : []);
    for (const p of sampleTrack(n.track, 50)) {
      const off = Math.min(p.x - e.x0, e.x1 - p.x, p.z - e.z0, e.z1 - p.z);
      if (off < 4000) expect.fail(`${region} ${seed}: only ${off.toFixed(0)} m of ground past ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
    }
  }
}, 60_000);
