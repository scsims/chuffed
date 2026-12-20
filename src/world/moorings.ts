import { DOCK, type Docks } from './docks';
import { pick, range, type Rng } from './random';

/**
 * What lies in the dock basin: the ships along the quays and the narrow
 * boats in to load and unload beside them. Everything's in the docks' own
 * frame (x along the line, z south).
 */

export interface ShipSpec {
  length: number;
  beam: number;
  /** Keel to deck at the side, amidships. */
  depth: number;
  draught: number;
  /** Engines and bridge aft (a coaster), rather than amidships. */
  aft: boolean;
  /** Her masts' height over the deck, m, if not the usual. */
  mast?: number;
}

/** A ship's line: her name's the next of its names, her funnel and hull its colours. */
export interface ShipIdentity {
  name: string;
  port: string;
  /** By index into the renderer's house flags and funnels. */
  line: number;
}

export interface MooredShip extends ShipIdentity {
  x: number;
  z: number;
  quay: 'north' | 'south';
  spec: ShipSpec;
  /** Her bows west rather than east. */
  west: boolean;
  /** Steam up: her funnel smoking. */
  steaming: boolean;
}

export interface BasinBoat {
  x: number;
  z: number;
  quay: 'north' | 'south';
  /** Facing west. */
  west: boolean;
  owner: number;
  loaded: boolean;
}

/** Hatches, as fractions of a ship's length from her stern. */
export const hatchesOf = (s: ShipSpec): number[] => (s.aft ? [0.42, 0.6, 0.72] : [0.24, 0.34, 0.66, 0.74]);
/** Her deck's height above the keel, at u along her from the stern. */
export const deckAt = (s: ShipSpec, u: number) => s.depth + 0.07 * s.depth * (2 * u - 1) ** 2 + (u > 0.85 ? (u - 0.85) * 4 : 0);

/** A ship's hatch in the docks' frame. */
export function hatchAt(m: MooredShip, u: number): { x: number; z: number } {
  return { x: m.x + (m.west ? -1 : 1) * (u - 0.5) * m.spec.length, z: m.z };
}

const STEAMERS = ['Corinthian', 'Maid of Lorn', 'Baltic Trader', 'Rossendale', 'Kintyre', 'Clan Ruthven', 'Asturian', 'Silverdale', 'Northern Star', 'Goldcrest', 'Lady Margaret', 'Pendennis', 'Tamarisk', 'Ravenspur'];
const COASTERS = ['Sarah Ann', 'Wharfe', 'Kestrel', 'Bessie Grey', 'Curlew', 'Rose of Allen', 'Dunlin', 'Moel Tryfan'];
const PORTS = ['LIVERPOOL', 'GLASGOW', 'HULL', 'LEITH', 'CARDIFF', 'LONDON', 'WHITEHAVEN', 'GOTHENBURG'];

/** A ship's identity, and none twice. */
export function shipIdentity(rng: Rng, aft: boolean, used = new Set<string>()): ShipIdentity {
  const names = (aft ? COASTERS : STEAMERS).filter((n) => !used.has(n));
  const name = pick(rng, names);
  used.add(name);
  return { name: name.toUpperCase(), port: pick(rng, PORTS), line: Math.floor(rng() * 5) };
}

export function planMoorings(docks: Pick<Docks, 'basin' | 'channel'>, rng: Rng): { ships: MooredShip[]; boats: BasinBoat[] } {
  const { basin } = docks;
  const steamer = (length: number): ShipSpec => ({ length, beam: length * 0.145, depth: length * 0.082, draught: length * 0.05, aft: false });
  const used = new Set<string>();
  const moor = (x: number, quay: 'north' | 'south', spec: ShipSpec, steaming: boolean): MooredShip => ({
    x,
    z: quay === 'north' ? basin.z0 + spec.beam / 2 + 0.8 : basin.z1 - spec.beam / 2 - 0.8,
    quay,
    spec,
    west: rng() < 0.5,
    steaming,
    ...shipIdentity(rng, spec.aft, used),
  });
  const ships = [
    moor(basin.x0 + 64, 'north', steamer(range(rng, 86, 96)), true),
    moor(basin.x0 + 196, 'north', steamer(range(rng, 72, 82)), rng() < 0.6),
    moor(basin.x0 + 48, 'south', { length: 52, beam: 8.6, depth: 4.6, draught: 2.9, aft: true }, true),
    moor(basin.x0 + 175, 'south', steamer(range(rng, 78, 88)), rng() < 0.6),
  ];
  // The narrow boats in the gaps between the ships, against the quay and two abreast, in off the canal.
  const boats: BasinBoat[] = [];
  const at = (x: number, quay: 'north' | 'south', abreast: number) => {
    const off = 1.5 + abreast * (BOAT.beam + 0.2);
    boats.push({ x, z: quay === 'north' ? basin.z0 + off : basin.z1 - off, quay, west: rng() < 0.5, owner: Math.floor(rng() * OWNERS), loaded: rng() < 0.6 });
  };
  at(basin.x0 + 134, 'north', 0);
  at(basin.x0 + 133, 'north', 1);
  at(basin.x0 + 258, 'north', 0);
  at(basin.x0 + 281, 'north', 0);
  at(basin.x0 + 280, 'north', 1);
  at(basin.x0 + 104, 'south', 0);
  at(basin.x0 + 103, 'south', 1);
  return { ships, boats };
}

/** How many owners there are for the boats to be of (see the renderer's `boatOwners`). */
export const OWNERS = 16;

/** A narrow boat: seventy feet by seven, m. */
export const BOAT = { length: 21.3, beam: 2.13 } as const;

/** A crane's rails along a quay, in the docks' frame: how far along they go, their middle, and half the portal's span. */
export interface CraneRoad {
  quay: 'north' | 'south';
  x0: number;
  x1: number;
  z: number;
  half: number;
  count: number;
}

export function craneRoads(docks: Pick<Docks, 'basin' | 'channel' | 'roads'>): CraneRoad[] {
  const { basin, channel, roads } = docks;
  return [
    { quay: 'north', x0: basin.x0 + 4, x1: basin.x1 - 4, z: (roads.warehouse + roads.north) / 2, half: 5.75, count: 6 },
    { quay: 'south', x0: basin.x0 + 4, x1: channel.x0 - DOCK.corner - 5, z: roads.south, half: 2.9, count: 4 },
  ];
}

/** The river's level in the basin, for how a ship lies. */
export const keelAt = (s: ShipSpec) => DOCK.waterLevel - s.draught;
