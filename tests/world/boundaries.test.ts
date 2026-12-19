import { describe, expect, it } from 'vitest';
import { BOUNDARY_HEIGHT, crossingFrom, generateCity, generateNetwork, planBoundaries, sampleTrack } from '../../src/world';

describe('railway boundary', () => {
  const network = generateNetwork(1930);
  const xs = network.centreline.map((p) => p.x);
  const city = generateCity({
    seed: 1930,
    rail: [...sampleTrack(network.track), ...network.reserved],
    line: network.centreline,
    bounds: { minX: Math.min(...xs) - 250, maxX: Math.max(...xs) - 100, minZ: -1000, maxZ: 1000 },
    open: network.terrain.ground(),
  });
  network.terrain.setCanals(city.canals.map((c) => c.path));
  const plan = planBoundaries(network, city);
  const rail = sampleTrack(network.track, 4);
  const points = plan.runs.flatMap((r) => r.points);

  it('fences both sides of the line', () => {
    for (const side of [1, -1]) {
      const length = plan.runs
        .filter((r) => r.side === side)
        .reduce((n, r) => n + r.points.slice(1).reduce((m, p, i) => m + Math.hypot(p.x - r.points[i]!.x, p.z - r.points[i]!.z), 0), 0);
      expect(length).toBeGreaterThan(network.length * 0.3);
    }
  });

  it("keeps clear of every track, but for the level crossings' gate posts", () => {
    const atPost = (p: { x: number; z: number }) =>
      network.levelCrossings.some((c) => {
        const q = crossingFrom(c, p.x, p.z);
        return Math.abs(q.u) < c.gate + 0.1 && Math.abs(q.v) < c.gate + 0.1;
      });
    for (const p of points) {
      if (atPost(p)) continue;
      let d = Infinity;
      for (const q of rail) d = Math.min(d, Math.hypot(p.x - q.x, p.z - q.z));
      expect(d).toBeGreaterThan(3);
    }
    // Every point against every rail point: slow when the suite runs alongside.
  }, 30000);

  it('keeps the signal boxes inside, on the line side of the boundary', () => {
    const frame = network.terrain.line;
    for (const box of [...network.yards, ...network.junctions.filter((j) => !j.branch), ...network.minerals].map((x) => x.layout.box)) {
      const at = frame.locate(box.x, box.z)!;
      const side = at.t >= 0 ? 1 : -1;
      // The boundary that side, where it passes the box.
      for (const r of plan.runs.filter((x) => x.side === side)) {
        for (const p of r.points) {
          const f = frame.locate(p.x, p.z);
          if (f && Math.abs(f.c - at.c) < 8) expect(Math.abs(f.t)).toBeGreaterThan(Math.abs(at.t) + 5);
        }
      }
    }
  });

  it('uses several styles, each run in one', () => {
    const styles = new Set(plan.runs.map((r) => r.style));
    expect(styles.size).toBeGreaterThanOrEqual(5);
    for (const r of plan.runs) expect(BOUNDARY_HEIGHT[r.style]).toBeGreaterThan(1);
  });

  it('stands on the ground, and nowhere over a tunnel or along a viaduct (at the foot of an embankment)', () => {
    const { terrain } = network;
    for (const p of points) {
      expect(Math.abs(p.y - terrain.heightAt(p.x, p.z))).toBeLessThan(0.5);
      const f = terrain.line.locate(p.x, p.z)!;
      expect(terrain.inTunnel(f.c)).toBe(false);
      const near = network.centreline.reduce((m, q) => (Math.abs(q.chainage - f.c) < Math.abs(m.chainage - f.c) ? q : m));
      // Along an embankment, down at its foot, not up beside the track.
      if (terrain.embanked(f.c)) {
        // (Or where its slope meets the country rising, out in the open: the ground falls no further beyond.)
        const l = terrain.at(f.c);
        const d = Math.hypot(p.x - l.x, p.z - l.z);
        const out = { x: p.x + ((p.x - l.x) / d) * 2, z: p.z + ((p.z - l.z) / d) * 2 };
        if (p.y >= Math.max(0.3, near.y / 2)) expect(terrain.heightAt(out.x, out.z)).toBeGreaterThan(p.y - 0.1);
      }
      else expect(near.y).toBeLessThan(0.5);
    }
  });

  it('leaves a gate into each goods yard, but the marshalling yard', () => {
    expect(plan.gates.length).toBe(network.yards.filter((y) => y.kind !== 'marshalling').length);
  });

  it('is the same from the same seed', () => {
    expect(planBoundaries(network, city)).toEqual(plan);
  });
});
