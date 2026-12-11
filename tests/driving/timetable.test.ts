import { describe, expect, it } from 'vitest';
import { buildYardBox, Railway, Timetable, type RailwayEvent } from '../../src/sim';
import { dayTimetable, generateNetwork } from '../../src/world';

const DT = 1 / 30;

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
      for (const c of t.calls) expect(c.at === undefined).toBe(c.pass !== undefined);
    }
    // The stopping trains call at every station; the expresses at none between the ends.
    const stations = n.places.filter((p) => p.kind === 'station').length;
    for (const t of day.filter((x) => x.kind === 'stopping')) expect(t.calls.filter((c) => c.arrive !== undefined && c.place !== n.places[0]!.id).length).toBe(stations);
    for (const t of day.filter((x) => x.kind === 'express')) expect(t.calls.filter((c) => c.pass !== undefined).length).toBe(stations);
  });

  it.each([1930, 42])('runs an hour of the morning to time, safely, never leaving early (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const railway = new Railway(n.track);
    const boxes = n.yards.map((y) => buildYardBox(railway, y.layout, y.name));
    const start = 7 * 3600 + 40 * 60;
    const day = dayTimetable(n).filter((t) => t.enters.time >= start);
    const timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day });
    const trouble: string[] = [];
    const late: number[] = [];
    let now = start;
    let arrivals = 0;
    let gone = 0;
    for (let t = 0; t < 3600; t += DT) {
      now += DT;
      timetable.update(DT, now, null);
      railway.step(DT);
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
    expect(arrivals).toBeGreaterThan(15);
    expect(gone).toBeGreaterThan(4);
    // Mostly to time: half the departures within two minutes, none more than ten late.
    late.sort((a, b) => a - b);
    expect(late[Math.floor(late.length / 2)]!).toBeLessThan(120);
    expect(Math.max(...late)).toBeLessThan(600);
  }, 240000);
});
