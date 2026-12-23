import type { ConsistItem } from '../rolling/consists';
import { ORE_HOPPER } from '../rolling/industrial';
import { BOGIE_BOLSTER, CONFLAT, OPEN_WAGON_12T } from '../rolling/stock';
import type { Cargo, Vehicle, VehicleSpec } from '../rolling/Vehicle';
import type { GameTime, TimetabledTrain } from './types';

/**
 * The wagons nobody can see: those a train has taken into the city's goods
 * depot, a branch's yard, or away over the rest of the railway. Each goes on
 * being the same wagon, with what's in it, till there's a train for it: ore
 * off the ships goes out to the steelworks in the hoppers it was landed in,
 * the steel goes from there to a foundry or back to the docks, and a pit's
 * coal to a gasworks or a power station.
 *
 * A train's still made up as it was planned, as long and for the same places;
 * wagons that are waiting take the place of the ones planned that they suit.
 */

/** Off the map to the east: the rest of the railway. */
export const ELSEWHERE = 'elsewhere';

/**
 * Ready to go on this long after it's in, s: through traffic, at the depot;
 * unloaded and loaded again, there or at a branch's yard; and worked back
 * from the rest of the railway.
 */
const SENT_ON = 20 * 60;
const TURNED = 2 * 3600;
const WORKED_BACK = 90 * 60;
/** A train may be this much longer than it was planned, m: a hopper's a little longer than the wagon it takes the place of. */
const LONGER = 3;

interface Stored {
  item: ConsistItem;
  ready: GameTime;
}

export interface StockPlaces {
  /** The docks, where empty hoppers and steel for export are wanted. */
  docks?: string;
  /** The city's goods depot: what comes in for it is unloaded there. */
  depot: string;
  /** Pits' and quarries' names, as on their own wagons: their empties wait at the depot for a trip home. */
  pits: string[];
}

/** Whose wagon it is: the name before its number; none for the company's. */
export const ownerOf = (label: string): string | null => (/^(LMS|GWR)\b/.test(label) ? null : label.replace(/ \d+$/, ''));

const isWagon = (c: { spec: VehicleSpec }) => !c.spec.traction && c.spec.kind !== 'tender' && c.spec.kind !== 'brake-van' && c.spec.capacity > 0;

/** One will do for the other: the same wagon, or another company's covered van or cattle wagon. */
const alike = (a: VehicleSpec, b: VehicleSpec) => a === b || (a.kind === b.kind && (a.kind === 'covered-van' || a.kind === 'cattle-wagon'));

/** A steady number from a label, to choose by. */
const hash = (label: string) => [...label].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** What a wagon goes away with from a town or city yard once it's been unloaded: an owner's goes home empty. */
export function loadedAgain(spec: VehicleSpec, label: string, cargo: Cargo): { load: number; cargo: Cargo } {
  if (spec.kind === 'covered-van' || spec === CONFLAT) return { load: 0.6, cargo: 'merchandise' };
  if (spec.kind === 'cattle-wagon') return { load: 0.3, cargo };
  if (spec === OPEN_WAGON_12T && !ownerOf(label)) return hash(label) % 3 ? { load: 0.5, cargo: 'merchandise' } : { load: 0.7, cargo: 'timber' };
  return { load: 0, cargo };
}

export class WagonStock {
  private readonly stored = new Map<string, Stored[]>();

  constructor(private readonly places: StockPlaces) {}

  /** What's at a place, ready or not. */
  at(place: string): ConsistItem[] {
    return (this.stored.get(place) ?? []).map((s) => s.item);
  }

  /** A train's wagons in at a place, out of sight. `forHere`: those to be unloaded there, the rest going on as they are. */
  put(place: string, vehicles: Vehicle[], now: GameTime, forHere: (v: Vehicle) => boolean = () => false): void {
    const here = this.stored.get(place) ?? [];
    this.stored.set(place, here);
    for (const v of vehicles) {
      if (!isWagon(v)) continue;
      const item: ConsistItem = { spec: v.spec, label: v.label, load: v.load / v.spec.capacity, cargo: v.cargo };
      const turned = forHere(v);
      // (Cattle come to the city, and their wagons go back for more.)
      if (turned) Object.assign(item, v.spec.kind === 'cattle-wagon' && place === this.places.depot ? { load: 0 } : loadedAgain(v.spec, v.label, v.cargo));
      here.push({ item, ready: now + (turned ? TURNED : place === ELSEWHERE ? WORKED_BACK : SENT_ON) });
    }
  }

