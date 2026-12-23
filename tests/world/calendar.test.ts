import { describe, expect, it } from 'vitest';
import { aboutDay, cropOn, dateFrom, dateOfSeed, dateOn, dateText, dayTimetable, generateNetwork, quayName, serviceOn, tellDate } from '../../src/world';

describe('the date', () => {
  it('is read, written and told', () => {
    const d = dateFrom('1934-08-04')!;
    expect(tellDate(d)).toBe('Saturday 4 August 1934');
    expect(dateText(d)).toBe('1934-08-04');
    for (const bad of [null, '', '1934-02-30', '1934-13-01', 'today']) expect(dateFrom(bad)).toBeNull();
    expect(dateOn(2, 29)).toBeNull();
  });

  it('is the same for a seed every time, never a Sunday, and at every time of the year', () => {
    const days = Array.from({ length: 600 }, (_, seed) => dateOfSeed(seed));
    expect(dateOfSeed(1930)).toEqual(dateOfSeed(1930));
    expect(days.every((d) => d.weekday !== 0)).toBe(true);
    expect(new Set(days.map((d) => d.month)).size).toBe(12);
    const saturdays = days.filter((d) => serviceOn(d) === 'summerSaturday').length;
    expect(saturdays).toBeGreaterThan(90);
    expect(saturdays).toBeLessThan(200);
  });

  it('tells how busy the coast is, and what is in season', () => {
    const on = (m: number, d: number) => dateOn(m, d)!;
    expect(serviceOn(on(8, 4))).toBe('summerSaturday');
    expect(serviceOn(on(8, 6))).toBe('ordinary');
    expect(serviceOn(on(8, 5))).toBe('thin');
    expect(serviceOn(on(1, 16))).toBe('thin');
    expect([cropOn(on(1, 16)), cropOn(on(3, 10)), cropOn(on(6, 1)), cropOn(on(7, 10)), cropOn(on(10, 1)), cropOn(on(11, 10))].map((c) => c?.crop)).toEqual(['broccoli', 'flowers', 'potatoes', 'fruit', 'apples', undefined]);
    expect(aboutDay(on(8, 4), 'coast')).toMatch(/summer Saturday.*soft fruit/);
    expect(aboutDay(on(8, 4), 'mill')).toBe('');
  });

  it("leaves the mill towns' trains alone, and changes the coast's", () => {
    const ids = (seed: number, region: 'mill' | 'coast', date?: string) => {
      const n = generateNetwork(seed, region);
      return dayTimetable(n, date ? { date: dateFrom(date)! } : {}).map((t) => t.id);
    };
    expect(ids(1930, 'mill', '1934-08-04')).toEqual(ids(1930, 'mill'));
    const [winter, spring, summer] = ['1934-01-16', '1934-05-22', '1934-08-04'].map((d) => ids(1930, 'coast', d));
    const passenger = (x: string[]) => x.filter((id) => /^.[SERB]/.test(id)).length;
    expect(passenger(winter!)).toBeLessThan(passenger(spring!) * 0.8);
    expect(summer!.filter((id) => /^.R/.test(id)).length).toBeGreaterThan(8);
  }, 60_000);

  it.each([1930, 1934, 42, 9])('sends the fish away each evening, the milk, and what is in season (seed %i)', (seed) => {
    const n = generateNetwork(seed, 'coast');
    // From the quay, where there's a siding down to it; or else the port's yard.
    const ports = n.towns.filter((t) => t.kind === 'port').map((t) => n.places.find((p) => p.name === quayName(t.name)) ?? n.places.find((p) => p.kind === 'yard' && !p.branch && p.chainage >= t.c0 && p.chainage <= t.c1)!);
    for (const date of ['1934-01-16', '1934-05-22', '1934-08-04']) {
      const day = dayTimetable(n, { date: dateFrom(date)! });
      expect(new Set(day.map((t) => t.id)).size).toBe(day.length);
      const of = (k: string) => day.filter((t) => t.id.startsWith(k));
      expect(of('DF').map((t) => t.enters.place).sort()).toEqual(ports.map((p) => p.id).sort());
      for (const t of of('DF')) expect(t.enters.time).toBeGreaterThan(18 * 3600);
      expect(of('UF').length).toBe(ports.length);
      expect([of('DV').length, of('DK').length]).toEqual([1, 1]);
    }
  }, 60_000);
});
