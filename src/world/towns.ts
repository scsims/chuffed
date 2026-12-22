import { cityInPieces, mergeCities, type City, type CityOptions, type Vec2 } from './city';
import { atOnce, type Pieces } from './pieces';
import type { Network } from './network';
import { bySea } from './seaside';
import { branchTownBounds, branchTownCentre, townBounds } from './townBounds';

/** A station further than this from the main one serves a suburb, m. */
const SUBURB_OUT = 1500;

/**
 * A town's main station, its front and the way it faces the street: the
 * terminus's headhouse, or the booking office of the station named for the
 * town (else its first), behind the Down platform.
 */
export function mainStation(network: Network, k: number): (Vec2 & { angle: number }) | undefined {
  const t = network.towns[k]!;
  if (k === 0 && network.terminus) {
    const { origin, headhouse, shed } = network.terminus;
    const f = { x: Math.cos(origin.heading), z: Math.sin(origin.heading) };
    const r = { x: -f.z, z: f.x };
    const z = (shed.z0 + shed.z1) / 2;
    return { x: origin.x + f.x * headhouse.x0 + r.x * z, z: origin.z + f.z * headhouse.x0 + r.z * z, angle: origin.heading + Math.PI };
  }
  const stations = townStations(network, k);
  const main = stations.find((p) => p.name.startsWith(t.name)) ?? stations[0];
  return main && stationFront(network, main);
}

/** The town's stations on the main line, west to east. */
function townStations(network: Network, k: number): Network['places'] {
  const t = network.towns[k]!;
  return network.places.filter((p) => p.kind === 'station' && !p.branch && p.chainage >= t.c0 && p.chainage <= (t.c1 || Infinity)).sort((a, b) => a.chainage - b.chainage);
}

/** A through station's front: its booking office, behind the Down platform, and the way it faces out from the line. */
function stationFront(network: Network, station: Network['places'][number]): (Vec2 & { angle: number }) | undefined {
  const at = network.centreline.reduce((a, c) => (Math.abs(c.chainage - station.chainage) < Math.abs(a.chainage - station.chainage) ? c : a));
  const office = network.buildings
    .filter((b) => b.kind === 'station')
    .reduce<{ b: (typeof network.buildings)[number]; d: number } | null>((best, b) => {
      const d = Math.hypot(b.x - at.x, b.z - at.z);
      return d < 300 && (!best || d < best.d) ? { b, d } : best;
    }, null)?.b;
  if (!office) return undefined;
  // Facing out from the line beside it.
  const by = network.centreline.reduce((a, c) => (Math.hypot(c.x - office.x, c.z - office.z) < Math.hypot(a.x - office.x, a.z - office.z) ? c : a));
  return { x: office.x, z: office.z, angle: Math.atan2(office.z - by.z, office.x - by.x) };
}

/**
 * What each town along the line is to be built from: its stretch of the
 * line, the ground about it, and a seed of its own.
 */
