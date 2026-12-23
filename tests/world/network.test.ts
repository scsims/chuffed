import { describe, expect, it } from 'vitest';
import { buildYardBox, JINTY, Railway, type Direction, type Track, type TrackEvent } from '../../src/sim';
import { dockToWorld, generateNetwork, generateTowns, RAIL_CLEARANCE, sampleTrack, TRACK_SPACING, VIADUCT_HEIGHT, type Vec2 } from '../../src/world';

const SEEDS = [1930, 1, 2, 3, 42, 77, 1066, 2024];

/** Run the whole length of a running line from one buffer stop, returning where it ended and what it met. */
function runLine(track: Track, name: string, from: 'west' | 'east') {
  const ends = track.segments
    .filter((s) => s.name === name)
    .flatMap((s) => (['A', 'B'] as const).filter((end) => track.isEndOfLine({ seg: s.id, end })).map((end) => ({ seg: s.id, end })));
  expect(ends).toHaveLength(2);
  const [start] = ends
    .map((e) => ({ e, x: track.endPoseOutward(e).x }))
    .sort((a, b) => (from === 'west' ? a.x - b.x : b.x - a.x));
  const { e } = start!;
  const seg = track.segment(e.seg);
  // Facing into the line, away from the buffer stop.
  const pos = { seg: e.seg, s: e.end === 'A' ? 0 : seg.length, dir: (e.end === 'A' ? 1 : -1) as Direction };
  const r = track.move(pos, 100_000);
  return { ...r, endX: track.poseAt(r.position).x, names: new Set(r.events.map((x) => x.type)) };
}

/** Which town a yard's frame lies in. */
const inTownOf = (n: ReturnType<typeof generateNetwork>, f: { x: number; z: number }) => {
  const c = n.terrain.line.locate(f.x, f.z)!.c;
  return n.towns.findIndex((t) => c >= t.c0 - 500 && c <= t.c1 + 500);
};

