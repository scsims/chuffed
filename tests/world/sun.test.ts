import { describe, expect, it } from 'vitest';
import { dateOn, summerTime, sunAt, sunTimes, tellSun } from '../../src/world';

const on = (month: number, day: number) => dateOn(month, day)!;
const DEGREES = 180 / Math.PI;

describe('the sun', () => {
  it('has the clocks forward from 22 April to 7 October', () => {
    expect([on(4, 21), on(4, 22), on(10, 6), on(10, 7)].map(summerTime)).toEqual([false, true, true, false]);
  });

  it('is up some seventeen hours in midsummer, and seven and a half in midwinter', () => {
    const [june, december] = [sunTimes(on(6, 21)), sunTimes(on(12, 21))];
    expect(june.sets - june.rises).toBeCloseTo(17.0, 0);
    expect(december.sets - december.rises).toBeCloseTo(7.5, 0);
    expect(june.sets).toBeGreaterThan(21.6);
    expect(june.sets).toBeLessThan(21.9);
    expect(december.sets).toBeGreaterThan(15.8);
    expect(december.sets).toBeLessThan(16.1);
  });

  it('is up about twelve hours at the equinox, and due south near noon', () => {
    const { rises, sets } = sunTimes(on(3, 21));
    expect(Math.abs(sets - rises - 12)).toBeLessThan(0.3);
    expect(Math.abs((rises + sets) / 2 - 12.32)).toBeLessThan(0.05);
  });

  it('is behind the clock in February and ahead of it in November, by a quarter of an hour', () => {
    const noon = (month: number, day: number) => { const { rises, sets } = sunTimes(on(month, day)); return ((rises + sets) / 2 - 12) * 60; };
    expect(Math.abs(noon(2, 11) - (12 + 14.2))).toBeLessThan(0.7);
    expect(Math.abs(noon(11, 3) - (12 - 16.4))).toBeLessThan(0.7);
  });

  it('climbs to 60° at midsummer noon and 13° at midwinter, in the south', () => {
    for (const [month, height] of [[6, 59.95], [12, 13.05]] as const) {
      const { rises, sets } = sunTimes(on(month, 21));
      const { elevation, bearing } = sunAt((rises + sets) / 2, on(month, 21));
      expect(Math.abs(elevation * DEGREES - height)).toBeLessThan(0.2);
      expect(Math.abs(Math.abs(bearing) - Math.PI)).toBeLessThan(0.02);
    }
  });

  it('rises in the north-east in June and the south-east in December, and moves smoothly through midnight', () => {
    const rising = (month: number) => sunAt(sunTimes(on(month, 21)).rises, on(month, 21)).bearing * DEGREES;
    expect(rising(6)).toBeLessThan(55);
    expect(rising(12)).toBeGreaterThan(125);
    const [a, b] = [sunAt(23.999, on(6, 21)), sunAt(0.001, on(6, 21))];
    expect(Math.abs(a.elevation - b.elevation)).toBeLessThan(0.001);
    expect(Math.abs(Math.sin((a.bearing - b.bearing) / 2))).toBeLessThan(0.001);
  });

  it('tells its times', () => {
    expect(tellSun(on(8, 4))).toMatch(/^sunrise 05:\d\d, sunset 2[01]:\d\d$/);
  });
});
