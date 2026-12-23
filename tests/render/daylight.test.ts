import { describe, expect, it } from 'vitest';
import { clockText, daylightAt, sunDirection } from '../../src/render/daylight';
import { dateOn } from '../../src/world/calendar';
import { sunTimes } from '../../src/world/sun';

describe('daylight', () => {
  it('is light at noon and dark at midnight, with the lamps the other way round', () => {
    const noon = daylightAt(12);
    const midnight = daylightAt(0);
    expect(noon.daylight).toBe(1);
    expect(noon.lamps).toBe(0);
    expect(midnight.daylight).toBe(0);
    expect(midnight.lamps).toBe(1);
  });

  it('lights the lamps before it is fully dark', () => {
    const dusk = daylightAt(18.2);
    expect(dusk.lamps).toBeGreaterThan(0.5);
    expect(dusk.daylight).toBeGreaterThan(0);
    expect(dusk.glow).toBeGreaterThan(0.5);
  });

  it('puts the sun in the east in the morning and the south at noon', () => {
    const [x, y] = sunDirection(daylightAt(7));
    expect(x).toBeGreaterThan(0.8);
    expect(y).toBeGreaterThan(0);
    const [nx, ny, nz] = sunDirection(daylightAt(12));
    expect(Math.abs(nx)).toBeLessThan(1e-9);
    expect(ny).toBeCloseTo(Math.sin(0.7));
    expect(nz).toBeGreaterThan(0);
  });

  it('goes by the date: dark at tea time in December, and light in June', () => {
    const [june, august, december] = [dateOn(6, 21)!, dateOn(8, 4)!, dateOn(12, 21)!];
    expect(daylightAt(17, december).daylight).toBeLessThan(0.06);
    expect(daylightAt(17, december).lamps).toBe(1);
    expect(daylightAt(12, december).daylight).toBeGreaterThan(0.9);
    expect(daylightAt(12, december).lamps).toBe(0);
    expect(daylightAt(18.3, august).daylight).toBe(1);
    expect(daylightAt(18.3, august).lamps).toBe(0);
    expect(daylightAt(21, june).lamps).toBe(0);
    expect(daylightAt(1.2, june).lamps).toBe(1);
  });

  it('is still fairly light at sunset, with the lamps being lit', () => {
    for (const date of [dateOn(6, 21)!, dateOn(12, 21)!]) {
      const { sets } = sunTimes(date);
      expect(daylightAt(sets, date).daylight).toBeGreaterThan(0.5);
      expect(daylightAt(sets - 0.5, date).lamps).toBeLessThan(0.1);
      expect(daylightAt(sets + 0.5, date).lamps).toBeGreaterThan(0.9);
    }
  });

  it('reads the clock', () => {
    expect(clockText(14.5)).toBe('14:30');
    expect(clockText(24.25)).toBe('00:15');
    expect(clockText(-1)).toBe('23:00');
  });
});