describe('the railway network', () => {
  it('is the same every time for the same seed, and different for another', () => {
    const a = generateNetwork(1930);
    const b = generateNetwork(1930);
    const c = generateNetwork(1931);
    const shape = (n: ReturnType<typeof generateNetwork>) => n.track.segments.map((s) => [s.length.toFixed(6), s.geometry.start.x.toFixed(6), s.name]);
    expect(shape(a)).toEqual(shape(b));
    expect(a.yards.map((y) => y.name)).toEqual(b.yards.map((y) => y.name));
    expect(shape(a)).not.toEqual(shape(c));
  });

  it.each(SEEDS)('joins up without gaps or kinks (seed %i)', (seed) => {
    expect(generateNetwork(seed).track.checkConnections()).toEqual([]);
  });

  it.each(SEEDS)('runs through three towns, with open country between, their yards and stations in order (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    expect(n.towns.map((t) => t.size)).toEqual(['large', 'small', 'large']);
    expect(n.country).toHaveLength(2);
    // Each stretch of country lies between two towns, and is a good few kilometres.
    n.country.forEach(([c0, c1], i) => {
      expect(c0).toBe(n.towns[i]!.c1);
      expect(c1).toBe(n.towns[i + 1]!.c0);
      expect(c1 - c0).toBeGreaterThan(6500);
    });
    expect(n.length).toBeGreaterThan(25_000);
    // Two yards and two stations in the city and a marshalling yard towards its edge, one of each in the small town, and two of each in the far town.
    expect(n.yards).toHaveLength(6);
    expect(n.yards.map((y) => y.kind === 'marshalling')).toEqual([false, false, true, false, false, false]);
    const marshalling = n.yards[2]!;
    expect(inTownOf(n, marshalling.layout.frame)).toBe(0);
    expect(n.stations).toHaveLength(5);
    const inTown = (c: number) => n.towns.findIndex((t) => c >= t.c0 && c <= t.c1);
    expect(n.stations.map((s) => inTown(s.from))).toEqual([0, 0, 1, 2, 2]);
    // The small town's station is named for the town.
    expect(n.stations[2]!.name.startsWith(n.towns[1]!.name)).toBe(true);
    const names = [...n.yards.map((y) => y.name), ...n.stations.map((s) => s.name)];
    expect(new Set(names).size).toBe(names.length);
    const homeX = n.yards.map((y) => n.track.poseAt(y.layout.sites.downHome).x);
    expect(homeX).toEqual([...homeX].sort((a, b) => a - b));
  });

  it.each(SEEDS)('runs end to end on each line, meeting only trailing points the right way, but for the junctions (seed %i)', (seed) => {
    const { track, junctions, minerals, crossCountry } = generateNetwork(seed);
    // The passenger branch's junction's and each mineral branch's, west to east; and that with the line across the country, on the Up.
    const across = junctions.filter((j) => j.name === crossCountry?.junctions.main);
    const facing = [...junctions.filter((j) => !j.branch && !across.includes(j)).map((j) => ({ c: j.chainage, p: j.layout.points.facing })), ...minerals.map((m) => ({ c: m.chainage, p: m.layout.points.facing }))]
      .sort((a, b) => a.c - b.c)
      .map((x) => x.p);
    // Down trains run east, Up trains west.
    const down = runLine(track, 'Down main', 'west');
    const up = runLine(track, 'Up main', 'east');
    for (const r of [down, up]) {
      expect(r.blocked).toBe(true);
      // The only facing points a train meets are at the junctions, where the Down main and a branch part.
      const met = r.events.filter((e: TrackEvent) => e.type === 'points-facing').map((e) => ('points' in e ? e.points : ''));
      expect(met).toEqual(r === down ? facing : across.map((j) => j.layout.points.facing));
      expect(r.names.has('points-run-through')).toBe(false);
    }
    expect(down.endX).toBeGreaterThan(1500);
    expect(up.endX).toBeLessThan(-1500);
    const yards = generateNetwork(seed).yards.length;
    // Out of the terminus, then past each yard's junction and the crossover beyond it, and the line across the country's coming in.
    expect(down.events.filter((e: TrackEvent) => e.type === 'points-trailing')).toHaveLength(1 + 2 * yards + across.length);
    // The Up line passes each yard's crossover, the branches' junctions, and the dock branch's and the engine shed's points on its way in.
    expect(up.events.filter((e: TrackEvent) => e.type === 'points-trailing')).toHaveLength(yards + 3 + minerals.length);
    expect(track.segment(down.position.seg).name).toBe('Down main');
  });

  it.each(SEEDS)('runs out along the branch and back, meeting only trailing points but for the junctions and a harbour siding (seed %i)', (seed) => {
    const { track, junctions, branches, fishQuays = [] } = generateNetwork(seed);
    const j = junctions[0]!;
    const branch = branches[0]!;
    // Out: down the main, over the junction set for the branch, to the buffers at the end of Platform 1.
    track.setPoints(j.layout.points.facing, 'reverse');
    const out = runLine(track, 'Down main', 'west');
    expect(out.blocked).toBe(true);
    expect(track.segment(out.position.seg).name).toBe('Platform 1');
    const outFacing = out.events.filter((e: TrackEvent) => e.type === 'points-facing').map((e) => ('points' in e ? e.points : ''));
    expect(outFacing).toEqual([j.layout.points.facing, ...fishQuays.map((q) => q.points)]);
    // Back: from the buffers at the end of Platform 2, up the branch, over the diamond on to the Up main, and in to the terminus.
    track.setPoints(j.layout.points.trailing, 'reverse');
    const back = track.move(branch.start, 100_000);
    expect(back.blocked).toBe(true);
    const off = junctions.filter((x) => x.branch === branch.name).map((x) => x.layout.points.facing);
    expect(back.events.flatMap((e: TrackEvent) => (e.type === 'points-facing' && 'points' in e ? [e.points] : []))).toEqual(off);
    expect(back.events.some((e: TrackEvent) => e.type === 'points-run-through')).toBe(false);
    expect(track.segment(back.position.seg).name).toBe('Up main');
    expect(back.events.some((e: TrackEvent) => e.type === 'points-trailing' && 'points' in e && e.points === j.layout.points.trailing)).toBe(true);
    expect(track.poseAt(back.position).x).toBeLessThan(-1500);
  });

  it.each([...SEEDS, 4, 5, 7, 35])('runs across the country from the branch town to the last one and back, not by the city (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { track, junctions } = n;
    const x = n.crossCountry!;
    const off = junctions.find((j) => j.name === x.junctions.branch)!.layout.points;
    const on = junctions.find((j) => j.name === x.junctions.main)!.layout.points;
    for (const p of [off.facing, off.trailing, on.facing, on.trailing]) track.setPoints(p, 'reverse');
    const met = (r: ReturnType<typeof runLine>) => r.events.flatMap((e: TrackEvent) => (e.type === 'points-facing' && 'points' in e ? [e.points] : []));
    const east = track.move(n.branches[0]!.start, 100_000);
    expect(track.segment(east.position.seg).name).toBe('Down main');
    expect(track.poseAt(east.position).x).toBeGreaterThan(10_000);
    expect(met(east as ReturnType<typeof runLine>)).toEqual([off.facing]);
    const west = runLine(track, 'Up main', 'east');
    expect(track.segment(west.position.seg).name).toBe('Platform 1');
    // And in to the branch town, a fishing harbour's siding, if it has one.
    expect(met(west)).toEqual([on.facing, ...(n.fishQuays ?? []).map((q) => q.points)]);
    for (const r of [east, west]) expect(r.events.some((e: TrackEvent) => e.type === 'points-run-through')).toBe(false);
    // A good way, by two villages, clear of the main but at its end; its stations on level ground.
    expect(x.length).toBeGreaterThan(12_000);
    expect(x.stations).toHaveLength(2);
    // Never round on itself and over its own rails.
    let [turned, left, right] = [0, 0, 0];
    x.centreline.forEach((p, i) => {
      const was = x.centreline[Math.max(0, i - 1)]!.heading;
      turned += Math.atan2(Math.sin(p.heading - was), Math.cos(p.heading - was));
      left = Math.min(left, turned);
      right = Math.max(right, turned);
    });
    expect(right - left).toBeLessThan(3.6);
    for (const p of x.centreline.filter((p) => p.chainage < x.length - 3000 && p.chainage % 50 === 0)) expect(Math.abs(n.terrain.line.locate(p.x, p.z)?.t ?? Infinity)).toBeGreaterThan(150);
    // The ground never over its rails, nor the water.
    for (const p of x.centreline.filter((p) => p.chainage % 25 === 0)) {
      expect(n.terrain.heightAt(p.x, p.z)).toBeLessThan(0.05);
      expect(n.terrain.fromWater(p.x, p.z)).toBeGreaterThan(100);
    }
    for (const v of x.villages) expect(n.terrain.heightAt(v.x, v.z)).toBeLessThan(0.5);
  });

  it('does without the line across the country where there\'s no way for it', () => {
    const n = generateNetwork(54);
    expect(n.crossCountry).toBeUndefined();
    expect(n.junctions).toHaveLength(1);
    expect(n.track.checkConnections()).toEqual([]);
  });

  it.each(SEEDS)('keeps the yards level on the ground, and no gradient steeper than 1 in 70 (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    // (The centre line's heights are every 5 m: the summit's level is long enough to have some.)
    const summit = Math.max(0, ...n.branches.flatMap((b) => b.centreline.map((p) => p.y)));
    expect(summit).toBeLessThan(40);
    for (const s of n.track.segments) {
      expect(Math.abs(s.geometry.grade)).toBeLessThanOrEqual(1 / 70 + 1e-9);
      expect(s.geometry.start.y).toBeGreaterThanOrEqual(-1e-9);
      // (But for a great bridge over an estuary, and a branch's own lines over the hills.)
      const top = /^Branch (Down|Up)$/.test(s.name ?? '') ? summit : n.river?.great ? n.river.height : VIADUCT_HEIGHT;
      expect(s.geometry.start.y).toBeLessThanOrEqual(top + 1e-9);
    }
    for (const y of n.yards) {
      const t = n.track;
      for (const seg of [y.layout.headshunt, ...y.layout.roadSegments]) expect(t.segment(seg).geometry.grade).toBe(0);
      expect(t.poseAt(y.layout.sites.downHome).y).toBeCloseTo(0, 9);
    }
  });

  it.each(SEEDS)('lays the Down line to the left of the centre line and the Up to the right, one spacing apart (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    // The crossovers between the lines aside.
    const crossing = (name: string) =>
      name === 'Crossover' ||
      / P[78] reverse$/.test(name) ||
      name.startsWith('Branch ') ||
      [...n.junctions, ...n.minerals].some((j) => name === `${j.layout.points.trailing} reverse` || name === `${j.layout.points.facing} reverse`) ||
      n.minerals.some((m) => name === `${m.name} branch`);
    const samples = n.track.segments.filter((s) => !crossing(s.name ?? '')).flatMap((s) => {
      const k = Math.ceil(s.length);
      return Array.from({ length: k + 1 }, (_, i) => ({ ...n.track.poseAt({ seg: s.id, s: (s.length * i) / k, dir: 1 }), name: s.name ?? '' }));
    });
    for (const p of n.centreline.filter((_, i) => i % 25 === 0)) {
      const right = { x: -Math.sin(p.heading), z: Math.cos(p.heading) };
      const near = samples.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2.5);
      const side = (q: { x: number; z: number }) => (q.x - p.x) * right.x + (q.z - p.z) * right.z;
      const left = near.filter((q) => side(q) < 0);
      const rightSide = near.filter((q) => side(q) > 0);
      expect(left.length).toBeGreaterThan(0);
      expect(rightSide.length).toBeGreaterThan(0);
      expect(Math.min(...left.map((q) => -side(q)))).toBeCloseTo(TRACK_SPACING / 2, 1);
      expect(Math.min(...rightSide.map((q) => side(q)))).toBeCloseTo(TRACK_SPACING / 2, 1);
      // The Up main, or the legs of points in it (a crossover's, the dock branch's).
      expect(rightSide.every((q) => q.name === 'Up main' || / P\d+ (normal|reverse)$/.test(q.name))).toBe(true);
      // Running lines at formation height.
      for (const q of near) expect(q.y).toBeCloseTo(p.y, 1);
    }
  });
  it('builds in a few milliseconds', () => {
    // The best of three: the others may have been held up by whatever else the computer was doing.
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      for (const seed of SEEDS) generateNetwork(seed);
      best = Math.min(best, (performance.now() - t0) / SEEDS.length);
    }
    // Some 30 km of line through three towns. (GitHub's runners are several times slower than a desktop.)
    expect(best).toBeLessThan(process.env.CI ? 600 : 150);
  });
});

