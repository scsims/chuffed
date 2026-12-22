import { describe, expect, it } from 'vitest';
import { asItTurnsOut, dateFrom, dateOfSeed, DayWeather, dayTimetable, generateNetwork, LATEST, playerDuties, specialOn, specialTo, trainsFrom } from '../../src/world';

const H = 3600;
const on = (text: string) => dateFrom(text)!;
/** The first seed for which something's so. */
const seedWhere = (so: (seed: number) => boolean) => Array.from({ length: 400 }, (_, i) => 1900 + i).find(so)!;

describe('trains running late', () => {
  const n = generateNetwork(1930);
  const day = dayTimetable(n);
  const lateOn = (seed: number) => {
    const date = dateOfSeed(seed);
    return asItTurnsOut(day, date, seed, new DayWeather(date, 'mill', seed));
  };

  it('is the same every time for a day, and only ever trains coming on from elsewhere, by a few minutes', () => {
    expect(lateOn(1930)).toEqual(lateOn(1930));
    let some = 0;
    for (let seed = 1900; seed < 1960; seed++) {
      const late = lateOn(seed).filter((t) => t.late);
      some += late.length;
      for (const t of late) {
        expect(t.enters.place).toBeUndefined();
        expect(['express', 'stopping', 'parcels']).toContain(t.kind);
        expect(t.late).toBeGreaterThanOrEqual(120);
        expect(t.late).toBeLessThanOrEqual(LATEST);
      }
    }
    expect(some / 60).toBeGreaterThan(3);
    expect(some / 60).toBeLessThan(20);
  });

  it('still brings on a train that was booked before the turn began, if it’s late enough', () => {
    const t = day.find((x) => !x.enters.place && x.kind === 'express')!;
    // On time, it's gone, and the next is tomorrow's; late, it's today's, and only the once.
    expect(trainsFrom([t], t.enters.time + 60).map((x) => x.enters.time)).toEqual([t.enters.time + 24 * H]);
    expect(trainsFrom([{ ...t, late: 300 }], t.enters.time + 60).map((x) => x.enters.time)).toEqual([t.enters.time]);
  });

  it('is thick all day in a midwinter fog inland', () => {
    const date = on('1934-12-20');
    const seed = seedWhere((s) => new DayWeather(date, 'mill', s).kind === 'fog');
    const w = new DayWeather(date, 'mill', seed);
    for (const h of [7, 10, 13, 16]) expect(w.at(h).fog).toBeGreaterThan(0.4);
  });
});

describe('special trains', () => {
  it('go by the date: football on a winter Saturday, a theatre company of a Sunday, and none on a day with no date', () => {
    const names = (text: string) => new Set(Array.from({ length: 60 }, (_, s) => specialOn(on(text), s, false)?.name));
    expect(names('1934-10-13')).toEqual(new Set(['football special', undefined]));
    expect(names('1934-11-04')).toEqual(new Set(['theatrical special', undefined]));
    expect(names('1934-06-02')).toEqual(new Set(['pigeon special', undefined]));
    expect(names('1934-01-15')).toEqual(new Set([undefined]));
    expect(names('1934-05-14')).toEqual(new Set(['circus special', undefined]));
    expect(dayTimetable(generateNetwork(1930)).some((t) => /^[DU]Z/.test(t.id))).toBe(false);
  });

  it('bring the circus of a Monday, early, to the station by the racecourse', () => {
    const date = on('1934-05-14');
    const seed = seedWhere((s) => specialOn(date, s, false)?.to === 'circus');
    const n = generateNetwork(seed);
    const day = dayTimetable(n, { date });
    const train = day.find((t) => t.id.startsWith('DZ'))!;
    expect(train.name).toContain('circus special');
    expect(train.calls.find((c) => c.place === n.racecourse!.station)!.arrive).toBeLessThan(11 * H);
    // It stays a few days: nothing is booked home.
    expect(day.some((t) => t.id.startsWith('UZ'))).toBe(false);
  }, 60_000);

  it.each(['mill', 'coast', 'wakes'] as const)('take the supporters there and home again, as a turn, with an engine of their own (%s)', (region) => {
    const date = on('1934-10-13');
    const seed = seedWhere((s) => specialOn(date, s, region !== 'mill') !== null);
    const n = generateNetwork(seed, region);
    const day = dayTimetable(n, { date });
    const [out, home] = [day.find((t) => t.id.startsWith('DZ'))!, day.find((t) => t.id.startsWith('UZ'))!];
    expect(out.name).toContain('football special');
    // Both call at the town with the ground.
    const ground = specialTo(n, 'football')!;
    for (const t of [out, home]) expect(t.calls.find((c) => c.place === ground)?.arrive).toBeDefined();
    expect(out.calls.at(-1)!.arrive ?? out.calls.at(-1)!.pass).toBeLessThan(15 * H);
    expect(home.enters.time).toBeGreaterThan(17 * H);
    const engine = out.formation.find((c) => c.spec.traction)!.label;
    expect(day.filter((t) => t !== out && t !== home && t.formation.some((c) => c.label === engine))).toEqual([]);
    expect(playerDuties(n, day).find((d) => d.id === out.id)!.summary).toContain('supporters');
  }, 60_000);
});
