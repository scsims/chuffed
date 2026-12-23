import { chance, mulberry32, pick, range, type Rng } from './random';
import { COMPANIES, type Company } from '../sim';
import type { RouteSpec } from './network';

/**
 * The kinds of country a railway can be laid in. Each is a recipe: what lies
 * along its main line, in order, drawn up afresh for each seed. A region and
 * a seed together always give the same railway.
 *
 * The mill region's recipe, and how it draws on its stream, are never to
 * change: its seeds are to go on giving the railways they always have
 * (`tests/world/regions.test.ts`).
 */
export type RegionKind = 'mill' | 'coast' | 'wakes';

export interface Region {
  kind: RegionKind;
  name: string;
  /** What it's like, for the start screen. */
  about: string;
  /** The main line runs along by the sea. */
  coast?: true;
  /** The companies it can be worked by, the usual one first: the LMS alone, if not said. */
  companies?: Company[];
  /** What lies along the main line, west to east, from its terminus. */
  features(rng: Rng): RouteSpec['features'];
}

export const REGIONS: Record<RegionKind, Region> = {
  mill: {
    kind: 'mill',
    name: 'Mill towns',
    about: 'A smoky city and its docks, mills, pits and steelworks',
    features: (rng) => [
      'yard',
      'station',
      'yard',
      'junction',
      'docks',
      // Towards the city's eastern edge, where the through goods from the rest of the railway are remade;
      // its last station beyond, so the line can come down off its viaduct into the country.
      'marshalling',
      'station',
      { country: range(rng, 7000, 9000), town: 'small' },
      'station',
      'yard',
      { country: range(rng, 8000, 11000), town: 'large' },
      'yard',
      'station',
      'yard',
      'station',
    ],
  },
  coast: {
    kind: 'coast',
    name: 'The coast',
    about: 'A line along the sea wall and under the headlands, by seaside resorts, fishing ports and farms',
    coast: true,
    companies: ['lms', 'gwr'],
    features: (rng) => [
      'yard',
      'station',
      'yard',
      'junction',
      // (The branch needs the room beyond its junction, to turn inland clear of the hills.)
      'marshalling',
      'station',
      ...along(rng),
    ],
  },
  wakes: {
    kind: 'wakes',
    name: 'From the mills to the sea',
    about: 'A resort and a fishing port by the sea, and at the other end of the line, over the hills, the mill town that comes there for its holidays',
    coast: true,
    features: (rng) => [
      'yard',
      'station',
      'yard',
      'junction',
      'marshalling',
      'station',
      { country: range(rng, 7000, 8500), town: 'small' },
      'station',
      'yard',
      // The last of the sea, and away inland through the hills.
      { country: range(rng, 12500, 14000), town: 'large', mills: true },
      ...pick(rng, [['yard', 'station', 'yard', 'station'], ['station', 'yard', 'station', 'yard', 'station']] as const),
    ],
  },
};

/** Whether a region's by the sea. */
export const isCoast = (kind: RegionKind): boolean => REGIONS[kind].coast === true;

/** The coast's towns beyond the first, in an order of the seed's own: one or two small ones, some no more than a station by the sands, and a larger one at the end. */
function along(rng: Rng): RouteSpec['features'] {
  const small = chance(rng, 0.5) ? 2 : 1;
  /** With more towns, less country between them. */
  const country = () => (small === 2 ? range(rng, 6200, 7600) : range(rng, 8500, 10500));
  // One has a goods yard, at least.
  const yardAt = Math.floor(rng() * small);
  const out: RouteSpec['features'] = [];
  for (let k = 0; k < small; k++) {
    const yard = k === yardAt || chance(rng, 0.4);
    out.push({ country: country(), town: 'small' }, ...(!yard ? (['station'] as const) : chance(rng, 0.5) ? (['station', 'yard'] as const) : (['yard', 'station'] as const)));
  }
  out.push({ country: country(), town: 'large' }, ...pick(rng, [['yard', 'station', 'station'], ['yard', 'station', 'yard', 'station'], ['station', 'yard', 'station']] as const));
  return out;
}

/** The company that works a region, as asked for if it can. */
export const companyFor = (kind: RegionKind, asked: string | null): Company => {
  const can = REGIONS[kind].companies ?? ['lms'];
  return can.find((c) => c === asked && c in COMPANIES) ?? can[0]!;
};

/** The regions there are to choose from, in the order they're offered. */
export const REGION_KINDS = Object.keys(REGIONS) as RegionKind[];

/** Those a seed chooses between. Never to be added to: each seed is to go on choosing the one it always has. */
const CHOSEN: readonly RegionKind[] = ['mill', 'coast'];

/** The region a seed chooses for itself, when none's asked for. */
export function regionOf(seed: number): RegionKind {
  const rng = mulberry32((seed ^ 0x4e6107) >>> 0);
  return CHOSEN[Math.floor(rng() * CHOSEN.length)]!;
}

/** The region of this name, if there is one. */
export const regionNamed = (name: string | null): RegionKind | null => (Object.keys(REGIONS) as RegionKind[]).find((k) => k === name) ?? null;