describe('the yard boxes on the network', () => {
  it.each(SEEDS)('lays a crossover beyond each yard whose two ends meet (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    for (const y of n.yards) {
      const cross = y.layout.junction.crossover!;
      const down = n.track.points(cross.down);
      n.track.setPoints(cross.up, 'reverse');
      // Along the Down end's reverse leg and the diagonal, through the Up end on to the Up main.
      const leg = n.track.move({ seg: down.reverse.seg, s: 0, dir: 1 }, 1000);
      expect(n.track.segment(leg.position.seg).name).toBe('Up main');
      expect(leg.events.filter((e) => e.type === 'points-run-through')).toEqual([]);
      // The diagonal meets the Up end's leg end to end: same place, opposite headings.
      const diagonal = n.track.segment(n.track.next({ seg: down.reverse.seg, end: 'B' })!.seg);
      expect(diagonal.name).toBe('Crossover');
      const end = n.track.poseAt({ seg: diagonal.id, s: diagonal.length, dir: 1 });
      const upLeg = n.track.points(cross.up).reverse.seg;
      const legEnd = n.track.poseAt({ seg: upLeg, s: n.track.segment(upLeg).length, dir: 1 });
      expect(Math.hypot(end.x - legEnd.x, end.z - legEnd.z)).toBeLessThan(1e-6);
      expect(Math.cos(end.heading - legEnd.heading)).toBeCloseTo(-1, 9);
    }
  });

  it.each([1930, 42])('lets an engine out of a yard set back over the crossover and go west on the Up (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const railway = new Railway(n.track);
    const boxes = n.yards.map((y) => ({ y, ...buildYardBox(railway, y.layout, `${y.name} Sidings`) }));
    // Each engine stands on the Down main east of the disc, facing west, as if just out of the yard.
    const locos = boxes.map(({ y }) => railway.addVehicle(JINTY, n.track.move(y.layout.sites.crossover!.disc, -25).position));
    const step = (seconds: number, speed?: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        if (speed !== undefined) for (const l of locos) l.velocity = speed;
        railway.step(1 / 30);
        for (const b of boxes) b.signalman.update(1 / 30);
      }
    };
    for (const l of locos) l.controls!.whistle = true;
    step(0.5);
    for (const l of locos) l.controls!.whistle = false;
    step(30);
    for (const b of boxes) {
      for (const lever of [11, 12, 13, 8]) expect(b.box.lever(lever).state).toBe('reverse');
      // With the crossover set over, nothing can be cleared along either main through it.
      expect(b.box.pull(2, 'reverse').ok).toBe(false);
      expect(b.box.pull(9, 'reverse').ok).toBe(false);
    }
    step(40, 4);
    expect(railway.drainEvents().filter((e) => e.type === 'points-run-through')).toEqual([]);
    for (const l of locos) expect(n.track.segment(l.position.seg).name).toBe('Up main');
    for (const b of boxes) expect(b.signalman.drainEvents().filter((e) => e.type === 'spad')).toEqual([]);
  });

  it.each([1930, 42])('gives a train in each yard the road out on to the Down main (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const railway = new Railway(n.track);
    const boxes = n.yards.map((y) => ({ y, ...buildYardBox(railway, y.layout, `${y.name} Sidings`) }));
    const locos = boxes.map(({ y }) => {
      n.track.setPoints(y.layout.ladder[0]!, 'reverse');
      const at = n.track.move(y.layout.sites.yardExit, -30).position;
      return railway.addVehicle(JINTY, at);
    });
    const step = (seconds: number, speed?: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        if (speed !== undefined) for (const l of locos) l.velocity = speed;
        railway.step(1 / 30);
        for (const b of boxes) b.signalman.update(1 / 30);
      }
    };
    for (const l of locos) {
      l.controls!.whistle = true;
      step(0.5);
      l.controls!.whistle = false;
    }
    step(20);
    for (const b of boxes) expect(b.box.lever(7).state).toBe('reverse');
    step(40, 5);
    const events = railway.drainEvents();
    expect(events.filter((e) => e.type === 'points-run-through')).toEqual([]);
    for (const l of locos) expect(n.track.segment(l.position.seg).name).toBe('Down main');
    for (const b of boxes) {
      const spads = b.signalman.drainEvents().filter((e) => e.type === 'spad');
      expect(spads).toEqual([]);
    }
  });

  it('keeps the city off the railway, viaducts and platforms included', () => {
    const n = generateNetwork(1930);
    const rail = sampleTrack(n.track);
    const city = generateTowns(n, 1930, rail);
    expect(city.buildings.length).toBeGreaterThan(3000);
    // Rail points bucketed by position, so each building checks only those nearby.
    const cell = (x: number) => Math.floor(x / RAIL_CLEARANCE);
    const grid = new Map<string, Vec2[]>();
    for (const p of rail) {
      const k = `${cell(p.x)},${cell(p.z)}`;
      grid.set(k, [...(grid.get(k) ?? []), p]);
    }
    const near = city.buildings.filter((b) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((grid.get(`${cell(b.x) + i},${cell(b.z) + j}`) ?? []).some((p) => Math.hypot(p.x - b.x, p.z - b.z) < RAIL_CLEARANCE)) return true;
      return false;
    });
    expect(near).toEqual([]);
    // Three towns' worth of city.
  }, 30_000);
});

