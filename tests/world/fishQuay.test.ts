import { describe, expect, it } from 'vitest';
import { FISH_QUAY, generateNetwork, insetTrack, LineFrame, quayLine, signedDistance, wallAt } from '../../src/world';

/**
 * A fishing port's siding: off the Up main on the seaward side, down to two
 * roads on the quay by the fish market, all on the level at the streets'
 * height, and clear of the sea, the railway's buildings and other tracks.
 */
describe('the fish quay sidings', () => {
  it.each([4, 12, 1934, 44])("run along a mill town's harbour, off its branch, with nothing moved for them (seed %i)", (seed) => {
    const n = generateNetwork(seed);
    const { track } = n;
    const [q] = n.fishQuays!;
    expect(q!.town).toBe(n.harbour!.name);
    // Everything about the branch's points joins up, in line and end to end.
    for (const id of [q!.points, q!.crossover.up, q!.crossover.down]) {
      const p = track.points(id);
      for (const e of [p.toe, p.normal, p.reverse]) {
        const [at, out] = [track.endPoseOutward(e), track.next(e)!];
        // (Its toe leads to one leg or the other; each leg's far end to what's beyond it.)
        const far = e === p.toe ? out : track.next({ seg: e.seg, end: 'B' })!;
        const [x, y] = e === p.toe ? [at, track.endPoseOutward(far)] : [track.endPoseOutward({ seg: e.seg, end: 'B' }), track.endPoseOutward(far)];
        expect(Math.hypot(x.x - y.x, x.z - y.z)).toBeLessThan(0.02);
        expect(Math.cos(x.heading - y.heading)).toBeLessThan(-0.99999);
      }
    }
    // Clear of the water and the buildings, all the way; and long enough on the quay for its train.
    for (const id of [...q!.line, q!.roads.market]) {
      const { length } = track.segment(id);
      for (let s = 0; s <= length; s += 4) {
        const p = track.poseAt({ seg: id, s, dir: 1 });
        expect(Math.abs(p.y)).toBeLessThan(0.01);
        expect(signedDistance(p, n.harbour!.water)).toBeGreaterThan(2.4);
        for (const b of n.buildings) expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeGreaterThan(1.8 + Math.min(b.length, b.depth) / 2);
      }
    }
    expect(track.segment(q!.roads.market).length).toBeGreaterThan(200);
  }, 30000);

  it.each([['coast', 1930], ['coast', 42], ['wakes', 3], ['mill', 4], ['mill', 12]] as const)('make one line from the main to the end of the quay, for the map (%s, seed %i)', (region, seed) => {
    const n = generateNetwork(seed, region);
    for (const q of n.fishQuays!) {
      const { points, off, quay, length } = quayLine(n.track, q);
      for (let i = 1; i < points.length; i++) {
        expect(Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z)).toBeGreaterThan(4.9);
        expect(Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z)).toBeLessThan(5.01);
      }
      const line = new LineFrame(points);
      // The siding's points where it leaves the main; and all of both roads on beyond the way down, side by side.
      const toe = n.track.endPoseOutward(n.track.points(q.points).reverse);
      expect(line.locate(toe.x, toe.z)!.c).toBeCloseTo(off, 1);
      const middle = (seg: number | string) => n.track.poseAt({ seg: seg as never, s: n.track.segment(seg as never).length / 2, dir: 1 });
      const market = middle(q.roads.market);
      const at = line.locate(market.x, market.z)!;
      expect(Math.abs(at.t)).toBeLessThan(0.1);
      expect(at.c).toBeGreaterThan(quay);
      expect(at.c).toBeLessThan(length);
      if (!q.roads.edge) continue;
      const edge = middle(q.roads.edge);
      expect(Math.abs(line.locate(edge.x, edge.z)!.t)).toBeCloseTo(FISH_QUAY.market - FISH_QUAY.edge, 1);
    }
  }, 30000);

  it('are let into the paving where they run through it', () => {
    for (const [seed, region] of [[1930, 'coast'], [4, 'mill']] as const) {
      const n = generateNetwork(seed, region);
      const pieces = insetTrack(n);
      const paved = (id: number) => pieces.filter((x) => x.seg === id).reduce((sum, x) => sum + x.to - x.from, 0);
      const q = n.fishQuays![0]!;
      expect(paved(q.roads.market)).toBeGreaterThan(0.9 * Math.min(130, n.track.segment(q.roads.market).length));
      // But out on the way down to the quay it's laid as any other.
      expect(paved(q.junction.sites.upHome.seg)).toBe(0);
      expect(paved(n.track.points(q.points).reverse.seg)).toBe(0);
    }
  }, 30000);

  it.each([
    ['coast', 1930], ['coast', 42], ['coast', 7], ['coast', 1934], ['coast', 2024], ['coast', 3],
    ['wakes', 1930], ['wakes', 42], ['wakes', 7], ['wakes', 1934], ['wakes', 3], ['wakes', 12],
  ] as const)('run from the main down to the quay (%s, seed %i)', (region, seed) => {
    const n = generateNetwork(seed, region);
    const { line } = n.terrain;
    const ports = n.shore!.fronts.filter((f) => f.harbour);
    expect(n.fishQuays?.map((q) => q.town)).toEqual(ports.map((f) => f.town));
    for (const q of n.fishQuays!) {
      const front = ports.find((f) => f.town === q.town)!;
      const own = new Set([...q.line, q.roads.market, q.roads.edge!]);
      // All of it joined up, from the points on the main.
      const points = n.track.points(q.points);
      expect(own.has(q.line[0]!)).toBe(true);
      const leg = n.track.segment(points.reverse.seg);
      const starts = n.track.poseAt({ seg: q.line[0]!, s: 0, dir: 1 });
      const ends = n.track.poseAt({ seg: leg.id, s: leg.length, dir: 1 });
      expect(Math.hypot(starts.x - ends.x, starts.z - ends.z)).toBeLessThan(0.01);
      expect(q.line.reduce((sum, id) => sum + n.track.segment(id).length, 0)).toBeLessThan(1400);
      for (const id of own) {
        const { length } = n.track.segment(id);
        for (let s = 0; s <= length; s += 6) {
          const p = n.track.poseAt({ seg: id, s, dir: 1 });
          expect(Math.abs(p.y)).toBeLessThan(0.01);
          const on = line.locate(p.x, p.z)!;
          const w = wallAt(front.wall, on.c);
          expect((p.x - w.x) * Math.sin(w.heading) - (p.z - w.z) * Math.cos(w.heading)).toBeGreaterThan(3);
          for (const b of n.buildings) expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeGreaterThan(1.8 + Math.min(b.length, b.depth) / 2);
        }
      }
      // Each road long enough for eight vans, between the market and the edge.
      for (const id of [q.roads.market, q.roads.edge!]) expect(n.track.segment(id).length).toBeGreaterThan(100);
      expect(FISH_QUAY.market).toBeLessThan(12 - 2);
    }
  }, 30000);
});
