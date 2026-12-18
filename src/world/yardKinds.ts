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
}

/** A staithe bay's width along the yard, m. */
export const STAITHE_BAY = 4.5;
/** The staithes' depth, from Road 4's side to the cart road. */
export const STAITHES = { z0: 15.3, z1: 17.8, back: 1.1, sides: 1.7 } as const;
/** Carts stand clear of the staithes, out on the cart road. */
export const CART_Z = { open: [17.8, 18.6], byStaithes: [19.0, 19.6] } as const;
/** The weighbridge and its office, at the cart road's gate. */
export const WEIGHBRIDGE = { x0: 13, x1: 20, z0: 17.2, z1: 20.2, office: { x0: 4, x1: 10, z0: 17, z1: 20.6 } } as const;

export function yardDressing(kind: YardKind): YardDressing {
  switch (kind) {
    case 'depot':
      return { goodsShed: 'large', staithes: [[30, 102]], crane: 150, cattleDock: null, carts: [26, 182] };
    case 'town':
      return { goodsShed: 'large', staithes: [[30, 129]], crane: null, cattleDock: null, carts: [26, 182] };
    case 'coal':
      return { goodsShed: null, staithes: [[30, 120], [129, 246]], crane: null, cattleDock: null, carts: [26, 246] };
    case 'country':
      return { goodsShed: 'lockup', staithes: [[60, 96]], crane: 120, cattleDock: [150, 182], carts: [26, 140] };
  }
}
