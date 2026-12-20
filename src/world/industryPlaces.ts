import type { Building, City, Structure, Vec2 } from './city';
import { dockToWorld } from './docks';
import type { Network } from './network';

/**
 * Where there's industry to be heard, and what sort: found from what stands
 * there, so that the towns' own mills and furnaces are heard as well as the
 * works at the ends of the mineral branches, and the docks.
 */
export type IndustryKind = 'docks' | 'harbour' | 'colliery' | 'screens' | 'quarry' | 'brickworks' | 'powerStation' | 'furnace' | 'steelworks' | 'mill' | 'foundry' | 'workshop' | 'gasworks' | 'brewery';

export interface IndustryPlace extends Vec2 {
  kind: IndustryKind;
  /** Roughly how far it spreads from its middle, m. */
  radius: number;
}

const BY_STRUCTURE: Partial<Record<Structure['kind'], readonly [IndustryKind, number]>> = {
  headframe: ['colliery', 12],
  screens: ['screens', 14],
  washery: ['screens', 14],
  hopper: ['quarry', 16],
  bricks: ['brickworks', 25],
  coolingTower: ['powerStation', 45],
  tippler: ['powerStation', 15],
  blastFurnace: ['furnace', 18],
  cokeOvens: ['furnace', 25],
  meltingShop: ['steelworks', 45],
};

const BY_BUILDING: Partial<Record<Building['kind'], IndustryKind>> = {
  mill: 'mill',
  foundry: 'foundry',
  works: 'workshop',
  factory: 'workshop',
  retortHouse: 'gasworks',
  brewhouse: 'brewery',
};

/** Nearer than this to another of the same sort, they're heard as one, m. */
const APART = 70;

export function industryPlaces(network: Pick<Network, 'docks' | 'harbour' | 'shore'>, city: Pick<City, 'structures' | 'buildings'>): IndustryPlace[] {
  const out: IndustryPlace[] = [];
  const cells = new Map<string, IndustryPlace[]>();
  const add = (p: IndustryPlace) => {
    const i = Math.floor(p.x / APART);
    const j = Math.floor(p.z / APART);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const q of cells.get(`${p.kind} ${i + di},${j + dj}`) ?? []) {
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d > APART) continue;
          q.radius = Math.max(q.radius, Math.min(APART, d + p.radius));
          return;
        }
      }
    }
    const key = `${p.kind} ${i},${j}`;
    const list = cells.get(key);
    if (list) list.push(p);
    else cells.set(key, [p]);
    out.push(p);
  };
  for (const s of city.structures) {
    const is = BY_STRUCTURE[s.kind];
    if (is) add({ kind: is[0], x: s.x, z: s.z, radius: is[1] });
  }
  for (const b of city.buildings) {
    const kind = BY_BUILDING[b.kind];
    if (kind) add({ kind, x: b.x, z: b.z, radius: Math.min(b.length, b.depth) / 2 });
  }
  // The docks along both quays, and the fishing harbour among its boats.
  const { docks, harbour } = network;
  if (docks) for (const z of [docks.basin.z0, docks.basin.z1]) {
    for (let x = docks.basin.x0 + 55; x < docks.basin.x1 - 30; x += 110) out.push({ kind: 'docks', ...dockToWorld(docks, x, z), radius: 50 });
  }
  for (const { boats } of [harbour, ...(network.shore?.fronts.map((f) => f.harbour) ?? [])].filter((h) => h !== undefined)) {
    // (They lie all along the quay first, and then about the harbour.)
    for (let i = 4; i < boats.length; i += 12) out.push({ kind: 'harbour', x: boats[i]!.x, z: boats[i]!.z, radius: 40 });
  }
  return out;
}
