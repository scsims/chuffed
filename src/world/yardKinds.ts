import type { Building, BuildingKind, Chimney, Material, Roof } from './city';
import type { YardKind } from './network';

/**
 * Where things stand in each kind of yard, in the yard's frame: x along the
 * yard (the roads' buffer stops at 260), z away from the main (Road 4 at
 * 13.5, the cart road from 16.5 to 21).
 *
 * - Coal staithes: bins along Road 4, open to the cart road, a merchant's
 *   to every few bays, where wagons were shovelled out and carts filled.
 * - The weighbridge at the cart road's gate, with its office, where every
 *   cart of coal was weighed out.
 * - A goods shed over Road 4 (the large one), or a lock-up shed on a short
 *   dock beside it in a country yard.
 * - A yard crane for heavy loads (timber, machinery, steel).
 * - A cattle dock with limewashed pens behind it.
 * - The stretch of cart road where carts and lorries stand.
 */
export interface YardDressing {
  goodsShed: 'large' | 'lockup' | null;
  /** Runs of staithes, each [x0, x1], in bays of `STAITHE_BAY`. */
  staithes: Array<[number, number]>;
  crane: number | null;
  cattleDock: [number, number] | null;
  /** Where carts stand, [x0, x1]. */
  carts: [number, number];
  /** Where a works's line crosses the cart road, x0 to x1: nothing stands there. */
  worksCrossing?: [number, number];
}

/** A staithe bay's width along the yard, m. */
export const STAITHE_BAY = 4.5;
/** The staithes' depth, from Road 4's side to the cart road. */
export const STAITHES = { z0: 15.3, z1: 17.8, back: 1.1, sides: 1.7 } as const;
/** Carts stand clear of the staithes, out on the cart road. */
export const CART_Z = { open: [17.8, 18.6], byStaithes: [19.0, 19.6] } as const;
/** The weighbridge, in the cart road near where the lane comes in from the level crossing, and its office beside the road. */
export const WEIGHBRIDGE = { x0: 13, x1: 20, z0: 17.2, z1: 20.2, office: { x0: 12.5, x1: 19, z0: 21.4, z1: 24.6 } } as const;

export function yardDressing(kind: YardKind): YardDressing {
  switch (kind) {
    case 'depot':
      return { goodsShed: 'large', staithes: [[30, 102]], crane: 150, cattleDock: null, carts: [26, 182] };
    case 'town':
      // The works's line crosses the cart road beyond the staithes, on its way to the works's gate.
      return { goodsShed: 'large', staithes: [[30, 111]], crane: null, cattleDock: null, carts: [26, 108], worksCrossing: WORKS_CROSSING };
    case 'coal':
      return { goodsShed: null, staithes: [[30, 120], [129, 246]], crane: null, cattleDock: null, carts: [26, 246] };
    case 'country':
      return { goodsShed: 'lockup', staithes: [[60, 96]], crane: 120, cattleDock: [150, 182], carts: [26, 140] };
    case 'marshalling':
      // Nothing for the public: wagons only, sorted for where they go.
      return { goodsShed: null, staithes: [], crane: null, cattleDock: null, carts: [0, 0] };
  }
}

/**
 * The works a town yard's private siding serves, each with what it took in
 * by rail and sent away:
 * - a cotton mill: coal for its boilers, bales in vans; cloth out in vans;
 * - a foundry: pig iron, coke and moulding sand in opens; castings out on
 *   flats and in opens;
 * - a gas works: coal, and plenty of it; coke out in opens, tar in tanks;
 * - a brewery: malt and barley in vans, coal for its coppers; beer out in
 *   vans;
 * - a creamery, in farming country: churns in and butter and cheese out in
 *   vans, coal for its boiler.
 */
export type PrivateWorksKind = 'mill' | 'foundry' | 'gasWorks' | 'brewery' | 'creamery';

export interface PrivateWorks {
  kind: PrivateWorksKind;
  /** 'Mossshaw Mill': the siding's name too, with ' siding'. */
  name: string;
}

export const PRIVATE_WORKS_NAME: Record<PrivateWorksKind, string> = { mill: 'Mill', foundry: 'Foundry', gasWorks: 'Gas Works', brewery: 'Brewery', creamery: 'Creamery' };

/** The town yard's works's crossing of the cart road, x in the yard's frame: kept clear of carts and lamps. */
export const WORKS_CROSSING: [number, number] = [112, 182];

/**
 * The works's buildings and chimney, in the yard's frame (`at` turns a point
 * into the world, `heading` the yard's): along the siding (z = 27), on its
 * far side, the loading side against it.
 */
export function planPrivateWorks(
  kind: PrivateWorksKind,
  at: (x: number, z: number) => { x: number; z: number },
  heading: number,
  tint: number,
): { buildings: Building[]; chimneys: Chimney[] } {
  const buildings: Building[] = [];
  const chimneys: Chimney[] = [];
  // In the yard's frame z is to the left of the heading: a building's depth runs across.
  const put = (x: number, z: number, kind: BuildingKind, length: number, depth: number, height: number, roof: Roof, material: Material, storeys = 1) => {
    buildings.push({ kind, ...at(x, z), length, depth, angle: heading, height, storeys, roof, material, tint });
  };
  const chimney = (x: number, z: number, height: number) => {
    chimneys.push({ ...at(x, z), height, baseRadius: height * 0.055, topRadius: height * 0.03, smoking: true });
  };
  // Clear of the siding: its wagons reach 1.4 m either side of z = 27.
  const near = 31;
  switch (kind) {
    case 'mill':
      put(222, near + 12, 'mill', 72, 24, 21, 'pitched', 'millBrick', 5);
      put(272, near + 6, 'engineHouse', 14, 12, 12, 'pitched', 'millBrick', 2);
      put(272, near + 18, 'works', 18, 12, 6, 'flat', 'sootyBrick');
      chimney(290, near + 16, 55);
      break;
    case 'foundry':
      put(220, near + 11, 'foundry', 62, 22, 11, 'monitor', 'sootyBrick');
      put(275, near + 7, 'shed', 22, 14, 6, 'pitched', 'sootyBrick');
      put(278, near + 22, 'office', 16, 8, 6, 'pitched', 'redBrick', 2);
      chimney(255, near + 26, 34);
      break;
    case 'gasWorks':
      put(222, near + 9, 'retortHouse', 56, 18, 14, 'pitched', 'sootyBrick');
      put(275, near + 6, 'works', 20, 12, 7, 'pitched', 'sootyBrick');
      put(275, near + 20, 'office', 14, 8, 6, 'pitched', 'redBrick', 2);
      chimney(255, near + 22, 40);
      break;
    case 'brewery':
      put(205, near + 10, 'brewhouse', 30, 20, 17, 'pitched', 'redBrick', 4);
      put(250, near + 7, 'maltings', 46, 14, 9, 'pitched', 'redBrick', 3);
      put(282, near + 8, 'store', 18, 16, 8, 'pitched', 'redBrick', 2);
      chimney(222, near + 26, 32);
      break;
    case 'creamery':
      put(214, near + 8, 'store', 44, 15, 7, 'pitched', 'render', 2);
      put(250, near + 6, 'shed', 22, 11, 5, 'pitched', 'render');
      put(275, near + 9, 'office', 14, 8, 6, 'pitched', 'render', 2);
      chimney(243, near + 19, 20);
      break;
  }
  return { buildings, chimneys };
}