/** Is p inside the polygon? (Even-odd rule.) */
function inside(poly: Vec2[], p: Vec2): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

describe('the docks', () => {
  it.each(SEEDS)('joins every quay road to the Up main (seed %i)', (seed) => {
    const { track, docks } = generateNetwork(seed);
    for (const seg of Object.values(docks.quays)) {
      // From the quay's buffer stop back towards the junction.
      const s = track.segment(seg);
      const r = track.move({ seg, s: s.length - 1, dir: -1 }, 1500);
      // On the Up main (or a crossover's points, which are part of it).
      expect(track.segment(r.position.seg).name).toMatch(/^Up main$| P\d normal$/);
    }
  });

  it.each(SEEDS)('keeps the water clear of the track, and the basin and river where they belong (seed %i)', (seed) => {
    const { track, docks, river } = generateNetwork(seed);
    // (But for the bridge over the river across the country.)
    const bridged = river ? [...river.west, ...[...river.east].reverse()] : [];
    for (const p of sampleTrack(track, 2)) if (!(river && inside(bridged, p))) expect(inside(docks.water, p)).toBe(false);
    const { basin, channel } = docks;
    const mid = (a: number, b: number) => (a + b) / 2;
    expect(inside(docks.water, dockToWorld(docks, mid(basin.x0, basin.x1), mid(basin.z0, basin.z1)))).toBe(true);
    expect(inside(docks.water, dockToWorld(docks, mid(channel.x0, channel.x1), mid(channel.z0, channel.z1)))).toBe(true);
    expect(inside(docks.water, dockToWorld(docks, basin.x0 - 30, 200))).toBe(true);
    // The quays themselves are dry.
    expect(inside(docks.water, dockToWorld(docks, mid(basin.x0, basin.x1), docks.roads.north))).toBe(false);
    expect(inside(docks.water, dockToWorld(docks, mid(basin.x0, basin.x1), docks.quayRoad.z))).toBe(false);
  }, 60_000);

  it('keeps the city out of the water and off the quays', () => {
    const n = generateNetwork(1930);
    const city = generateTowns(n, 1930, [...sampleTrack(n.track), ...n.reserved]);
    const ours = new Set(n.buildings);
    const wet = city.buildings.filter((b) => !ours.has(b) && inside(n.docks.water, b));
    expect(wet).toEqual([]);
    const { basin } = n.docks;
    const onQuay = city.buildings.filter((b) => {
      const dx = b.x - n.docks.origin.x;
      const dz = b.z - n.docks.origin.z;
      const h = n.docks.origin.heading;
      const x = dx * Math.cos(h) + dz * Math.sin(h);
      const z = -dx * Math.sin(h) + dz * Math.cos(h);
      return x > basin.x0 && x < basin.x1 && z > 6 && z < basin.z1 + 40;
    });
    expect(onQuay).toEqual([]);
  }, 60_000);
});

