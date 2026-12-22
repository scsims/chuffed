import { describe, expect, it } from 'vitest';
import { CONDITIONS, dateFrom, dayBefore, dayLike, DayWeather, REGION_KINDS } from '../../src/world';

const SEASON = { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2] };

describe('the season and weather picked', () => {
  it.each(REGION_KINDS)('finds a day of that season with that weather, the same every time, whatever the seed (%s)', (region) => {
    let given = 0;
    for (let seed = 1900; seed < 1960; seed++) {
      for (const c of CONDITIONS) {
        const date = dayLike(c, region, seed);
        expect(SEASON[c.season]).toContain(date.month);
        expect(new DayWeather(date, region, seed).kind).toBe(c.sky);
        expect(dayLike(c, region, seed)).toEqual(date);
        if (date.sky) given++;
      }
    }
    // Nearly always one of the year's own.
    expect(given / (60 * CONDITIONS.length)).toBeLessThan(0.03);
  });

  it('brings snow in the snow, fog in the fog, and frost of a fair winter’s morning', () => {
    for (let seed = 1900; seed < 1920; seed++) {
      const on = (id: string) => new DayWeather(dayLike(CONDITIONS.find((c) => c.id === id)!, 'mill', seed), 'mill', seed);
      const hours = Array.from({ length: 24 }, (_, h) => h);
      expect(Math.max(...hours.map((h) => on('winter-snow').at(h).snow))).toBeGreaterThan(0.2);
      expect(Math.max(...hours.map((h) => on('winter-fog').at(h).fog))).toBeGreaterThan(0.3);
      expect(on('winter-settled').at(6).temperature).toBeLessThan(0);
    }
  });

  it('gives a day the weather asked for, and not the day before it', () => {
    const date = { ...dateFrom('1934-07-10')!, sky: 'fog' as const };
    expect(new DayWeather(date, 'coast', 3).kind).toBe('fog');
    expect(dayBefore(date).sky).toBeUndefined();
  });
});
