import { describe, expect, it } from 'vitest';
import { RECEPTION_ROADS } from '../../src/sim';
import { depotOf, generateNetwork, marshallingRoads, THROUGH_LENGTH, workingDay } from '../../src/world';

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
    const goods = trains.filter((t) => t.kind === 'goods' && t.route !== 'branch');
    expect(goods.length).toBeGreaterThanOrEqual(4);
    const yards = n.places.filter((p) => p.kind === 'yard' && !p.branch).map((p) => p.id);
    // The goods yards the pick-up goods serve: not the marshalling yard, which they pass (or refuge in).
    const marshalling = new Set(n.yards.filter((y) => y.kind === 'marshalling').map((y) => `${y.name} Sidings`));
    const goodsYards = n.places.filter((p) => p.kind === 'yard' && !p.branch && !marshalling.has(p.name)).map((p) => p.id);
    const depot = depotOf(n).place;
    const sorting = n.places.find((p) => marshalling.has(p.name))!;
    const roads = marshallingRoads(n);
    const docks = n.places.find((p) => p.kind === 'docks')!.id;
    // The docks's goods, out of the marshalling yard, by way of the quays.
    expect(goods.some((g) => g.id.startsWith('UQ'))).toBe(true);
    for (const g of goods) {
      const through = g.id.startsWith('UT');
      // Made up in the marshalling yard: away east, calling at the yards beyond it; or back towards the city, into the depot.
      const toDocks = g.id.startsWith('UQ');
      const made = g.id.startsWith('DM') || g.id.startsWith('UM') || toDocks;
      const beyond = n.places.filter((p) => goodsYards.includes(p.id) && p.chainage > sorting.chainage).map((p) => p.id);
      const short = n.places.filter((p) => goodsYards.includes(p.id) && p.chainage < sorting.chainage).map((p) => p.id);
      // Into a yard on the way out of the way: not the depot it's made up in, or goes into at the end.
      const refuge = (c: (typeof g.calls)[number]) => c.work.some((w) => w.type === 'refuge') && c.arrive !== undefined && c.depart !== undefined;
      // It starts in the depot, the yard beside the terminus, or goes into it at the end, over the crossover.
      // A through goods goes into the marshalling yard at the end, to leave its train there for sorting.
      if (made) expect(g.calls[0]).toMatchObject({ place: sorting.id, work: [{ type: 'refuge', start: true, makeUp: {} }] });
      else if (g.id[0] === 'D') expect(g.calls[0]).toMatchObject({ place: depot.id, work: [{ type: 'refuge', start: true }] });
      if (through) {
        expect(g.calls.at(-1)).toMatchObject({ place: sorting.id, work: [{ type: 'refuge', over: {}, receive: true }] });
        expect(g.calls.at(-1)!.depart).toBeUndefined();
      } else if (g.id[0] === 'U') {
        expect(g.calls.at(-1)).toMatchObject({ place: depot.id, work: [{ type: 'refuge', over: {} }] });
        expect(g.calls.at(-1)!.depart).toBeUndefined();
      }
      expect(g.calls.filter((c) => c.place === (through || g.id.startsWith('DM') ? sorting.id : depot.id))).toHaveLength(1);
      // Nobody waits in the marshalling yard's neck.
      expect(g.calls.some((c) => c.place === sorting.id && refuge(c))).toBe(false);
      const calls = g.calls.filter((c) => c.arrive !== undefined && yards.includes(c.place) && c.place !== depot.id && c.place !== sorting.id && !refuge(c));
      if (through) {
        // Short enough to set back over the crossover at the marshalling yard without passing the Down starter.
        expect(g.formation.reduce((a, c) => a + c.spec.lengthOverBuffers, 0)).toBeLessThanOrEqual(THROUGH_LENGTH);
        // Wagons for every goods yard and the docks, mixed, each labelled with its road in the marshalling yard; the van for the vans' road.
        expect(calls).toEqual([]);
        expect(new Set(g.formation.filter((v) => v.for).map((v) => v.for))).toEqual(new Set([...goodsYards, docks]));
        for (const v of g.formation.filter((v) => v.for)) expect(v.sortTo).toBe(roads.place.get(v.for!) ?? roads.other);
        expect(g.formation[0]).toMatchObject({ spec: { kind: 'brake-van' }, sortTo: roads.vans });
      } else if (made) {
        // Its cuts off the roads for its yards: the Down goods's for those beyond, called at in order, each next to the
        // engine in turn, after a van and what's for further afield; the Up's for those back towards the city, and a van last.
        const w = g.calls[0]!.work[0]!;
        const makeUp = w.type === 'refuge' ? w.makeUp! : undefined;
        const mine = toDocks ? [docks] : g.id[0] === 'D' ? beyond : short;
        expect(makeUp!.roads.filter((r) => r.place).map((r) => r.place).sort()).toEqual([...mine].sort());
        for (const r of makeUp!.roads) expect(r.road + 1).toBe(r.place ? roads.place.get(r.place) : roads.other);
        expect(makeUp!.vans + 1).toBe(roads.vans);
        if (g.id[0] === 'D') {
          expect(calls.map((c) => c.place)).toEqual(beyond);
          expect(makeUp!.roads.filter((r) => r.place).map((r) => r.place)).toEqual([...beyond].reverse());
          expect(makeUp!.roads[0]).toEqual({ road: roads.other - 1 });
          expect(makeUp!.van).toBe('first');
          expect(makeUp!.stow).toBeUndefined();
        } else {
          expect(calls).toEqual([]);
          expect(makeUp).toMatchObject({ van: 'last', stow: RECEPTION_ROADS - 1 });
          expect(g.calls.some((c) => c.place === docks && c.arrive !== undefined)).toBe(toDocks);
        }
        expect(new Set(g.formation.filter((v) => v.for).map((v) => v.for))).toEqual(new Set(mine));
      } else if (g.id[0] === 'U') {
        // The yards all lie off the Down main: an Up goods stops at one only to refuge, and brings traffic for the depot.
        expect(calls).toEqual([]);
        expect(g.formation.filter((v) => v.for).every((v) => v.for === depot.id)).toBe(true);
        expect(g.formation.filter((v) => v.for).length).toBeGreaterThanOrEqual(2 * goodsYards.length);
      } else if (g.id.startsWith('DC')) {
        // One that collects calls at every yard but the depot for what it's done with: it has nothing for any of them,
        // and stands short of the yard's home signal while its engine goes in.
        expect(calls.length).toBe(goodsYards.length - 1);
        expect(g.formation.some((v) => v.for)).toBe(false);
        expect(g.formation[0]!.spec.kind).toBe('brake-van');
        for (const c of calls) expect(c.work).toMatchObject([{ type: 'collect' }]);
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

  it.each([1930, 42, 7])('sends what the through goods bring on from the marshalling yard, both ways, once each is sorted (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const through = trains.filter((t) => t.id.startsWith('UT')).map((t) => t.calls.at(-1)!.arrive!);
    const made = trains.filter((t) => t.id.startsWith('DM') || t.id.startsWith('UM'));
    expect(made.some((t) => t.id[0] === 'D')).toBe(true);
    expect(made.some((t) => t.id[0] === 'U')).toBe(true);
    const DAY = 24 * 3600;
    const away = (t: (typeof made)[number]) => t.calls[0]!.depart!;
    for (const t of made) {
      // Begun an hour before its time, its pilot's had the yard for two and a half hours sorting what came in last.
      expect(away(t) - t.enters.time).toBe(60 * 60);
      const since = Math.min(...through.map((x) => (away(t) - x + DAY) % DAY));
      expect(since).toBeGreaterThanOrEqual(2.5 * 3600 + 60 * 60);
      // Not within three hours of another the same way.
      for (const o of made.filter((o) => o !== t && o.id[0] === t.id[0])) {
        const gap = Math.abs(away(o) - away(t)) % DAY;
        expect(Math.min(gap, DAY - gap)).toBeGreaterThanOrEqual(3 * 3600);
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
        // (A branch's goods ends in a yard, and its engine goes on from there.)
        where = terminus || (t.kind === 'goods' && t.route === 'branch') ? last.place : 'east';
        free = (last.arrive ?? last.pass ?? 0) + 20 * 60;
      }
    }
    // A passenger set stays with its engine, turned each trip.
    const busy = diagrams.find((d) => byId.get(d.trains[0]!)!.kind === 'stopping' && d.trains.length >= 3)!;
    const [a, b] = busy.trains.map((id) => byId.get(id)!.formation.filter((c) => !c.spec.traction && !c.label.startsWith('LMS tender')).map((c) => c.label));
    expect(b).toEqual([...a!].reverse());
  });
});