export function townOptions(network: Network, seed: number, rail: Vec2[]): CityOptions[] {
  const open = network.terrain.ground();
  // The branches' running lines, which the canals pass under.
  const through = network.track.segments
    .filter((s) => s.name === 'Branch Down' || s.name === 'Branch Up')
    .flatMap((s) => Array.from({ length: Math.ceil(s.length / 5) + 1 }, (_, i) => network.track.poseAt({ seg: s.id, s: Math.min(s.length, i * 5), dir: 1 })))
    .map((p) => ({ x: p.x, z: p.z }));
  const onLine = townBounds(network);
  const onMain = network.towns.map((t, k): CityOptions => {
    const bounds = onLine[k]!;
    const main = mainStation(network, k);
    const inside = (p: Vec2) => p.x > bounds.minX - 60 && p.x < bounds.maxX + 60 && p.z > bounds.minZ - 60 && p.z < bounds.maxZ + 60;
    return {
      ...(network.docks ? { docks: { origin: network.docks.origin, basinEast: network.docks.basin.x1 } } : {}),
      seed: k === 0 ? seed : (seed ^ Math.imul(k, 0x9e3779b1)) >>> 0,
      rail: rail.filter(inside),
      through: through.filter(inside),
      line: network.centreline,
      bounds,
      // Nobody builds on the hills, nor out on the sea.
      open: [...open.filter(inside), ...seaWithin(network, bounds)],
      sea: seaWithin(network, bounds, 100),
      station: main,
      kind: t.kind,
      ...(bySea(t.kind) ? byTheSea(network, bounds, t.name) : {}),
      // The smaller stations well out from the main one, which the better-off settled round.
      suburbs: townStations(network, k)
        .map((p) => stationFront(network, p))
        .filter((f): f is Vec2 & { angle: number } => f !== undefined && (!main || Math.hypot(f.x - main.x, f.z - main.z) > SUBURB_OUT)),
    };
  });
  // And the town at the end of each branch, about its terminus.
  const atEnds = network.branches.map((b, i): CityOptions => {
    const mid = branchTownCentre(b);
    const bounds = branchTownBounds(b);
    const inside = (p: Vec2) => p.x > bounds.minX - 60 && p.x < bounds.maxX + 60 && p.z > bounds.minZ - 60 && p.z < bounds.maxZ + 60;
    const office = network.buildings.filter((x) => x.kind === 'station').reduce((a, x) => (Math.hypot(x.x - mid.x, x.z - mid.z) < Math.hypot(a.x - mid.x, a.z - mid.z) ? x : a));
    return {
      seed: (seed ^ Math.imul(101 + i, 0x9e3779b1)) >>> 0,
      rail: rail.filter(inside),
      line: b.centreline,
      bounds,
      open: [...open.filter(inside), ...seaWithin(network, bounds)],
      sea: seaWithin(network, bounds, 100),
      station: { x: office.x, z: office.z, angle: mid.heading - Math.PI / 2 },
      kind: b.town.kind,
      ...(network.shore ? { rural: true } : {}),
    };
  });
  return [...onMain, ...atEnds];
}

/** What a coast's town is laid out by: the edge of the land, and its harbour. */
function byTheSea(network: Network, bounds: { minX: number; maxX: number }, name: string): Pick<CityOptions, 'rural' | 'brink' | 'harbour'> {
  const { shore } = network;
  if (!shore) return {};
  const harbour = shore.fronts.find((f) => f.town === name)?.harbour?.origin;
  return { rural: true, brink: shore.points.filter((p) => p.x > bounds.minX - 300 && p.x < bounds.maxX + 300), ...(harbour ? { harbour } : {}) };
}

/** The sea within a town's bounds (and `beyond` them, m), every 12 m, if it reaches them. */
function seaWithin(network: Network, town: { minX: number; maxX: number; minZ: number; maxZ: number }, beyond = 0): Vec2[] {
  if (!network.harbour && !network.shore) return [];
  const out: Vec2[] = [];
  const step = 12;
  const b = { minX: town.minX - beyond, maxX: town.maxX + beyond, minZ: town.minZ - beyond, maxZ: town.maxZ + beyond };
  for (let x = Math.floor(b.minX / step) * step; x <= b.maxX; x += step) {
    for (let z = Math.floor(b.minZ / step) * step; z <= b.maxZ; z += step) if (network.terrain.fromWater(x, z) < 6) out.push({ x, z });
  }
  return out;
}

/** Every town along the line, as one city. */
export function generateTowns(network: Network, seed: number, rail: Vec2[]): City {
  return atOnce(townsInPieces(network, seed, rail));
}

/** The same towns, a piece at a time. */
export function* townsInPieces(network: Network, seed: number, rail: Vec2[]): Pieces<City> {
  const cities: City[] = [];
  for (const o of townOptions(network, seed, rail)) {
    cities.push(yield* cityInPieces(o));
  }
  return mergeCities(cities);
}
