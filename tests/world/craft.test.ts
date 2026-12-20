import { describe, expect, it } from 'vitest';
import { CRAFT, cruiseAt, FISHES, fouls, generateNetwork, inPolygon, portLetters, type Craft, type Cruise, type Network } from '../../src/world';

const corners = (c: Craft, at = c as { x: number; z: number; heading: number }) => {
  const [l, w] = [c.length / 2, (c.length * CRAFT[c.kind].beam) / 2];
  const [cos, sin] = [Math.cos(at.heading), Math.sin(at.heading)];
  return [[l, w], [l, -w], [-l, w], [-l, -w]].map(([a, b]) => ({ x: at.x + a! * cos - b! * sin, z: at.z + a! * sin + b! * cos }));
};
const clearOfEachOther = (fleet: Craft[]) => {
  for (let i = 0; i < fleet.length; i++) for (let j = 0; j < i; j++) expect(fouls(fleet[i]!, fleet[j]!), `${fleet[i]!.kind} ${i} and ${fleet[j]!.kind} ${j}`).toBe(false);
};
/** Round and about for hours: on the water, and never into each other. */
const keepClear = (sailing: Cruise[], afloat: (p: { x: number; z: number }) => boolean) => {
  for (let t = 0; t < 6000; t += 25) {
    const now = sailing.map((c) => ({ ...c.craft, ...cruiseAt(c, t) }));
    for (const c of now) for (const p of corners(c)) expect(afloat(p)).toBe(true);
    clearOfEachOther(now);
  }
};

describe('the craft of the fishing ports and resorts', () => {
  it.each([1924, 42, 3, 7])('fill a harbour with every kind, none foul of another (seed %i)', (seed) => {
    const coast = generateNetwork(seed, 'coast');
    const ports: Array<{ fleet: Craft[]; sailing: Cruise[]; afloat: (p: { x: number; z: number }) => boolean }> = coast.shore!.fronts.map((f) => ({ fleet: [...(f.harbour?.boats ?? []), ...f.moored], sailing: f.sailing, afloat: (p) => coast.shore!.from(p.x, p.z) < 0 }));
    const mill: Network = generateNetwork(seed);
    if (mill.harbour) ports.push({ fleet: mill.harbour.boats, sailing: mill.harbour.sailing, afloat: (p) => inPolygon(p, mill.harbour!.water) });
    for (const { fleet, sailing, afloat } of ports) {
      expect(fleet.length).toBeGreaterThan(5);
      for (const c of fleet) for (const p of corners(c)) expect(afloat(p)).toBe(true);
      clearOfEachOther(fleet);
      keepClear(sailing, afloat);
    }
    const harbours = coast.shore!.fronts.flatMap((f) => (f.harbour ? [f.harbour.boats] : []));
    if (mill.harbour) harbours.push(mill.harbour.boats);
    for (const boats of harbours) {
      const kinds = new Set(boats.map((b) => b.kind));
      for (const k of ['drifter', 'smack', 'lugger', 'motor', 'punt'] as const) expect(kinds, k).toContain(k);
      expect(kinds.size).toBeGreaterThanOrEqual(7);
      for (const b of boats) expect(b.number !== undefined).toBe(FISHES.has(b.kind));
    }
  }, 60_000);

  it('go about without a jump, one leg to the next', () => {
    const c = generateNetwork(42, 'coast').shore!.fronts[0]!.sailing[0]!;
    let was = cruiseAt(c, 0);
    for (let t = 0.5; t < 2000; t += 0.5) {
      const p = cruiseAt(c, t);
      expect(Math.hypot(p.x - was.x, p.z - was.z)).toBeLessThanOrEqual(c.speed * 0.5 + 1e-6);
      expect(Math.cos(p.heading - was.heading)).toBeGreaterThan(0.99);
      was = p;
    }
  }, 30_000);

  it('are lettered for their port', () => {
    expect(portLetters('Gwencombe')).toBe('GW');
    expect(portLetters('Aie')).toBe('AX');
  });
});
