import { describe, expect, it } from 'vitest';
import { buildSmallYard } from '../../src/sim';
import { CANAL_CLEARANCE, townOptions, cityTiles, generateCity, generateCityTile, planTown, generateNetwork, PointField, RAIL_CLEARANCE, sampleTrack, type Building, type City, type Vec2 } from '../../src/world';

const rail = sampleTrack(buildSmallYard().track);
const cache = new Map<number, City>();
const cityFor = (seed: number) => {
  if (!cache.has(seed)) cache.set(seed, generateCity({ seed, rail }));
  return cache.get(seed)!;
};

/** The corners of a building's footprint. */
function corners(b: { x: number; z: number; length: number; depth: number; angle: number }): Vec2[] {
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const lx = (i! * b.length) / 2;
    const lz = (j! * b.depth) / 2;
    return { x: b.x + lx * c - lz * s, z: b.z + lx * s + lz * c };
  });
}

/** Points round a footprint's edge, every couple of metres. */
function outline(b: Building): Vec2[] {
  const cs = corners(b);
  return cs.flatMap((a, i) => {
    const e = cs[(i + 1) % 4]!;
    const n = Math.ceil(Math.hypot(e.x - a.x, e.z - a.z) / 2);
    return Array.from({ length: n }, (_, k) => ({ x: a.x + ((e.x - a.x) * k) / n, z: a.z + ((e.z - a.z) * k) / n }));
  });
}

/** Separating-axis test for two footprints, shrunk slightly so touching doesn't count. */
function overlaps(a: Vec2[], b: Vec2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < 4; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % 4]!;
      const nx = -(q.z - p.z);
      const nz = q.x - p.x;
      const len = Math.hypot(nx, nz);
      const project = (pts: Vec2[]) => pts.map((v) => (v.x * nx + v.z * nz) / len);
      const pa = project(a);
      const pb = project(b);
      if (Math.max(...pa) - 0.05 <= Math.min(...pb) || Math.max(...pb) - 0.05 <= Math.min(...pa)) return false;
    }
  }
  return true;
}

