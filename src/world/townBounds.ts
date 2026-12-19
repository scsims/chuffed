import type { Bounds } from './city';
import type { Network } from './network';

/** How far a town's streets reach beyond its first and last features along the line, m. */
const TOWN_REACH = 400;
/** And either side of the line, m. */
const TOWN_BREADTH = 1000;
/** How far the first town reaches back behind its terminus, m: the city's centre stands before it. */
const BEHIND_TERMINUS = 1100;
/** How far the town at a branch's end reaches from its station, along and across, m. */
const BRANCH_TOWN_REACH = 820;

/** The ground each town along the main line is built in, west to east. */
export function townBounds({ towns, centreline }: Pick<Network, 'towns' | 'centreline'>): Bounds[] {
  return towns.map((t, k) => {
    // The first town reaches back past the terminus, so it stands in the streets, its centre before it.
    const from = k === 0 ? -BEHIND_TERMINUS : t.c0 - TOWN_REACH;
    const to = k === towns.length - 1 ? t.c1 - 100 : t.c1 + TOWN_REACH;
    const line = centreline.filter((p) => p.chainage >= Math.max(0, from) && p.chainage <= to);
    const xs = line.map((p) => p.x);
    const zs = line.map((p) => p.z);
    return {
      minX: Math.min(...xs) + Math.min(0, from),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs) - TOWN_BREADTH,
      maxZ: Math.max(...zs) + TOWN_BREADTH,
    };
  });
}

/** The middle of a branch terminus's platforms, which its town stands round. */
export const branchTownCentre = ({ terminus }: Network['branches'][number]) => terminus.path[Math.floor(terminus.path.length / 2)]!;

/** The ground the town at a branch's end is built in. */
export function branchTownBounds(branch: Network['branches'][number]): Bounds {
  const mid = branchTownCentre(branch);
  return { minX: mid.x - BRANCH_TOWN_REACH, maxX: mid.x + BRANCH_TOWN_REACH, minZ: mid.z - BRANCH_TOWN_REACH, maxZ: mid.z + BRANCH_TOWN_REACH };
}