describe('water', () => {
  const network = generateNetwork(1234);
  it('has a column at each platform end, the shed, the docks, every yard, each branch terminus and each shed of a works\'s own', () => {
    expect(network.waterColumns.length).toBe(4 + network.yards.length + network.branches.length + network.minerals.reduce((k, m) => k + (m.steelworks ? 2 : m.internal ? 1 : 0), 0));
  });

  it('stands its columns clear of the track', () => {
    const rail = sampleTrack(network.track, 0.5);
    for (const c of network.waterColumns) {
      // A vehicle is under 1.4 m either side of its track; the column's plinth is 0.35 m.
      const nearest = rail.reduce((m, p) => Math.min(m, Math.hypot(p.x - c.x, p.z - c.z)), Infinity);
      expect(nearest).toBeGreaterThan(1.9);
      expect(nearest).toBeLessThan(3);
    }
  });
});

describe('bridges', () => {
  const network = generateNetwork(1234);
  it('crosses the river twice in the city and once in each other town, clear of the docks, from bank to bank', () => {
    expect(network.bridges.length).toBe(network.towns.length + 1);
    for (const b of network.bridges) {
      expect(b.length).toBeGreaterThan(b.span);
      // Both ends on dry land: outside the water's outline.
      for (const end of [-1, 1]) {
        const p = { x: b.x + Math.cos(b.angle) * end * (b.length / 2), z: b.z + Math.sin(b.angle) * end * (b.length / 2) };
        let inside = false;
        const w = network.docks.water;
        for (let i = 0, j = w.length - 1; i < w.length; j = i++) {
          const a = w[i]!;
          const c = w[j]!;
          if (a.z > p.z !== c.z > p.z && p.x < ((c.x - a.x) * (p.z - a.z)) / (c.z - a.z) + a.x) inside = !inside;
        }
        expect(inside).toBe(false);
      }
    }
  });
});
