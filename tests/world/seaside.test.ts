import { beforeAll, describe, expect, it } from 'vitest';
import { generateNetwork, generateTowns, pavedGround, PORT, REGION_KINDS, regionNamed, regionOf, sampleTrack, type City, type Network } from '../../src/world';

describe.each([1930, 42, 3])('the towns by the sea (seed %i)', (seed) => {
  let n: Network;
  let city: City;
  beforeAll(() => {
    n = generateNetwork(seed, 'coast');
    city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
  }, 120_000);

  it('are a great resort at the terminus, with a fishing port along the line', () => {
    expect(n.towns[0]!.kind).toBe('resort');
    expect(n.towns.some((t) => t.kind === 'port')).toBe(true);
    const { fronts } = n.shore!;
    expect(fronts.filter((f) => f.harbour).map((f) => f.town)).toEqual(n.towns.filter((t) => t.kind === 'port').map((t) => t.name));
    for (const f of fronts) {
      expect(f.wall.length).toBeGreaterThan(20);
      if (f.kind === 'port') expect(f.harbour!.boats.length).toBeGreaterThan(10);
      else expect(f.pier && f.huts.length).toBeGreaterThan(10);
    }
  });

  it('have no docks, canals, pits or steelworks', () => {
    expect(n.docks).toBeUndefined();
    expect(city.canals).toEqual([]);
    expect(n.places.filter((p) => /steel|colliery|pit\b|docks/i.test(`${p.kind} ${p.name}`))).toEqual([]);
    expect(city.buildings.some((b) => b.kind === 'mill' || b.kind === 'terrace')).toBe(false);
  });

  it('are built of cottages and boarding houses, with shops, pubs and churches', () => {
    const count = (kind: string) => city.buildings.filter((b) => b.kind === kind).length;
    expect(count('cottage')).toBeGreaterThan(1000);
    expect(count('boarding')).toBeGreaterThan(100);
    for (const kind of ['hotel', 'pub', 'church']) expect(count(kind)).toBeGreaterThan(0);
  });

  it('keep their buildings off the promenade, the quay and the sands', () => {
    for (const b of city.buildings) expect(n.shore!.from(b.x, b.z)).toBeGreaterThan(8);
    const cell = (x: number, z: number) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
    const near = new Map<string, City['buildings']>();
    for (const b of city.buildings) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
      const k = cell(b.x + i * 40, b.z + j * 40);
      near.set(k, [...(near.get(k) ?? []), b]);
    }
    for (const f of n.shore!.fronts.filter((f) => !f.harbour)) {
      // (The nearest of each three is on the promenade; the rest are the road.)
      for (const p of pavedGround(f).filter((_, i) => i % 3 === 0)) {
        for (const b of near.get(cell(p.x, p.z)) ?? []) {
          const [dx, dz, c, s] = [p.x - b.x, p.z - b.z, Math.cos(b.angle), Math.sin(b.angle)];
          expect(Math.abs(dx * c + dz * s) < b.length / 2 && Math.abs(dz * c - dx * s) < b.depth / 2).toBe(false);
        }
      }
    }
  });

  it('moor their boats inside the harbour, afloat', () => {
    for (const { harbour } of n.shore!.fronts) {
      for (const b of harbour?.boats ?? []) {
        expect(n.shore!.from(b.x, b.z)).toBeLessThan(0);
        expect(Math.hypot(b.x - harbour!.origin.x, b.z - harbour!.origin.z)).toBeLessThan(Math.hypot(PORT.half, PORT.out));
      }
    }
  });
});

it('lays different coasts for different seeds', () => {
  const recipes = [1, 2, 4, 5, 6, 7, 8, 9].map((seed) => generateNetwork(seed, 'coast').towns.map((t) => t.kind).join());
  expect(new Set(recipes).size).toBeGreaterThan(1);
  for (const r of recipes) expect(r).toMatch(/^resort.*port/);
}, 60_000);

it('offers the coast, and has seeds choose it as often as the mill towns, near enough', () => {
  expect(REGION_KINDS).toEqual(['mill', 'coast', 'wakes']);
  expect(regionNamed('coast')).toBe('coast');
  const coasts = Array.from({ length: 400 }, (_, seed) => regionOf(seed)).filter((r) => r === 'coast').length;
  expect(coasts).toBeGreaterThan(140);
  expect(coasts).toBeLessThan(260);
});
