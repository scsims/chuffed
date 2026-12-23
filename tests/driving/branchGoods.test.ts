import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, Timetable, type RailwayEvent, type Vehicle } from '../../src/sim';
import { allYards, depotOf, generateNetwork, workingDay, quayName } from '../../src/world';

const DT = 1 / 30;

describe("the branch's goods", () => {
  it.each([1930, 1, 2, 4, 7, 42, 54])('go out to the yard at its town and home with the same engine, clear of the other trains (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains, diagrams } = workingDay(n);
    const branch = n.branches[0]!;
    const yard = n.places.find((p) => p.kind === 'yard' && p.branch === branch.name)!;
    const depot = depotOf(n).place;
    expect(yard.name).toBe(`${branch.yard.name} Sidings`);
    const out = trains.filter((t) => t.id.startsWith('DL'));
    const home = trains.filter((t) => t.id.startsWith('UL'));
    expect(out.length).toBeGreaterThanOrEqual(1);
    expect(home.length).toBe(out.length);
    for (const [i, a] of out.entries()) {
      const b = home[i]!;
      expect([a.calls[0]!.place, a.calls.at(-1)!.place]).toEqual([depot.id, yard.id]);
      expect([b.calls[0]!.place, b.calls.at(-1)!.place]).toEqual([yard.id, depot.id]);
      // Straight there and back, with nothing to stop for, and time between to see to the wagons.
      for (const t of [a, b]) expect(t.calls.slice(1, -1).every((c) => c.pass !== undefined)).toBe(true);
      expect(b.calls[0]!.depart! - a.calls.at(-1)!.arrive!).toBeGreaterThanOrEqual(90 * 60);
      const turn = diagrams.find((d) => d.trains.includes(a.id))!;
      expect(turn.trains[turn.trains.indexOf(a.id) + 1]).toBe(b.id);
      expect(a.formation.filter((c) => c.for === yard.id).length).toBeGreaterThanOrEqual(9);
      expect(b.formation.filter((c) => c.for === depot.id).length).toBeGreaterThanOrEqual(9);
      // A headway from every other branch train at each place they both pass, the same way.
      for (const t of [a, b]) {
        for (const o of trains) {
          if (o === t || o.route !== 'branch' || o.id[0] !== t.id[0]) continue;
          const apart = t.calls.slice(1, -1).flatMap((c) => {
            const d = n.places.find((p) => p.id === c.place)!.branch && o.calls.find((x) => x.place === c.place);
            return d ? [(d.pass ?? d.arrive ?? d.depart)! - c.pass!] : [];
          });
          for (const d of apart) expect(Math.abs(d)).toBeGreaterThanOrEqual(4 * 60);
          expect(new Set(apart.map(Math.sign)).size).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it.each([1930, 42])('run out into the yard and home into the depot to time, safely, among the others (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains: whole } = workingDay(n);
    const out = whole.find((t) => t.id.startsWith('DL'))!;
    const back = whole.find((t) => t.id.startsWith('UL') && t.enters.time > out.enters.time)!;
    const start = out.enters.time - 60;
    const over = back.calls.at(-1)!.arrive! + 20 * 60;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
    const boxes = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
      ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    ];
    // With the branch's other trains, and those across the country.
    const trains = whole.filter((t) => t.enters.time >= start && t.enters.time < over && (t.route === 'branch' || t.route === n.crossCountry?.description));
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains });
    const mine = new Set([out.id, back.id]);
    const trouble: string[] = [];
    const late = new Map<string, number>();
    const worst = new Map<string, number>();
    const inside = new Set<string>();
    for (let now = start; now < over; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const r of timetable.trains) if (r.refuge?.snapped) trouble.push(`${r.name} put ${r.refuge.snapped}`);
      for (const b of boxes) {
        b.signalman.update(DT);
        for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
      }
      for (const e of railway.drainEvents() as RailwayEvent[]) {
        if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
        if (e.type === 'buffer-impact' && e.speed > 1.5) trouble.push('hard buffer impact');
      }
      for (const e of timetable.drainEvents()) {
        if (e.type === 'cancelled') trouble.push(`cancelled ${e.train.name}`);
        if (e.type === 'gone' && mine.has(e.train.train.id) && e.train.refuge?.phase === 'inside') inside.add(e.train.train.id);
        if (e.type !== 'arrived') continue;
        if (mine.has(e.train.train.id)) late.set(e.train.train.id, e.late);
        else worst.set(e.train.train.id, Math.max(worst.get(e.train.train.id) ?? 0, e.late));
      }
    }
    expect([...new Set(trouble)]).toEqual([]);
    for (const t of [out, back]) {
      expect(inside.has(t.id), `${t.name} inside`).toBe(true);
      expect(late.get(t.id)!, `${t.name}: ${late.get(t.id)}`).toBeLessThan(5 * 60);
    }
    // And none of the others much held up by them.
    expect(Math.max(0, ...worst.values()), JSON.stringify([...worst])).toBeLessThan(5 * 60);
  }, 900_000);
});
