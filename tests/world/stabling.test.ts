import { describe, expect, it } from 'vitest';
import { generateNetwork, type Network } from '../../src/world';

const SEEDS = [3, 7, 30, 42, 1930];

/** Every two metres of all the track, with the name of the road it's on. */
const railsOf = (n: Network) => n.track.segments.flatMap((s) => Array.from({ length: Math.ceil(s.length / 2) + 1 }, (_, k) => ({ ...n.track.poseAt({ seg: s.id, s: Math.min(s.length, k * 2), dir: 1 }), name: s.name ?? '' })));
const local = (p: { x: number; z: number }, o: { x: number; z: number; angle: number }) => {
  const [dx, dz] = [p.x - o.x, p.z - o.z];
  return { u: dx * Math.cos(o.angle) + dz * Math.sin(o.angle), v: -dx * Math.sin(o.angle) + dz * Math.cos(o.angle) };
};
type Box = { x: number; z: number; angle: number; length: number; depth: number; what: string };
/** Whether two boxes overlap: no axis of either parts them. */
function overlap(a: Box, b: Box): boolean {
  const corners = (q: Box) => [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([i, j]) => ({ x: q.x + (i! * q.length * Math.cos(q.angle) - j! * q.depth * Math.sin(q.angle)) / 2, z: q.z + (i! * q.length * Math.sin(q.angle) + j! * q.depth * Math.cos(q.angle)) / 2 }));
  const [ca, cb] = [corners(a), corners(b)];
  return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].every((t) => {
    const on = (cs: typeof ca) => cs.map((c) => c.x * Math.cos(t) + c.z * Math.sin(t));
    const [pa, pb] = [on(ca), on(cb)];
    return Math.max(...pa) > Math.min(...pb) && Math.max(...pb) > Math.min(...pa);
  });
}

describe("where a large works's engines are kept", () => {
  it.each(SEEDS)('is a shed over the end of their road, with coal and water beside the way in (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const rails = railsOf(n);
    const lines = n.minerals.flatMap((m) => [m.internal, m.steelworks?.iron, m.steelworks?.steel].flatMap((w) => (w ? [w] : [])));
    const sheds = n.industry.structures.filter((s) => s.kind === 'locoShed');
    expect(lines.length).toBeGreaterThan(0);
    expect(sheds).toHaveLength(lines.length);
    lines.forEach((w, i) => {
      const shed = sheds[i]!;
      const { stand } = w.roads.find((r) => /ngine road$/.test(r.name))!;
      const home = local(n.track.poseAt(stand), shed);
      // The column square with her where she's stood ready, near enough to reach her filler (1.39 m from her middle), and clear of her.
      const { column, ready } = w.stabling!;
      const out = n.track.poseAt(n.track.move({ ...stand, dir: -stand.dir as 1 | -1 }, ready).position);
      const to = local(column, { ...out, angle: out.heading });
      expect(Math.abs(to.u)).toBeLessThan(0.05);
      expect(Math.abs(to.v)).toBeCloseTo(2.45, 1);
      expect(Math.abs(home.u)).toBeLessThan(shed.length! / 2);
      expect(shed.roads!.some((r) => Math.abs(r - home.v) < 0.1)).toBe(true);
      expect(shed.roads).toHaveLength(w.stabling!.spare ? 2 : 1);
    });
    for (const s of n.industry.structures) {
      if (s.kind !== 'locoShed' && s.kind !== 'coalStaithe' && s.kind !== 'waterTank') continue;
      let within = 0;
      for (const r of rails) {
        const { u, v } = local(r, s);
        if (Math.abs(u) > s.length! / 2 + 1) continue;
        // Only a shed's own roads go into it, down the middle of its doorways.
        if (Math.abs(v) < s.radius) {
          expect(s.kind).toBe('locoShed');
          expect(Math.min(...s.roads!.map((x) => Math.abs(x - v))), `${r.name} in its shed`).toBeLessThan(0.1);
          within++;
        } else expect(Math.abs(v) - s.radius, `${r.name} by a ${s.kind}`).toBeGreaterThan(s.kind === 'locoShed' ? 2 : 1.9);
      }
      expect(within > 0).toBe(s.kind === 'locoShed');
    }
  });

  it.each([3, 7, 11, 30])('has a second road at a steelworks, for a spare engine (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { steel } = n.minerals.find((m) => m.kind === 'steelworks')!.steelworks!;
    const home = n.track.poseAt(steel.roads.find((r) => r.name === 'Steel engine road')!.stand);
    const spare = n.track.poseAt(steel.stabling!.spare!);
    expect(Math.hypot(spare.x - home.x, spare.z - home.z)).toBeCloseTo(6, 1);
  });
});

describe("a works's outbuildings", () => {
  it.each(SEEDS)('stand on the level, clear of the track and of one another (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const rails = railsOf(n);
    for (const m of n.minerals) {
      const E = m.works;
      const near = (p: { x: number; z: number }) => Math.hypot(p.x - E.x, p.z - E.z) < 1400;
      const about = n.buildings.filter(near);
      const small = about.filter((b) => b.storeys === 1 && b.length < 27 && b.height < 6.1);
      expect(small.length, m.name).toBeGreaterThanOrEqual(m.internal || m.steelworks ? 9 : 4);
      // Men's rooms among them, with a fire in.
      expect(small.filter((b) => b.stack).length, m.name).toBeGreaterThanOrEqual(2);
      const boxes: Box[] = [
        ...about.map((b) => ({ ...b, what: b.kind })),
        ...n.industry.structures.filter((s) => near(s) && s.kind !== 'conveyor' && s.kind !== 'headframe').map((s) => ({ ...s, length: s.length ?? s.radius * 1.4, depth: s.radius * (s.length ? 2 : 1.4), what: s.kind })),
      ];
      for (const b of small) {
        const me = { ...b, what: b.kind };
        for (const o of boxes) if (Math.hypot(o.x - b.x, o.z - b.z) > 0.01) expect(overlap(me, o), `${m.name}: a ${b.kind} in a ${o.what}`).toBe(false);
        for (const [i, j] of [[-1, -1], [1, 1], [0, 0]] as const) {
          const [x, z] = [b.x + (i * b.length * Math.cos(b.angle) - j * b.depth * Math.sin(b.angle)) / 2, b.z + (i * b.length * Math.sin(b.angle) + j * b.depth * Math.cos(b.angle)) / 2];
          expect(Math.abs(n.terrain.heightAt(x, z)), `${m.name}: ground under a ${b.kind}`).toBeLessThan(0.35);
        }
        for (const r of rails) {
          const { u, v } = local(r, b);
          expect(Math.abs(u) < b.length / 2 + 2.4 && Math.abs(v) < b.depth / 2 + 2.4, `${m.name}: a ${b.kind} on the track`).toBe(false);
        }
      }
    }
  });
});
