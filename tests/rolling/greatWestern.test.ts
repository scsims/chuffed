import { describe, expect, it } from 'vitest';
import { CASTLE, engineAtFront, GWR_ENGINES, gwrLabel, HALL, LONG_TON, MOGUL, PANNIER } from '../../src/sim';
import { companyFor, dateFrom, dayTimetable, generateNetwork, playerDuties } from '../../src/world';

const LBF = 4.448;

describe("the Great Western's engines", () => {
  it('pull as their published dimensions say', () => {
    for (const e of GWR_ENGINES) {
      const s = e.traction!.steam;
      // The usual formula, at 85% of the boiler's pressure: two cylinders' worth of it to a pair of cranks.
      const effort = (0.85 * s.workingPressure * s.bore ** 2 * s.stroke * (s.cylinders / 2)) / e.wheelDiameter / LBF;
      expect(effort / e.traction!.ratedTractiveEffort, e.name).toBeGreaterThan(0.98);
      expect(effort / e.traction!.ratedTractiveEffort, e.name).toBeLessThan(1.02);
      expect(s.adhesiveMass, e.name).toBeLessThanOrEqual(e.tareMass);
      // Its wheels under it, front to back.
      expect(e.axleOffsets).toEqual([...e.axleOffsets].sort((a, b) => b - a));
      expect(Math.max(...e.axleOffsets.map(Math.abs))).toBeLessThan(e.lengthOverBuffers / 2);
      expect(e.wheelDiameters?.length ?? e.axleOffsets.length).toBe(e.axleOffsets.length);
      if (e.tender) expect(e.tender.tareMass).toBeGreaterThan(15 * LONG_TON);
    }
  });

  it('carry their own numbers and names, no two alike', () => {
    for (const e of GWR_ENGINES) {
      const labels = Array.from({ length: 80 }, (_, n) => gwrLabel(e, n));
      expect(new Set(labels).size, e.name).toBe(80);
      for (const l of labels) expect(l).toMatch(/^GWR \d{4}/);
    }
    expect(gwrLabel(CASTLE, 0)).toBe('GWR 4073 Caerphilly Castle');
    expect(gwrLabel(HALL, 1)).toMatch(/^GWR 49\d\d \w+ Hall$/);
    expect(engineAtFront(MOGUL, 'GWR 6377')[0]!.label).toBe('GWR tender 6377');
  });
});

describe('a line worked by the Great Western', () => {
  const date = dateFrom('1934-08-04')!;
  const lms = generateNetwork(1930, 'coast');
  const gwr = generateNetwork(1930, 'coast');
  gwr.company = 'gwr';
  const [a, b] = [dayTimetable(lms, { date }), dayTimetable(gwr, { date })];

  it('runs the same trains at the same times, with its own engines and coaches', () => {
    expect(b.map((t) => [t.id, t.enters.time, t.calls.length])).toEqual(a.map((t) => [t.id, t.enters.time, t.calls.length]));
    /** Each LMS engine's stand-in. */
    const stands = new Map<string, string>();
    for (const [i, t] of b.entries()) {
      expect(t.formation).toHaveLength(a[i]!.formation.length);
      for (const [k, c] of t.formation.entries()) {
        const was = a[i]!.formation[k]!;
        expect(c.load).toBe(was.load);
        if (c.spec.traction && !/^GWR/.test(c.label)) throw new Error(`${t.id}: ${c.label}`);
        if (/coach|tender/.test(c.spec.kind)) expect(c.label).toMatch(/^GWR/);
        if (!c.spec.traction) continue;
        expect(stands.get(was.label) ?? c.label).toBe(c.label);
        stands.set(was.label, c.label);
        // Its tender is its own.
        if (c.spec.tender) expect(t.formation[k - 1]).toMatchObject({ spec: c.spec.tender, label: `GWR tender ${/\d+/.exec(c.label)![0]}` });
      }
    }
    expect(new Set(stands.values()).size).toBe(stands.size);
  });

  it('has turns with them, and a pannier for the yard', () => {
    const [was, now] = [playerDuties(lms, a), playerDuties(gwr, b)];
    expect(now.map((d) => d.id)).toEqual(was.map((d) => d.id));
    for (const d of now) expect(d.engine, d.id).toMatch(/^GWR/);
    expect(now.find((d) => d.id === 'pilot')!.engines![0]!.spec).toBe(PANNIER);
  });

  it('is by the sea: elsewhere it is the LMS', () => {
    expect(companyFor('coast', 'gwr')).toBe('gwr');
    expect(companyFor('coast', null)).toBe('lms');
    expect(companyFor('coast', 'constructor')).toBe('lms');
    expect(companyFor('mill', 'gwr')).toBe('lms');
  });
});
