import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, SwingBridge, Timetable, type RailwayEvent } from '../../src/sim';
import { allYards, bookedPast, dayTimetable, generateNetwork, mulberry32, Shipping, quayName } from '../../src/world';

const DT = 1 / 30;
// The hour from 07.40: DB0815 goes out along the branch, UB0745 and UB0845 come back from it.

describe('the day timetable', () => {
  it('books every train in order, at whole minutes, calling where it stops and passing the rest', () => {
    const n = generateNetwork(1930);
    const day = dayTimetable(n);
    expect(new Set(day.map((t) => t.id)).size).toBe(day.length);
    expect(day.filter((t) => t.kind === 'express').length).toBeGreaterThan(20);
    for (const t of day) {
      const times = t.calls.flatMap((c) => [c.arrive, c.depart, c.pass].filter((x): x is number => x !== undefined));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      for (const x of times) expect(x % 60).toBe(0);
      for (const c of t.calls) expect(c.at).toBeDefined();
    }
    // The stopping trains call at every station; the expresses only at a through town's large one, if there is one.
    const stations = n.places.filter((p) => p.kind === 'station' && !p.branch).length;
    for (const t of day.filter((x) => x.kind === 'stopping' && !x.route)) expect(t.calls.filter((c) => c.arrive !== undefined && c.place !== n.places[0]!.id).length).toBe(stations);
    const large = n.stations.filter((s) => s.large).map((s) => s.name);
    expect(large.length).toBe(n.towns.some((t) => t.kind === 'through') ? 1 : 0);
    for (const t of day.filter((x) => x.kind === 'express')) {
      expect(t.calls.filter((c) => c.pass !== undefined).length).toBe(stations - large.length);
      expect(t.calls.filter((c) => c.arrive !== undefined && c.place !== n.places[0]!.id).map((c) => c.name)).toEqual(large);
    }
    // Branch trains: hourly each way, between the two termini by the junction, calling at the village on the way.
    const village = n.places.find((p) => p.kind === 'station' && p.branch)!;
    const branch = day.filter((t) => t.route === 'branch' && t.kind === 'stopping');
    const ends = n.places.filter((p) => p.kind === 'terminus').map((p) => p.id);
    expect(branch.length).toBe(2 * 16);
    for (const t of branch) {
      expect(ends).toContain(t.calls[0]!.place);
      expect(ends).toContain(t.calls.at(-1)!.place);
      expect(t.calls[0]!.place).not.toBe(t.calls.at(-1)!.place);
      expect(t.calls.filter((c) => c.pass !== undefined).map((c) => c.name).sort()).toEqual(n.junctions.filter((j) => j.name !== n.crossCountry?.junctions.main).map((j) => j.name).sort());
      expect(t.calls.some((c) => c.place === village.id && c.arrive !== undefined && c.depart !== undefined)).toBe(true);
    }
  });

  // (Seed 4's line climbs to a great bridge, its swing span opened between the trains for the ships.)
  it.each([1930, 42, 4])('runs an hour of the morning to time, safely, never leaving early (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const boxes: Array<Pick<SwingBridge, 'box' | 'signalman'>> = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, y.name, { describe: (v) => timetable?.routeOf(v) })),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, { describe: (v) => timetable?.routeOf(v) })),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), { describe: (v) => timetable?.routeOf(v) })),
    ];
    // From just before the 07.35 branch train comes on.
    const start = 7 * 3600 + 30 * 60;
    const day = dayTimetable(n).filter((t) => t.enters.time >= start);
    const great = n.river?.great;
    const bridge = great ? new SwingBridge(railway, great.signals, 'Swing Bridge', { describe: (v) => timetable?.routeOf(v) }) : null;
    const shipping = bridge && new Shipping(n, railway, bridge, bookedPast(n, dayTimetable(n), great!.swing.pivot), mulberry32(7), start);
    if (bridge) boxes.push(bridge);
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day });
    const trouble: string[] = [];
    const late: number[] = [];
    let now = start;
    let arrivals = 0;
    let gone = 0;
    const branchSeen = new Set<string>();
    for (let t = 0; t < 3600; t += DT) {
      now += DT;
      timetable.update(DT, now, null);
      for (const r of timetable.trains) {
        // Branch trains on the branch, and those across the country, which start and end at its town; the rest on the main.
        const where = n.track.segment(r.vehicles[0]!.position.seg).name ?? '';
        if (r.train.route !== 'branch' && r.train.route !== 'main:cross-country' && /^(Branch|Platform [12]$)/.test(where)) trouble.push(`${r.name} on the branch`);
        if (r.train.route === 'branch') branchSeen.add(r.train.id + (/^Platform 1$/.test(where) ? ' out' : /^Up main$/.test(where) && r.train.id.startsWith('UB') ? ' back' : ''));
      }
      railway.step(DT);
      bridge?.update(DT);
      shipping?.update(DT, now, null);
      for (const b of boxes) {
        b.signalman.update(DT);
        for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
      }
      for (const e of railway.drainEvents() as RailwayEvent[]) {
        if (e.type === 'points-run-through') trouble.push(e.type);
        if (e.type === 'buffer-impact' && e.speed > 1.5) trouble.push('hard buffer impact');
      }
      for (const e of timetable.drainEvents()) {
        if (e.type === 'cancelled') trouble.push(`cancelled ${e.train.name}`);
        if (e.type === 'gone') gone++;
        if (e.type === 'arrived') arrivals++;
        if (e.type === 'departed' && e.call.depart !== undefined) {
          if (e.late < -1) trouble.push(`${e.train.name} left ${e.call.name} ${-e.late} s early`);
          late.push(e.late);
        }
      }
    }
    expect(trouble).toEqual([]);
    if (shipping) expect(shipping.passed).toBeGreaterThan(0);
    expect(arrivals).toBeGreaterThan(15);
    // Runs take the best part of an hour on the long line, so only a few finish and leave it within the hour.
    expect(gone).toBeGreaterThanOrEqual(1);
    // A branch train out to the branch terminus, and one back from it on to the main.
    expect([...branchSeen].some((x) => x.endsWith(' out'))).toBe(true);
    expect([...branchSeen].some((x) => x.endsWith(' back'))).toBe(true);
    // Mostly to time: half the departures within two minutes, none more than ten late.
    late.sort((a, b) => a - b);
    expect(late[Math.floor(late.length / 2)]!).toBeLessThan(120);
    expect(Math.max(...late)).toBeLessThan(600);
  }, 480000);
});
