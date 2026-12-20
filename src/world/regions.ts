import { mulberry32, range, type Rng } from './random';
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
export type RegionKind = 'mill' | 'coast';

export interface Region {
  kind: RegionKind;
  name: string;
  /** What it's like, for the start screen. */
  about: string;
  /** The main line runs along by the sea. */
  coast?: true;
  /** Still being made: not offered, nor chosen by a seed, but there to be asked for by name. */
  unfinished?: true;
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
    about: 'A line along the sea wall and under the headlands, by seaside towns and bays',
    coast: true,
    unfinished: true,
    features: (rng) => [
      'yard',
      'station',
      'yard',
      'junction',
      // (The branch needs the room beyond its junction, to turn inland clear of the hills.)
      'marshalling',
      'station',
      { country: range(rng, 8500, 10500), town: 'small' },
      'station',
      'yard',
      { country: range(rng, 8500, 10500), town: 'large' },
      'yard',
      'station',
      'station',
    ],
  },
};

/** The regions there are to choose from, in the order they're offered. */
export const REGION_KINDS = (Object.keys(REGIONS) as RegionKind[]).filter((k) => !REGIONS[k].unfinished);

/** The region a seed chooses for itself, when none's asked for. */
export function regionOf(seed: number): RegionKind {
  const rng = mulberry32((seed ^ 0x4e6107) >>> 0);
  return REGION_KINDS[Math.floor(rng() * REGION_KINDS.length)]!;
}

/** The region of this name, if there is one. */
export const regionNamed = (name: string | null): RegionKind | null => (Object.keys(REGIONS) as RegionKind[]).find((k) => k === name) ?? null;
