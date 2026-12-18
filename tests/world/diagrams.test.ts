import { describe, expect, it } from 'vitest';
import { depotOf, generateNetwork, marshallingRoads, workingDay } from '../../src/world';

describe('the generated day', () => {
  it.each([1930, 42, 7])('is the same each time from the same seed, in one of the patterns (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const a = workingDay(n);
    const b = workingDay(n);
    expect(a.pattern).toEqual(b.pattern);
    expect(a.trains.map((t) => [t.id, t.formation.map((c) => c.label)])).toEqual(b.trains.map((t) => [t.id, t.formation.map((c) => c.label)]));
    expect([30, 60]).toContain(a.pattern.stoppers);
  }, 30000);

  it('differs between seeds', () => {
    const days = [1930, 42, 7, 1].map((s) => workingDay(generateNetwork(s)).pattern);
    expect(new Set(days.map((p) => JSON.stringify(p))).size).toBeGreaterThan(1);
  }, 30000);

  it.each([1930, 42, 7])('paths each goods clear of every other train between refuges: a Down goods calling at the yards with wagons labelled for each, an Up goods with traffic for the depot (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const goods = trains.filter((t) => t.kind === 'goods');
    expect(goods.length).toBeGreaterThanOrEqual(4);
    const yards = n.places.filter((p) => p.kind === 'yard').map((p) => p.id);
    // The goods yards the pick-up goods serve: not the marshalling yard, which they pass (or refuge in).
    const marshalling = new Set(n.yards.filter((y) => y.kind === 'marshalling').map((y) => `${y.name} Sidings`));
    const goodsYards = n.places.filter((p) => p.kind === 'yard' && !marshalling.has(p.name)).map((p) => p.id);
    const depot = depotOf(n).place;
    const sorting = n.places.find((p) => marshalling.has(p.name))!;
    const roads = marshallingRoads(n);
    for (const g of goods) {
      const through = g.id.startsWith('UT');
      // Into a yard on the way out of the way: not the depot it's made up in, or goes into at the end.
      const refuge = (c: (typeof g.calls)[number]) => c.work.some((w) => w.type === 'refuge') && c.arrive !== undefined && c.depart !== undefined;
      // It starts in the depot, the yard beside the terminus, or goes into it at the end, over the crossover.
      // A through goods goes into the marshalling yard at the end, to leave its train there for sorting.
      if (g.id[0] === 'D') expect(g.calls[0]).toMatchObject({ place: depot.id, work: [{ type: 'refuge', start: true }] });
      else if (through) {
        expect(g.calls.at(-1)).toMatchObject({ place: sorting.id, work: [{ type: 'refuge', over: {}, receive: true }] });
        expect(g.calls.at(-1)!.depart).toBeUndefined();
      } else {
        expect(g.calls.at(-1)).toMatchObject({ place: depot.id, work: [{ type: 'refuge', over: {} }] });
        expect(g.calls.at(-1)!.depart).toBeUndefined();
      }
      expect(g.calls.filter((c) => c.place === (through ? sorting.id : depot.id))).toHaveLength(1);
      // Nobody waits in the marshalling yard's neck.
      expect(g.calls.some((c) => c.place === sorting.id && refuge(c))).toBe(false);
      const calls = g.calls.filter((c) => c.arrive !== undefined && yards.includes(c.place) && c.place !== depot.id && c.place !== sorting.id && !refuge(c));
      if (through) {
        // Wagons for every goods yard, mixed, each labelled with its road in the marshalling yard; the van for the vans' road.
        expect(calls).toEqual([]);
        expect(new Set(g.formation.filter((v) => v.for).map((v) => v.for))).toEqual(new Set(goodsYards));
        for (const v of g.formation.filter((v) => v.for)) expect(v.sortTo).toBe(roads.place.get(v.for!) ?? roads.other);
        expect(g.formation[0]).toMatchObject({ spec: { kind: 'brake-van' }, sortTo: roads.vans });
      } else if (g.id[0] === 'U') {
        // The yards all lie off the Down main: an Up goods stops at one only to refuge, and brings traffic for the depot.
        expect(calls).toEqual([]);
        expect(g.formation.filter((v) => v.for).every((v) => v.for === depot.id)).toBe(true);
        expect(g.formation.filter((v) => v.for).length).toBeGreaterThanOrEqual(2 * goodsYards.length);
      } else {
        // A Down goods calls at every yard but the depot.
        expect(calls.length).toBe(goodsYards.length - 1);
        for (const c of calls) {
          const count = g.formation.filter((v) => v.for === c.place).length;
          expect(count).toBeGreaterThanOrEqual(2);
          // It puts its own wagons off, into the yard off the Down main.
          expect(c.work).toMatchObject([{ type: 'detach', vehicles: 'front', count, road: 'Road 1' }]);
          expect(c.work[0]!.type === 'detach' && c.work[0]!.yard !== undefined).toBe(true);
        }
        // Those for the first call next to the engine (the formation is listed rear first).
        const wagons = g.formation.filter((v) => v.for);
        expect(wagons.at(-1)!.for).toBe(calls[0]!.place);
        expect(wagons[0]!.for).toBe(calls.at(-1)!.place);
      }
      // A refuge comes out later than it goes in: never at a Down goods's last yard.
      for (const r of g.calls.filter(refuge)) {
        const w = r.work[0]!;
        expect(w.type === 'refuge' && w.over !== undefined).toBe(g.id[0] === 'U');
        // A Down goods's follows its call at the yard; an Up goods runs straight in.
        const at = g.calls.indexOf(r);
        if (g.id[0] === 'D') expect(g.calls[at - 1]!.place).toBe(r.place);
        expect(r.depart! - r.arrive!).toBeGreaterThan(0);
      }
      // Never within four minutes of another train on its line at any place they share, nor passing one but in a refuge
      // (its own, or the other's).
      const line = g.id[0];
      for (const o of trains.filter((t) => t !== g && t.id[0] === line)) {
        let order = 0;
        for (const c of g.calls) {
          if (refuge(c) || o.calls.some((x) => x.place === c.place && refuge(x))) {
            order = 0;
            continue;
          }
          const oc = o.calls.find((x) => x.place === c.place);
          if (!oc) continue;
          for (const [mine, theirs] of [
            [c.arrive ?? c.pass, oc.arrive ?? oc.pass],
            [c.depart ?? c.pass, oc.depart ?? oc.pass],
          ]) {
            if (mine === undefined || theirs === undefined) continue;
            expect(Math.abs(mine - theirs)).toBeGreaterThanOrEqual(4 * 60);
            const s = Math.sign(mine - theirs);
            if (order) expect(s).toBe(order);
            order = s;
          }
        }
      }
    }
  });

  it.each([1930, 42])('works every train by a diagram: one engine to a train, never in two places, turning round in time (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains, diagrams } = workingDay(n);
    const byId = new Map(trains.map((t) => [t.id, t]));
    expect(diagrams.flatMap((d) => d.trains).sort()).toEqual(trains.map((t) => t.id).sort());
    expect(new Set(diagrams.map((d) => d.engine)).size).toBe(diagrams.length);
    // Far fewer engines than trains: they come back for more.
    expect(diagrams.length).toBeLessThan(trains.length / 4);
    // Nor from one day to the next: the last train's done before the first goes out again.
    for (const d of diagrams) {
      const [first, last] = [trains.find((t) => t.id === d.trains[0])!, trains.find((t) => t.id === d.trains.at(-1))!];
      const c = last.calls.at(-1)!;
      expect(c.arrive ?? c.pass!, d.id).toBeLessThan(first.enters.time + 24 * 3600);
    }
    for (const d of diagrams) {
      let free = -Infinity;
      let where: string | null = null;
      for (const id of d.trains) {
        const t = byId.get(id)!;
        expect(t.formation.filter((c) => c.spec.traction).map((c) => c.label)).toEqual([d.engine]);
        expect(t.enters.time).toBeGreaterThanOrEqual(free);
        // It starts where the last one left it.
        if (where) expect(t.enters.place ?? 'east').toBe(where);
        const last = t.calls.at(-1)!;
        const terminus = n.places.find((p) => p.id === last.place)?.kind === 'terminus' && last.arrive !== undefined;
        where = terminus ? last.place : 'east';
        free = (last.arrive ?? last.pass ?? 0) + 20 * 60;
      }
    }
    // A passenger set stays with its engine, turned each trip.
    const busy = diagrams.find((d) => byId.get(d.trains[0]!)!.kind === 'stopping' && d.trains.length >= 3)!;
    const [a, b] = busy.trains.map((id) => byId.get(id)!.formation.filter((c) => !c.spec.traction && !c.label.startsWith('LMS tender')).map((c) => c.label));
    expect(b).toEqual([...a!].reverse());
  });
});