  /**
   * A train's formation as it's made up: as planned, but for the wagons
   * waiting there that suit it, longest waiting first. `about`: whether a
   * wagon of that label is on the railway already; a planned one that is
   * gets another number.
   */
  makeUp(t: TimetabledTrain, now: GameTime, about: (label: string) => boolean = () => false): ConsistItem[] {
    const place = t.enters.place ?? ELSEWHERE;
    const waiting = this.stored.get(place) ?? [];
    const length = (items: ConsistItem[]) => items.reduce((s, c) => s + c.spec.lengthOverBuffers, 0);
    const most = length(t.formation) + LONGER;
    let formation = [...t.formation];
    const drawn = new Set<ConsistItem>();
    for (const s of [...waiting]) {
      if (s.ready > now) continue;
      const best = formation
        .filter((c) => isWagon(c) && !drawn.has(c))
        .map((slot) => ({ slot, score: this.suits(s.item, slot, t, place) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)[0];
      if (!best) continue;
      const { slot } = best;
      const item: ConsistItem = { ...slot, ...s.item };
      const next = formation.map((c) => (c === slot ? item : c));
      // A long one takes the room of another for the same place.
      if (length(next) > most) {
        const other = next.findIndex((c) => c !== item && isWagon(c) && !drawn.has(c) && c.for === slot.for && c.through === slot.through);
        if (other >= 0) next.splice(other, 1);
      }
      if (length(next) > most) continue;
      formation = next;
      drawn.add(item);
      waiting.splice(waiting.indexOf(s), 1);
    }
    // No two wagons of a number.
    const taken = new Set([...this.stored.values()].flat().map((s) => s.item.label));
    for (const c of drawn) taken.add(c.label);
    return formation.map((c) => {
      if (!isWagon(c) || drawn.has(c)) return c;
      let { label } = c;
      while (taken.has(label) || about(label)) label = label.replace(/\d+$/, (d) => `${Number(d) + 1}`);
      taken.add(label);
      return label === c.label ? c : { ...c, label };
    });
  }

  /** How well a wagon suits a train in a planned one's place: 0, not at all. */
  private suits(w: ConsistItem, slot: ConsistItem, t: TimetabledTrain, place: string): number {
    const full = w.load > 0;
    const owner = ownerOf(w.label);
    const slotOwner = ownerOf(slot.label);
    const same = alike(w.spec, slot.spec) && full === slot.load > 0;
    // A trip: what its works sends or wants, and nothing else; a pit's empties in its own wagons.
    if (t.kind === 'mineral') return same && w.cargo === slot.cargo && (full || owner === slotOwner) ? 2 : 0;
    const steel = w.spec === BOGIE_BOLSTER && w.cargo === 'steel' && full;
    const emptyHopper = w.spec === ORE_HOPPER && !full;
    if (w.spec === ORE_HOPPER && full) return 0;
    if (slot.through) {
      // On to the rest of the railway: what nobody on the line has a use for.
      if (steel || emptyHopper) return 3;
      return !full && owner !== null && !this.places.pits.includes(owner) ? 2 : 0;
    }
    if (slot.for !== undefined && slot.for === this.places.docks) return steel || emptyHopper ? 3 : 0;
    if (emptyHopper) return 0;
    // Steel's for a foundry.
    if (steel) return slot.trade === 'foundry' ? 3 : 0;
    // Empty bolsters, back to the depot for the steelworks.
    if (w.spec === BOGIE_BOLSTER && !full) return place === ELSEWHERE && slot.for === this.places.depot ? 2 : 0;
    const coal = w.spec === OPEN_WAGON_12T && w.cargo === 'coal' && full;
    if (!same) return 0;
    // Coal for the works on a yard's siding before a merchant's.
    if (slot.siding) return w.spec !== OPEN_WAGON_12T || w.cargo === slot.cargo ? (coal ? 3 : 1) : 0;
    // Any owner's empties are like any other's; loads, coal for coal, and goods for goods.
    if (!full) return (owner === null) === (slotOwner === null) ? 2 : 0;
    if (coal !== (slot.spec === OPEN_WAGON_12T && (slot.cargo ?? 'coal') === 'coal')) return 0;
    return w.cargo === slot.cargo ? 2 : 1;
  }
}
