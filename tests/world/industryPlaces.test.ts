import { expect, it } from 'vitest';
import { generateNetwork, generateTowns, industryPlaces, sampleTrack } from '../../src/world';

it('finds the works, the mills, the docks and the fishing harbour to be heard, each once', () => {
  for (const seed of [1930, 1924, 5]) {
    const n = generateNetwork(seed);
    const city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
    city.buildings.push(...n.buildings);
    city.structures.push(...n.industry.structures);
    const places = industryPlaces(n, city);
    const kinds = new Set(places.map((p) => p.kind));
    for (const kind of ['docks', 'mill', 'foundry', 'workshop'] as const) expect(kinds.has(kind), `${seed} ${kind}`).toBe(true);
    expect(kinds.has('harbour')).toBe(n.harbour !== undefined && n.harbour !== null);
    // Every mineral branch's works is heard for what it is. (Its origin's the gate: the works lies beyond the sidings.)
    const sounds = { colliery: 'colliery', quarry: 'quarry', brickworks: 'brickworks', powerStation: 'powerStation', steelworks: 'furnace' } as const;
    for (const m of n.minerals) expect(places.some((p) => p.kind === sounds[m.kind] && Math.hypot(p.x - m.works.x, p.z - m.works.z) < 650), `${seed} ${m.name}`).toBe(true);
    // No two of a sort on top of each other.
    const same = places.filter((p) => p.kind === 'mill');
    for (const a of same) for (const b of same) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(70);
    for (const p of places) expect(p.radius).toBeGreaterThan(2);
  }
}, 300_000);
