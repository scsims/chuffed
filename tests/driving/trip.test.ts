import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildYardBox, MineralSidings, Railway, Timetable, type RailwayEvent, type TimetableEvent } from '../../src/sim';
import { generateNetwork, mineralSidingsSpec, workingDay } from '../../src/world';

const DT = 1 / 30;

describe('the mineral trips', () => {
  it.each([1930, 42, 7])('times two a day to each works, out and back clear of the other trains (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains, diagrams } = workingDay(n);
    for (const m of n.minerals) {
      const trips = trains.filter((t) => t.kind === 'mineral' && t.route === m.description);
      expect(trips, m.name).toHaveLength(2);
      for (const t of trips) {
        const at = t.calls.find((c) => c.work.some((w) => w.type === 'exchange'))!;
        expect(at.name).toBe(m.name);
        expect(at.depart! - at.arrive!).toBeGreaterThanOrEqual(20 * 60);
        // Worked by an engine of the day's diagrams, its wagons its own.
        expect(diagrams.some((d) => d.trains.includes(t.id))).toBe(true);
        expect(t.formation.filter((c) => c.for === at.place).length).toBeGreaterThan(5);
      }
      // One engine in steam: the second doesn't go up the branch before the first is off it.
      const [a, b] = trips;
      const off = a!.calls.find((c) => c.place === a!.calls.find((x) => x.work.length)!.place && c.depart !== undefined)!;
      expect(b!.calls[0]!.depart!).toBeGreaterThan(off.depart!);
    }
  });

  it.each([1930, 42])('runs out to the works, swaps its wagons and brings the others back to the terminus (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const m = n.minerals[0]!;
    const trip = trains.find((t) => t.kind === 'mineral' && t.route === m.description)!;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
    const boxes = [
      ...n.yards.map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...n.minerals.map((x) => buildJunctionBox(railway, x.layout, x.junction, { ...describe, branch: x.description })),
    ];
    const spec = mineralSidingsSpec(n, m);
    const sidings = new MineralSidings(railway, spec);
    const waiting = new Set(spec.waiting.map((w) => w.label));
    const brought = new Set(trip.formation.filter((c) => c.for).map((c) => c.label));
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [trip], sidings: [sidings] });
    const events: TimetableEvent[] = [];
    const rail: RailwayEvent[] = [];
    const end = trip.calls.at(-1)!.arrive! + 20 * 60;
    let snapped = false;
    let backwards = false;
    for (let now = trip.enters.time - 60; now < end; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) b.signalman.update(DT);
      events.push(...timetable.drainEvents());
      rail.push(...railway.drainEvents());
      const r = timetable.running[0];
      if (r?.exchange?.snapped) snapped = true;
      if (r?.driver.backwards) backwards = true;
      if (events.some((e) => e.type === 'gone')) break;
    }
    const log = events.map((e) => `${e.type} ${'call' in e ? e.call.name : ''} ${'late' in e ? Math.round(e.late) : ''}`).join('\n');
    expect(snapped, log).toBe(false);
    expect(backwards).toBe(true);
    // At the works on time, away on time, and in to the terminus not much behind.
    const at = (type: string, name: string) => events.find((e) => e.type === type && 'call' in e && e.call.name === name) as { late: number } | undefined;
    expect(at('arrived', m.name)?.late, log).toBeLessThan(5 * 60);
    expect(at('departed', m.name)?.late, log).toBeLessThan(60);
    expect(at('arrived', trip.calls.at(-1)!.name)?.late, log).toBeLessThan(10 * 60);
    expect(rail.filter((e) => e.type === 'coupling-broken'), log).toEqual([]);
    // It took the waiting wagons away (gone with it at the terminus); what it brought stands on Road 1.
    expect(railway.vehicles.some((v) => waiting.has(v.label))).toBe(false);
    const road1 = n.track.segment(spec.road1).name;
    const left = railway.vehicles.filter((v) => brought.has(v.label));
    expect(left).toHaveLength(brought.size);
    expect(left.every((v) => n.track.segment(v.position.seg) === n.track.segment(spec.road1))).toBe(true);
    expect(road1).toBe('Road 1');
    // And once it's gone, the works has them loaded and waiting in Road 3 for the next.
    timetable.update(30, end + 60, null);
    expect(left.every((v) => v.position.seg === spec.road3Stand.seg)).toBe(true);
    expect(left.filter((v) => v.spec.kind !== 'brake-van').every((v) => Math.abs(v.load - v.spec.capacity * spec.load) < 1e-6)).toBe(true);
  }, 120_000);
});
