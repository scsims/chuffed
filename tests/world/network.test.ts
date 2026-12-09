import { describe, expect, it } from 'vitest';
import { buildYardBox, JINTY, Railway, type Direction, type Track, type TrackEvent } from '../../src/sim';
import { generateCity, generateNetwork, RAIL_CLEARANCE, sampleTrack, TRACK_SPACING, VIADUCT_HEIGHT } from '../../src/world';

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

  it.each(SEEDS)('has two yards and two stations, in order along the line (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    expect(n.yards).toHaveLength(2);
    expect(n.stations).toHaveLength(2);
    const names = [...n.yards.map((y) => y.name), ...n.stations.map((s) => s.name)];
    expect(new Set(names).size).toBe(names.length);
    const homeX = n.yards.map((y) => n.track.poseAt(y.layout.sites.downHome).x);
    expect(homeX[0]).toBeLessThan(homeX[1]!);
  });

  it.each(SEEDS)('runs end to end on each line, meeting only trailing points the right way (seed %i)', (seed) => {
    const { track } = generateNetwork(seed);
    // Down trains run east, Up trains west.
    const down = runLine(track, 'Down main', 'west');
    const up = runLine(track, 'Up main', 'east');
    for (const r of [down, up]) {
      expect(r.blocked).toBe(true);
      expect(r.names.has('points-facing')).toBe(false);
      expect(r.names.has('points-run-through')).toBe(false);
    }
    expect(down.endX).toBeGreaterThan(1500);
    expect(up.endX).toBeLessThan(-1500);
    expect(down.events.filter((e: TrackEvent) => e.type === 'points-trailing')).toHaveLength(2);
    expect(track.segment(down.position.seg).name).toBe('Down main');
  });

  it.each(SEEDS)('keeps the yards level on the ground, and no gradient steeper than 1 in 70 (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    for (const s of n.track.segments) {
      expect(Math.abs(s.geometry.grade)).toBeLessThanOrEqual(1 / 70 + 1e-9);
      expect(s.geometry.start.y).toBeGreaterThanOrEqual(-1e-9);
      expect(s.geometry.start.y).toBeLessThanOrEqual(VIADUCT_HEIGHT + 1e-9);
    }
    for (const y of n.yards) {
      const t = n.track;
      for (const seg of [y.layout.headshunt, ...y.layout.roadSegments]) expect(t.segment(seg).geometry.grade).toBe(0);
      expect(t.poseAt(y.layout.sites.downHome).y).toBeCloseTo(0, 9);
    }
  });

  it.each(SEEDS)('lays the Down line to the left of the centre line and the Up to the right, one spacing apart (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const samples = n.track.segments.flatMap((s) => {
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
      expect(rightSide.every((q) => q.name === 'Up main')).toBe(true);
      // Running lines at formation height.
      for (const q of near) expect(q.y).toBeCloseTo(p.y, 1);
    }
  });
  it('builds in a few milliseconds', () => {
    const t0 = performance.now();
    for (const seed of SEEDS) generateNetwork(seed);
    expect((performance.now() - t0) / SEEDS.length).toBeLessThan(50);
  });
});

describe('the yard boxes on the network', () => {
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
    const xs = n.centreline.map((p) => p.x);
    const city = generateCity({ seed: 1930, rail, line: n.centreline, bounds: { minX: Math.min(...xs) + 100, maxX: Math.max(...xs) - 100, minZ: -1000, maxZ: 1000 } });
    expect(city.buildings.length).toBeGreaterThan(3000);
    const near = city.buildings.filter((b) => rail.some((p) => Math.hypot(p.x - b.x, p.z - b.z) < RAIL_CLEARANCE));
    expect(near).toEqual([]);
  });
});
