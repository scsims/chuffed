import { describe, expect, it } from 'vitest';
import { dayTimetable, generateNetwork, pilotShift, playerDuties, withEngine } from '../../src/world';

const base = generateNetwork(1930);
const shifts = Array.from({ length: 300 }, (_, seed) => [pilotShift({ ...base, seed }, 'day'), pilotShift({ ...base, seed }, 'night')]).flat();

describe("the home yard's jobs", () => {
  it('are the same for a seed every time, and differ between seeds and from day to night', () => {
    expect(pilotShift(base, 'day')).toEqual(pilotShift(base, 'day'));
    const texts = new Set(shifts.map((s) => s.jobs.map((j) => j.text).join()));
    expect(texts.size).toBeGreaterThan(shifts.length * 0.98);
  });

  it('can be done as their moves have it, from the ladder end only, and leave the wagons where they were wanted', () => {
    for (const { roads, jobs } of shifts) {
      const now = roads.map((r) => r.map((w) => w.label));
      expect(new Set(now.flat()).size).toBe(now.flat().length);
      expect(jobs.length).toBeGreaterThanOrEqual(3);
      for (const job of jobs) {
        let held: string[] = [];
        for (const m of job.moves) {
          if (m.type === 'take') {
            expect(held).toEqual([]);
            held = now[m.road]!.splice(0, m.labels.length);
            expect(held).toEqual(m.labels);
          } else {
            expect(held.splice(held.length - m.labels.length)).toEqual(m.labels);
            now[m.road]!.unshift(...m.labels);
          }
        }
        expect(held).toEqual([]);
        for (const l of job.labels) expect(now[job.road]).toContain(l);
        // A goods made up has nothing else on its road.
        if (job.on) expect([...now[job.road]!].sort()).toEqual([...job.labels].sort());
      }
      // And nothing done is undone by what comes after.
      for (const job of jobs) for (const l of job.labels) expect(now[job.road], job.text).toContain(l);
    }
  });

  it('are offered with a choice of engine, and with wagons no train of the day has', () => {
    const day = dayTimetable(base);
    const duties = playerDuties(base, day);
    const trains = new Set(day.flatMap((t) => t.formation.map((c) => c.label)));
    for (const id of ['pilot', 'pilot-night', 'marshalling-pilot']) {
      const duty = duties.find((d) => d.id === id)!;
      expect(duty.engines!.map((e) => e.id)).toEqual(['jinty', '4f', '4p']);
      expect(withEngine(duty, null).engine).toBe(duty.engine);
      expect(withEngine(duty, '4f')).toMatchObject({ engine: duty.engines![1]!.label, engines: [{ id: '4f' }] });
      if (id !== 'marshalling-pilot') for (const l of Object.keys(duty.destinations)) expect(trains.has(l), l).toBe(false);
    }
    expect(withEngine(duties.find((d) => d.id.startsWith('DS'))!, '4f').engines).toBeUndefined();
  });
});
