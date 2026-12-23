import { describe, expect, it } from 'vitest';
import { Railway, BRAKE_VAN_20T, CASTLE, COVERED_VAN, SIPHON, TOAD, wagonOf, type ConsistItem, engineAtFront, GWR_ENGINES, gwrLabel, HALL, LONG_TON, MOGUL, PANNIER } from '../../src/sim';
import { standStock, mineralSidingsSpec, pilotShift, companyFor, dateFrom, dayTimetable, generateNetwork, playerDuties } from '../../src/world';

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
        if (/coach|tender|brake-van|passenger-van/.test(c.spec.kind)) expect(c.label, `${t.id} ${c.spec.name}`).toMatch(/^GWR/);
        // Of a kind, whoever's it is; and whatever's there for it.
        if (!c.spec.traction && c.spec.kind !== 'tender') expect([c.spec.kind, c.for, c.cargo]).toEqual([was.spec.kind, was.for, was.cargo]);
        if (!c.spec.traction) continue;
        expect(stands.get(was.label) ?? c.label).toBe(c.label);
        stands.set(was.label, c.label);
        // Its tender is its own.
        if (c.spec.tender) expect(t.formation[k - 1]).toMatchObject({ spec: c.spec.tender, label: `GWR tender ${/\d+/.exec(c.label)![0]}` });
      }
    }
    expect(new Set(stands.values()).size).toBe(stands.size);
  });

  it.each([[1930, '1934-08-04'], [42, '1934-08-04'], [3, '1934-05-16'], [7, '1934-12-05'], [11, '1934-03-06']])('gives no number to two kinds of vehicle (seed %i, %s)', (seed, on) => {
    const n = generateNetwork(seed as number, 'coast');
    n.company = 'gwr';
    const kinds = new Map<string, string>();
    for (const t of dayTimetable(n, { date: dateFrom(on as string)! })) {
      expect(new Set(t.formation.map((c) => c.label)).size, t.id).toBe(t.formation.length);
      for (const c of t.formation) {
        expect(kinds.get(c.label) ?? c.spec.name, `${t.id}: ${c.label}`).toBe(c.spec.name);
        kinds.set(c.label, c.spec.name);
      }
    }
  });

  it('has its own vans and most of its wagons, no two of a number, and owners their own', () => {
    /** Each wagon's name here, by its LMS one; and the other way about. */
    const [to, from] = [new Map<string, string>(), new Map<string, string>()];
    let [shared, own] = [0, 0];
    const goods = (items: ConsistItem[]) => items.filter((c) => /wagon|van/.test(c.spec.kind));
    for (const [i, t] of b.entries()) {
      const was = goods(a[i]!.formation);
      goods(t.formation).forEach((c, k) => {
        const w = was[k]!.label;
        expect(to.get(w) ?? c.label).toBe(c.label);
        expect(from.get(c.label) ?? w).toBe(w);
        to.set(w, c.label);
        from.set(c.label, w);
        if (!w.startsWith('LMS')) expect(c.label).toBe(w);
        else if (/^LMS/.test(c.label)) shared++;
        else own++;
      });
    }
    expect(own / (own + shared)).toBeGreaterThan(0.6);
    expect(shared).toBeGreaterThan(20);
    // Milk goes in Siphons, behind a guard's van that isn't one.
    const milk = b.find((t) => /milk/.test(t.name))!.formation.filter((c) => c.spec.kind === 'passenger-van');
    expect(milk.slice(1).every((c) => c.spec === SIPHON)).toBe(true);
    expect(milk[0]!.spec).not.toBe(SIPHON);
  });

  it('names a wagon the same wherever it is, and once only', () => {
    const once = wagonOf('gwr', { spec: COVERED_VAN, label: 'LMS 509420' });
    expect(wagonOf('gwr', once)).toEqual(once);
    expect(wagonOf('lms', { spec: COVERED_VAN, label: 'LMS 509420' }).spec).toBe(COVERED_VAN);
    expect(wagonOf('gwr', { spec: BRAKE_VAN_20T, label: 'LMS brake van 357210' })).toEqual({ spec: TOAD, label: 'GWR 17210' });
    // What waits at the works, and in the yard for its pilot.
    for (const m of gwr.minerals) expect(mineralSidingsSpec(gwr, m, b).waiting.at(-1)!.spec).toBe(TOAD);
    const shift = pilotShift(gwr, 'day');
    const wagons = shift.roads.flat();
    expect(new Set(wagons.map((w) => w.label)).size).toBe(wagons.length);
    expect(wagons.some((w) => w.spec === TOAD)).toBe(true);
    const named = new Set(wagons.map((w) => w.label));
    for (const j of shift.jobs) for (const l of j.labels) expect(named.has(l), l).toBe(true);
  });

  it.each([1930, 42, 3, 7, 11, 12, 13, 14])('has room for its stock where it stands, and none of it on another (seed %i)', (seed) => {
    const n = generateNetwork(seed, 'coast');
    n.company = 'gwr';
    const railway = new Railway(n.track);
    standStock(railway, n, { day: dayTimetable(n, { date }), date });
    const vans = railway.vehicles.filter((v) => v.spec.kind === 'brake-van');
    expect(vans.length).toBeGreaterThan(3);
    for (const v of vans) expect(v.spec).toBe(TOAD);
    // Along each road, clear of the next.
    const roads = new Map<number, Array<{ s: number; half: number }>>();
    for (const v of railway.vehicles) roads.set(v.position.seg, [...(roads.get(v.position.seg) ?? []), { s: v.position.s, half: v.spec.lengthOverBuffers / 2 }]);
    for (const on of roads.values()) {
      on.sort((p, q) => p.s - q.s);
      on.slice(1).forEach((q, k) => expect(q.s - on[k]!.s).toBeGreaterThan(q.half + on[k]!.half - 0.2));
    }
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