describe('city generator', () => {
  it('builds the same city from the same seed, and a different one from another', () => {
    const a = generateCity({ seed: 1930, rail });
    const b = generateCity({ seed: 1930, rail });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = cityFor(42);
    expect(c.buildings.length).not.toBe(a.buildings.length);
  });

  it.each([1930, 42, 7])('has every kind of district and landmark (seed %i)', (seed) => {
    const city = cityFor(seed);
    const kinds = new Set(city.buildings.map((b) => b.kind));
    for (const k of ['terrace', 'tenement', 'mill', 'warehouse', 'church', 'townHall'] as const) expect(kinds).toContain(k);
    expect(city.chimneys.length).toBeGreaterThan(10);
    expect(city.gasholders.length).toBeGreaterThan(0);
    expect(city.buildings.length).toBeGreaterThan(1000);
  });

  it.each([1930, 42, 7])('keeps clear of the railway and the canal (seed %i)', (seed) => {
    const city = cityFor(seed);
    const railField = new PointField(20);
    for (const p of rail) railField.add(p.x, p.z);
    const canal = new PointField(20);
    for (const p of city.canals[0]!.path) canal.add(p.x, p.z);
    // Blocks are checked every few metres; allow a little for the spaces between samples.
    const railMin = RAIL_CLEARANCE - 5;
    const canalMin = CANAL_CLEARANCE - 6;
    for (const b of city.buildings) {
      for (const p of outline(b)) {
        expect(railField.distance(p.x, p.z, 50)).toBeGreaterThan(railMin);
        expect(canal.distance(p.x, p.z, 50)).toBeGreaterThan(canalMin);
      }
    }
    for (const c of [...city.chimneys, ...city.gasholders]) {
      expect(railField.distance(c.x, c.z, 80)).toBeGreaterThan(railMin + ('radius' in c ? c.radius : 0));
    }
    // The canal never runs under the rails: it ends short of the branch where the branch crosses its course.
    for (const p of city.canals[0]!.path) expect(railField.distance(p.x, p.z, 60)).toBeGreaterThan(RAIL_CLEARANCE);
  });

  it.each([1930, 42])('never builds one building into another (seed %i)', (seed) => {
    const city = cityFor(seed);
    // Chimneys and gasholders as square footprints too.
    const things = [
      ...city.buildings.map((b) => ({ what: b.kind as string, pts: corners(b) })),
      ...city.chimneys.map((c) => ({ what: 'chimney', pts: corners({ ...c, length: c.baseRadius * 2, depth: c.baseRadius * 2, angle: 0 }) })),
      ...city.gasholders.map((g) => ({ what: 'gasholder', pts: corners({ ...g, length: g.radius * 2, depth: g.radius * 2, angle: 0 }) })),
      ...city.tanks.map((t) => ({ what: 'tank', pts: corners({ ...t, length: t.radius * 2, depth: t.radius * 2, angle: 0 }) })),
    ];
    // Bucket by position so this stays quick.
    const grid = new Map<string, number[]>();
    things.forEach((t, i) => {
      const xs = t.pts.map((p) => p.x);
      const zs = t.pts.map((p) => p.z);
      for (let gx = Math.floor(Math.min(...xs) / 50); gx <= Math.floor(Math.max(...xs) / 50); gx++) {
        for (let gz = Math.floor(Math.min(...zs) / 50); gz <= Math.floor(Math.max(...zs) / 50); gz++) {
          const k = `${gx},${gz}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k)!.push(i);
        }
      }
    });
    const clashes = new Set<string>();
    for (const bucket of grid.values()) {
      for (let i = 0; i < bucket.length; i++) {
        for (let j = i + 1; j < bucket.length; j++) {
          const a = things[bucket[i]!]!;
          const b = things[bucket[j]!]!;
          if (overlaps(a.pts, b.pts)) clashes.add(`${a.what}#${bucket[i]} / ${b.what}#${bucket[j]}`);
        }
      }
    }
    expect([...clashes]).toEqual([]);
  });

  it.each([1930, 42])('has shops, pubs, allotments, parks and somewhere to spend an evening (seed %i)', (seed) => {
    const city = cityFor(seed);
    const kinds = new Set(city.buildings.map((b) => b.kind));
    for (const k of ['shop', 'pub'] as const) expect(kinds).toContain(k);
    expect([...kinds].filter((k) => ['baths', 'cinema', 'chapel', 'club'].includes(k)).length).toBeGreaterThanOrEqual(3);
    expect(city.allotments.length).toBeGreaterThan(0);
    expect(city.parks.length).toBeGreaterThan(0);
    for (const b of city.buildings) if (b.sign) expect(Math.abs(b.sign.front)).toBe(1);
  });

  it.each([1930, 42, 7])('zones the city: works by the line, villas upwind, gas downwind (seed %i)', (seed) => {
    const network = generateNetwork(seed);
    // The city at the west end of the line.
    const city = generateCity(townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved])[0]!);
    const railField = new PointField(20);
    for (const p of sampleTrack(network.track)) railField.add(p.x, p.z);
    const mean = (kinds: string[], f: (b: Building) => number) => {
      const list = city.buildings.filter((b) => kinds.includes(b.kind));
      return list.reduce((n, b) => n + f(b), 0) / list.length;
    };
    const toLine = (b: Building) => railField.distance(b.x, b.z, 2000);
    expect(mean(['mill', 'works'], toLine)).toBeLessThan(mean(['terrace', 'tenement'], toLine));
    expect(city.buildings.some((b) => b.kind === 'villa')).toBe(true);
    expect(mean(['villa'], toLine)).toBeGreaterThan(mean(['terrace', 'tenement'], toLine));
    expect(mean(['villa'], (b) => b.x)).toBeLessThan(mean(['terrace', 'tenement', 'mill', 'works'], (b) => b.x));
    const middle = (city.bounds.minX + city.bounds.maxX) / 2;
    for (const g of city.gasholders) expect(g.x).toBeGreaterThan(middle);
    // It measures every building's distance to the line: slow alongside the other tests.
  }, 40_000);

  it.each([1930, 42, 7])('has a power station, ironworks, colliery and pumping station, with the grid carried out clear (seed %i)', (seed) => {
    const network = generateNetwork(seed);
    const rail = sampleTrack(network.track);
    const city = generateCity(townOptions(network, seed, [...rail, ...network.reserved])[0]!);
    const kinds = new Set(city.structures.map((s) => s.kind));
    for (const k of ['coolingTower', 'blastFurnace', 'stove', 'headframe', 'spoilHeap'] as const) expect(kinds).toContain(k);
    expect(city.vents.some((v) => v.plume === 'steam')).toBe(true);
    expect(city.powerLines.length).toBe(1);
    const line = city.powerLines[0]!;
    expect(line.pylons.length).toBeGreaterThan(3);
    const railField = new PointField(20);
    for (const p of rail) railField.add(p.x, p.z);
    for (const p of line.pylons) {
      expect(railField.near(p.x, p.z, 10)).toBe(false);
      for (const b of city.buildings) expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeGreaterThan(Math.hypot(b.length, b.depth) / 2 + 5);
    }
  });

  it.each([1930, 42, 7])("lays each town's centre out before its main station, with a square and the town hall on it (seed %i)", (seed) => {
    const network = generateNetwork(seed);
    const towns = [...network.towns, ...network.branches.map((b) => b.town)];
    townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved]).forEach((o, k) => {
      const name = towns[k]!.name;
      const station = o.station!;
      expect(station, name).toBeDefined();
      const plan = planTown(o);
      const from = (p: Vec2) => Math.hypot(p.x - station.x, p.z - station.z);
      // The centre's own district is out in front of the station, not behind it.
      expect(plan.centre.kind, name).toBe('centre');
      expect(from(plan.centre), name).toBeLessThan(260);
      const out = (p: Vec2) => (p.x - station.x) * Math.cos(station.angle) + (p.z - station.z) * Math.sin(station.angle);
      expect(out(plan.centre), name).toBeGreaterThan(100);
      // One town hall, and a square between it and the station. (A fishing port's too small for them: it has the sea there.)
      if (name === network.harbour?.name) return;
      const of = (what: string) => plan.frames.filter((f) => plan.special.get(f.id) === what);
      const [hall, ...more] = of('townHall');
      expect(more, name).toEqual([]);
      expect(from(hall!), name).toBeLessThan(300);
      const square = of('square').find((f) => f.district === plan.districts.indexOf(plan.centre));
      // (A small town at a branch's end has fewer blocks to choose from.)
      expect(from(square!), name).toBeLessThan(k < network.towns.length ? 140 : 160);
      expect(from(square!), name).toBeLessThan(from(hall!));
    });
  }, 60_000);

  it.each([1930, 42])("builds each industrial district round its principal works, with its hands' streets and a chapel (seed %i)", (seed) => {
    const network = generateNetwork(seed);
    const options = townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved]);
    // (A mill or steel town is all works and terraces: its hands live in the terrace districts.)
    for (const o of options.filter((o) => o.kind === 'city' || o.kind === 'through' || o.kind === 'market')) {
      const plan = planTown(o);
      const of = (di: number, what: string) => plan.frames.filter((f) => f.district === di && plan.special.get(f.id) === what);
      // (Not the strips along the railway, cut into small blocks to fit: those are all warehouses and works.)
      const sizeable = plan.districts.map((d, di) => ({ d, di })).filter(({ d, di }) => d.kind === 'industrial' && plan.frames.filter((f) => f.district === di && f.length >= 100 && f.depth >= 60).length >= 2);
      // Its works: its principal works, or the town's heavy industry, where that took its big blocks.
      const heavy = ['principal', 'gasworks', 'powerStation', 'ironworks', 'colliery'];
      const whole = sizeable.filter(({ di }) => heavy.some((w) => of(di, w).length > 0) && of(di, 'housing').length >= 2);
      expect(whole.length / sizeable.length).toBeGreaterThan(0.8);
      expect(whole.filter(({ di }) => of(di, 'chapel').length === 1).length / whole.length).toBeGreaterThan(0.6);
      // The streets further from the line than the works.
      const rail = new PointField(20);
      for (const p of o.rail) rail.add(p.x, p.z);
      for (const { di } of whole) for (const h of of(di, 'housing')) expect(rail.distance(h.x, h.z, 2000)).toBeGreaterThan(RAIL_CLEARANCE);
    }
    // Built, a small town's works, each under its tall chimney, have their terraces close about them.
    const town = generateCity(options[1]!);
    const chimneys = town.chimneys.filter((c) => c.height >= 48);
    expect(chimneys.length).toBeGreaterThan(2);
    for (const c of chimneys) expect(town.buildings.filter((b) => b.kind === 'terrace' && Math.hypot(b.x - c.x, b.z - c.z) < 400).length).toBeGreaterThan(10);
  }, 60_000);

  it.each([1930, 42])('builds villas round the suburban stations, a cemetery and a tip out from the centre, the colliery at the edge, and leaves little ground bare (seed %i)', (seed) => {
    const network = generateNetwork(seed);
    const options = townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved]);
    expect(options.some((o) => (o.suburbs ?? []).length > 0)).toBe(true);
    // (The towns on the main line: the one at a branch's end is too small for a tip and a colliery out at its edge.)
    for (const o of options.slice(0, network.towns.length)) {
      const plan = planTown(o);
      const b = plan.bounds;
      for (const s of o.suburbs ?? []) expect(plan.districts.some((d) => d.kind === 'villas' && Math.hypot(d.x - s.x, d.z - s.z) < 420)).toBe(true);
      const of = (what: string) => plan.frames.filter((f) => plan.special.get(f.id) === what);
      const fromCentre = (f: Vec2) => Math.hypot(f.x - plan.centre.x, f.z - plan.centre.z);
      expect(of('cemetery').length).toBeGreaterThan(0);
      expect(of('tip').length).toBeGreaterThan(0);
      for (const f of [...of('cemetery'), ...of('tip')]) expect(fromCentre(f)).toBeGreaterThan(800);
      // The colliery at the foot of the hills, or out at the town's edge.
      const hills = new PointField(50);
      for (const p of o.open ?? []) hills.add(p.x, p.z);
      const pit = of('colliery')[0]!;
      const edge = Math.min(pit.x - b.minX, b.maxX - pit.x, pit.z - b.minZ, b.maxZ - pit.z);
      expect(Math.min(edge, hills.distance(pit.x, pit.z, 3000))).toBeLessThan(350);
      // Rough ground: not built on, nor street, railway, canal or hill.
      const built = new PointField(20);
      for (const f of plan.frames) {
        const C = Math.cos(f.angle);
        const S = Math.sin(f.angle);
        for (let a = -f.length / 2; a <= f.length / 2; a += 5) for (let d = -f.depth / 2; d <= f.depth / 2; d += 5) built.add(f.x + a * C - d * S, f.z + a * S + d * C);
      }
      let rough = 0;
      let all = 0;
      for (let x = b.minX; x < b.maxX; x += 20) {
        for (let z = b.minZ; z < b.maxZ; z += 20) {
          all++;
          if (!built.near(x, z, 14) && !plan.rail.near(x, z, 20) && !plan.canalField.near(x, z, 15) && !hills.near(x, z, 25)) rough++;
        }
      }
      expect(rough / all).toBeLessThan(0.13);
    }
  }, 120_000);

  it.each([1930, 1, 4])('gives a through town a large station, its building on the front and clear of the town (seed %i)', (seed) => {
    const network = generateNetwork(seed);
    const through = network.towns.find((t) => t.kind === 'through')!;
    const large = network.stations.filter((s) => s.large);
    expect(large.length).toBe(1);
    const s = large[0]!;
    expect(s.name.startsWith(through.name) || network.stations.filter((x) => x.from >= through.c0 && x.from <= through.c1).length === 1).toBe(true);
    // Its building, the grand one with a clock tower, behind the Down platform.
    const mid = s.path[Math.floor(s.path.length / 2)]!;
    const building = network.buildings.filter((b) => b.kind === 'station').reduce((a, b) => (Math.hypot(b.x - mid.x, b.z - mid.z) < Math.hypot(a.x - mid.x, a.z - mid.z) ? b : a));
    expect(building.length).toBeGreaterThanOrEqual(60);
    expect(building.tower).toBeDefined();
    // Nothing of the town's on its ground.
    const k = network.towns.indexOf(through);
    const city = generateCity(townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved])[k]!);
    const cos = Math.cos(building.angle);
    const sin = Math.sin(building.angle);
    for (const b of city.buildings) {
      const dx = b.x - building.x;
      const dz = b.z - building.z;
      const along = dx * cos + dz * sin;
      const across = -dx * sin + dz * cos;
      expect(Math.abs(along) < building.length / 2 && Math.abs(across) < building.depth / 2).toBe(false);
    }
  }, 60_000);

  it('makes each town a kind of its own, chosen by the seed, and builds it to suit', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const network = generateNetwork(seed);
      const [city, ...rest] = network.towns;
      expect(city!.kind).toBe('city');
      for (const t of rest) {
        seen.add(t.kind!);
        if (t.size === 'small') expect(['market', 'mill', 'steel']).toContain(t.kind);
        else expect(['through', 'mill', 'steel']).toContain(t.kind);
        // A works town's first yard serves its works; a market town's is a country yard.
        const yards = network.yards.filter((y) => y.kind !== 'marshalling' && network.places.find((p) => p.kind === 'yard' && p.name.startsWith(y.name) && p.chainage >= t.c0 && p.chainage <= (t.c1 || Infinity)));
        if (t.kind === 'market') expect(yards.map((y) => y.kind)).toEqual(['country']);
        if (t.kind === 'mill' || t.kind === 'steel') {
          const works = yards.find((y) => y.kind === 'town');
          expect(works?.works?.kind).toBe(t.kind === 'mill' ? 'mill' : 'foundry');
        }
      }
    }
    expect([...seen].sort()).toEqual(['market', 'mill', 'steel', 'through']);
    // Built: a steel town's works are blast furnaces, a mill town's mills, and either is mostly works and terraces.
    for (const [seed, kind] of [[2, 'steel'], [1, 'mill']] as const) {
      const network = generateNetwork(seed);
      const k = network.towns.findIndex((t) => t.kind === kind);
      const o = townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved])[k]!;
      const plan = planTown(o);
      const share = plan.districts.filter((d) => d.kind === 'industrial' || d.kind === 'terraces').length / plan.districts.length;
      expect(share).toBeGreaterThan(0.85);
      const town = generateCity(o);
      if (kind === 'steel') expect(town.structures.filter((s) => s.kind === 'blastFurnace').length).toBeGreaterThan(6);
      else expect(town.buildings.filter((b) => b.kind === 'mill').length).toBeGreaterThan(10);
    }
  }, 120_000);

  it('lays a road round every block, clear of the railway', () => {
    const city = cityFor(1930);
    const railField = new PointField(20);
    for (const p of rail) railField.add(p.x, p.z);
    for (const b of city.blocks) {
      expect(b.road).toBeGreaterThanOrEqual(0);
      expect(b.road).toBeLessThanOrEqual(8);
      // The road's outer corners stay off the ballast.
      const c = b.corners;
      const cx = (c[0].x + c[2].x) / 2;
      const cz = (c[0].z + c[2].z) / 2;
      for (const p of c) {
        const d = Math.hypot(p.x - cx, p.z - cz);
        const out = { x: p.x + ((p.x - cx) / d) * b.road, z: p.z + ((p.z - cz) / d) * b.road };
        expect(railField.distance(out.x, out.z, 10)).toBeGreaterThan(3);
      }
    }
  });

  it('packs the blocks close: little ground left bare between districts', () => {
    const city = cityFor(1930);
    const area = city.blocks.reduce((sum, b) => {
      const [a, p, , d] = b.corners;
      return sum + Math.hypot(p.x - a.x, p.z - a.z) * Math.hypot(d.x - a.x, d.z - a.z);
    }, 0);
    const bounds = (city.bounds.maxX - city.bounds.minX) * (city.bounds.maxZ - city.bounds.minZ);
    expect(area / bounds).toBeGreaterThan(0.45);
  });

  it('builds each tile the same on its own as in the whole town, in any order', () => {
    const whole = cityFor(1930);
    const plan = planTown({ seed: 1930, rail });
    const tiles = cityTiles(plan.bounds);
    const reversed = [...tiles].reverse().map(([tx, tz]) => ({ key: `${tx},${tz}`, tile: generateCityTile(plan, tx, tz) }));
    const byKey = new Map(reversed.map((t) => [t.key, t.tile]));
    const buildings = tiles.flatMap(([tx, tz]) => byKey.get(`${tx},${tz}`)!.buildings);
    expect(JSON.stringify(buildings)).toBe(JSON.stringify(whole.buildings));
    const blocks = tiles.flatMap(([tx, tz]) => byKey.get(`${tx},${tz}`)!.blocks);
    expect(JSON.stringify(blocks)).toBe(JSON.stringify(whole.blocks));
    // A tile's district centres don't move when the town is drawn bigger.
    const bigger = planTown({ seed: 1930, rail, bounds: { minX: -1300, maxX: 1300 + 370 * 2, minZ: -1000, maxZ: 1000 } });
    for (const d of plan.districts.filter((d) => d.x < 900)) {
      const same = bigger.districts.find((e) => e.id === d.id)!;
      expect([same.x, same.z]).toEqual([d.x, d.z]);
    }
  }, 20_000);

  it('is quick enough to build at load', () => {
    const t0 = performance.now();
    generateCity({ seed: 99, rail });
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
