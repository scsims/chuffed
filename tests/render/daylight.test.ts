import { describe, expect, it } from 'vitest';
import { clockText, daylightAt, sunDirection } from '../../src/render/daylight';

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

  it('reads the clock', () => {
    expect(clockText(14.5)).toBe('14:30');
    expect(clockText(24.25)).toBe('00:15');
    expect(clockText(-1)).toBe('23:00');
  });
});
