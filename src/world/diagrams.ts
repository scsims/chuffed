import { engineAtFront, engineLabel, type ConsistItem, type GameTime, type TimetabledTrain, type VehicleSpec } from '../sim';
import type { Network } from './network';

/**
 * Engine diagrams: the day's work for each engine, as the shed planned it.
 * An engine that brings a train in to a terminus runs round its coaches and
 * takes them out again on the next train of its kind after a turnround; one
 * that runs off the east end of the line, to the rest of the railway, comes
 * back on a later train from there. Engines start the day off shed as
 * they're first wanted.
 *
 * Each train's formation is then its diagram's: the same engine, and for a
 * passenger train the same set of coaches, turned end for end each trip
 * (the engine having run round them), so the engine that brings the 13.15 in
 * is the one seen taking the 14.00 out.
 */

export interface Diagram {
  /** 'Turn 3'. */
  id: string;
  engine: string;
  spec: VehicleSpec;
  /** The trains it works, in order, by id. */
  trains: string[];
}

/** Time at a terminus between arriving and leaving again: run round, water, clean the fire, s. */
const TURNROUND = 30 * 60;
/** Beyond the east end, the run on to wherever it's going, turnround, and back, s. */
const AWAY = 50 * 60;
const DAY = 24 * 3600;

/** The engine and its tender, at the front of a formation. */
const engineEnd = (c: ConsistItem) => !!c.spec.traction || c.label.startsWith('LMS tender');


export function planDiagrams(trains: TimetabledTrain[], network: Network): Diagram[] {
  /** Trains whose engines can be swapped between: the classes the shed puts on each kind. */
  // (The trains across the country are the branch's town's shed's, which has engines and coaches of its own for them.)
  // (A yard's fish vans are its own too, and the engine that brings them back takes them out again.)
  const fromYard = (t: TimetabledTrain) => t.kind === 'parcels' && yards.has((t.id[0] === 'D' ? t.enters.place : t.calls.at(-1)!.place) ?? '');
  const yards = new Set(network.places.filter((p) => p.kind === 'yard').map((p) => p.id));
  const group = (t: TimetabledTrain) => (/^[DU]W/.test(t.id) ? 'excursion' : /^[DU]Z/.test(t.id) ? 'special' : fromYard(t) ? 'perishables' : network.crossCountry && t.route === network.crossCountry.description ? 'cross-country' : t.kind);
  const termini = new Set(network.places.filter((p) => p.kind === 'terminus').map((p) => p.id));
  /** Where a train starts and ends: a terminus, the yard a branch's goods goes into, or the east end. */
  const startOf = (t: TimetabledTrain) => t.enters.place ?? 'east';
  const endOf = (t: TimetabledTrain) => {
    const last = t.calls.at(-1)!;
    if ((t.kind === 'goods' && t.route === 'branch') || (fromYard(t) && yards.has(last.place) && last.arrive !== undefined)) return last.place;
    return termini.has(last.place) && last.arrive !== undefined ? last.place : 'east';
  };
  const lastTime = (t: TimetabledTrain): GameTime => {
    const c = t.calls.at(-1)!;
    return c.arrive ?? c.pass ?? c.depart ?? t.enters.time;
  };

  /** When its engine's ready for another, after a train. */
  const freeAfter = (t: TimetabledTrain): GameTime => lastTime(t) + (endOf(t) === 'east' ? AWAY : TURNROUND);
  const byId = new Map(trains.map((t) => [t.id, t]));
  const diagrams: Array<Diagram & { set: ConsistItem[]; free: { at: string; from: GameTime } }> = [];
  const used = new Set<string>();
  for (const t of [...trains].sort((a, b) => a.enters.time - b.enters.time)) {
    const at = startOf(t);
    // The engine that's waited longest there, of the right kind; and back in time for its first train tomorrow, the
    // same every day, if this one runs past midnight.
    const ready = diagrams
      .filter((d) => d.free.at === at && d.free.from <= t.enters.time && group(byId.get(d.trains[0]!)!) === group(t) && freeAfter(t) <= byId.get(d.trains[0]!)!.enters.time + DAY)
      .sort((a, b) => a.free.from - b.free.from)[0];
    let d = ready;
    if (!d) {
      // A fresh engine off shed: the class the train was made up with, numbered so no two share a number.
      const engine = t.formation.find((c) => c.spec.traction)!;
      let label = engine.label;
      for (let n = 0; used.has(label); n++) label = engineLabel(engine.spec, n);
      used.add(label);
      // The set, front first (the engine's end first).
      const set = t.formation.filter((c) => !engineEnd(c)).reverse();
      d = { id: `Turn ${diagrams.length + 1}`, engine: label, spec: engine.spec, trains: [], set, free: { at, from: 0 } };
      diagrams.push(d);
    } else if (t.kind !== 'goods' && t.kind !== 'mineral' && !fromYard(t)) {
      // Run round: the set turned end for end.
      d.set = [...d.set].reverse();
    }
    d.trains.push(t.id);
    // A goods's (or a mineral trip's) wagons are its own: only the engine is the diagram's.
    // (Loaded as this train is, though: the fish vans go back empty.)
    const own = new Map(t.formation.map((c) => [c.label, c.load]));
    const set = t.kind === 'goods' || t.kind === 'mineral' || fromYard(t) ? t.formation.filter((c) => !engineEnd(c)) : [...d.set].reverse().map((c) => (own.get(c.label) !== undefined ? { ...c, load: own.get(c.label)! } : c));
    t.formation = [...set, ...engineAtFront(d.spec, d.engine)];
    d.free = { at: endOf(t), from: freeAfter(t) };
  }
  return diagrams.map(({ id, engine, spec, trains: ids }) => ({ id, engine, spec, trains: ids }));
}
