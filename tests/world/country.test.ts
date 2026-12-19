import { describe, expect, it } from 'vitest';
import { Countryside, generateNetwork, LineFrame, townBounds } from '../../src/world';

describe('countryside', () => {
  const network = generateNetwork(1930);
  const side = new Countryside(network.terrain, 77);
  const tiles = side.tiles();

  it('lays out a tile the same alone as after its neighbours', () => {
    for (const [tx, tz] of tiles.filter((_, k) => k % 37 === 0)) {
      const alone = new Countryside(network.terrain, 77).tile(tx, tz);
      const after = new Countryside(network.terrain, 77);
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) after.tile(tx + dx!, tz + dz!);
      expect(after.tile(tx, tz)).toEqual(alone);
    }
  });

  it('keeps the fields, walls, hedges, woods and farms off the railway, out of the river and away from the towns', () => {
    const branches = [...network.branches, network.crossCountry!].map((b) => ({ villages: b.villages, country: b.country, line: new LineFrame(b.centreline) }));
    const built = townBounds(network);
    let walls = 0;
    let hedges = 0;
    let trees = 0;
    let farms = 0;
    for (const [tx, tz] of tiles.filter((_, k) => k % 5 === 0)) {
      const t = side.tile(tx, tz);
      for (const b of t.boundaries) {
        for (const p of [b.a, b.b]) expect(side.farmland(p.x, p.z)).toBe(true);
        if (b.kind === 'wall') walls++;
        else hedges++;
      }
      for (const p of [...t.trees, ...t.farms]) {
        // On the farmland, but for the alders along the becks' own banks.
        const beck = network.terrain.beckNear(p.x, p.z);
        if (!(t.trees.includes(p as (typeof t.trees)[number]) && beck && beck.e > 4 && beck.e < 8)) expect(side.farmland(p.x, p.z)).toBe(true);
        // Clear of the branches, their villages and their towns: some fields are theirs, out of the main line's reach.
        const near = branches.map((b) => ({ b, at: b.line.locate(p.x, p.z) }));
        for (const { b, at } of near) {
          if (at) expect(Math.abs(at.t)).toBeGreaterThan(25);
          for (const g of b.villages) expect(Math.hypot(p.x - g.x, p.z - g.z)).toBeGreaterThan(g.r);
        }
        const f = network.terrain.line.locate(p.x, p.z);
        if (!f) {
          expect(near.some(({ b, at }) => at && at.c > b.country[0] && at.c < b.country[1])).toBe(true);
          continue;
        }
        expect(Math.abs(f.t)).toBeGreaterThan(25);
        expect(f.t > -292 && f.t < -122).toBe(false);
        // Out of the towns: the fields along a branch, beyond the town's own ground, can be abreast of one.
        expect(built.some((t) => p.x > t.minX && p.x < t.maxX && p.z > t.minZ && p.z < t.maxZ) && network.towns.some((town) => f.c > town.c0 && f.c < town.c1)).toBe(false);
      }
      trees += t.trees.length;
      farms += t.farms.length;
    }
    expect(walls).toBeGreaterThan(100);
    expect(hedges).toBeGreaterThan(100);
    expect(trees).toBeGreaterThan(500);
    expect(farms).toBeGreaterThan(0);
  });

  it('has fields of every kind, hedged low down and walled up the valley sides', () => {
    const kinds = new Set<string>();
    for (const k of network.terrain.country) {
      for (let c = k.c0; c < k.c1; c += 97) {
        const p = network.terrain.at(c);
        for (const t of [-900, -500, 60, 300, 700, 1000]) {
          const f = side.fieldAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t);
          if (f) kinds.add(f.kind);
        }
      }
    }
    expect([...kinds].sort()).toEqual(['meadow', 'pasture', 'ploughed', 'rough', 'wood']);
    // The railway's land and the river are no one's field.
    const p = network.terrain.at((network.terrain.country[0]!.c0 + network.terrain.country[0]!.c1) / 2);
    expect(side.fieldAt(p.x, p.z)).toBeNull();
    expect(side.fieldAt(p.x - Math.sin(p.heading) * 200, p.z + Math.cos(p.heading) * 200)).toBeNull();
  });
});
