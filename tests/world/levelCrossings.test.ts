import { describe, expect, it } from 'vitest';
import { allYards, crossingFrom, crossingToWorld, CrossingKeepers, generateNetwork, KEEPER_SIGHT, LineFrame, planBoundaries, sampleTrack, type LevelCrossing } from '../../src/world';

describe('level crossings', () => {
  for (const seed of [1930, 7, 4242]) {
    const network = generateNetwork(seed);
    const rail = sampleTrack(network.track, 0.5);

    it(`seed ${seed}: one short of each yard, on the line between the mains`, () => {
      // Not the marshalling yard's: nothing there for the carts.
      expect(network.levelCrossings).toHaveLength(allYards(network).filter((y) => y.kind !== 'marshalling').length);
      for (const c of network.levelCrossings) {
        const branch = network.branches.find((b) => b.name === c.branch);
        const f = (branch ? new LineFrame(branch.centreline) : network.terrain.line).locate(c.x, c.z);
        expect(Math.abs(f!.t), c.name).toBeLessThan(0.2);
      }
    });

    it(`seed ${seed}: the road meets only the two mains, square to them`, () => {
      for (const c of network.levelCrossings) {
        const near = rail.map((p) => crossingFrom(c, p.x, p.z)).filter((p) => Math.abs(p.u) < c.gate + 1 && Math.abs(p.v) < c.reach);
        // The two mains, and nothing else, under the road.
        const across = near.map((p) => p.v);
        expect(Math.max(...across), c.name).toBeLessThan(2.2);
        expect(Math.min(...across), c.name).toBeGreaterThan(-2.2);
        expect(across.some((v) => v > 1.4) && across.some((v) => v < -1.4), c.name).toBe(true);
        // Nothing along the lane either, until it's into the yard.
        const lane = rail.map((p) => crossingFrom(c, p.x, p.z)).filter((p) => p.u > c.gate && p.u < c.lane.to && Math.abs(p.v - c.lane.v) < c.lane.width / 2 + 1.5);
        expect(lane, c.name).toHaveLength(0);
      }
    });
  }

  describe('the railway fence', () => {
    const network = generateNetwork(1930);
    const plan = planBoundaries(network, { districts: [], canals: [] } as never);

    it('stops at the gate posts each side of the road, and has the yard gate on the lane', () => {
      // (The fence is the main line's only.)
      const onMain = network.levelCrossings.filter((c) => !c.branch);
      for (const c of onMain) {
        const near = plan.runs.flatMap((r) => r.points.map((p) => crossingFrom(c, p.x, p.z))).filter((p) => Math.abs(p.v) < 60);
        // Nothing across the road.
        expect(near.filter((p) => Math.abs(p.u) < c.gate - 0.01), c.name).toHaveLength(0);
        // Each side of the line, a post at each kerb.
        for (const su of [1, -1]) for (const sv of [1, -1]) {
          expect(near.some((p) => Math.hypot(p.u - su * c.gate, p.v - sv * c.gate) < 0.05), `${c.name} ${su} ${sv}`).toBe(true);
        }
        const gate = plan.gates.find((g) => {
          const p = crossingFrom(c, g.x, g.z);
          return Math.abs(p.u - c.gate) < 0.1 && Math.abs(p.v - c.lane.v) < 0.1;
        });
        expect(gate, c.name).toBeDefined();
      }
      expect(plan.gates).toHaveLength(onMain.length);
    });
  });

  describe('the keeper', () => {
    const c: LevelCrossing = { name: 'Test crossing', x: 0, y: 0, z: 0, heading: 0, gate: 4.6, reach: 90, lane: { v: 34, width: 4.5, to: 20 } };
    // A straight line along x: chainage x + 1000, offset −z.
    const line = { locate: (x: number, z: number) => ({ c: x + 1000, t: -z }) };
    const train = { key: {} };
    const at = (u: number, v = 1.8) => ({ ...train, ...crossingToWorld(c, u, v) });

    it('opens the road with no train about, shuts it as one comes, and opens it again once it has gone by', () => {
      const k = new CrossingKeepers([c], line);
      k.update(0.1, []);
      expect(k.open[0]).toBe(1);
      // Coming, well off: nothing yet.
      k.update(0.1, [at(-KEEPER_SIGHT - 40)]);
      k.update(0.1, [at(-KEEPER_SIGHT - 20)]);
      expect(k.open[0]).toBe(1);
      // In sight: the gates swing over, and are shut long before it's there.
      let u = -KEEPER_SIGHT + 10;
      for (let t = 0; t < 10; t += 0.1, u += 2) k.update(0.1, [at(u)]);
      expect(k.open[0]).toBe(0);
      // On the crossing, and just by: still shut.
      k.update(0.1, [at(0)]);
      k.update(0.1, [at(20)]);
      expect(k.open[0]).toBe(0);
      // Gone by: open again.
      for (let t = 0, w = 40; t < 10; t += 0.1, w += 2) k.update(0.1, [at(w)]);
      expect(k.open[0]).toBe(1);
    });

    it("minds a branch's crossing by the branch's own line, not the main's", () => {
      // The main runs a long way off; the branch is the straight line by the crossing.
      const main = { locate: () => null };
      const k = new CrossingKeepers([{ ...c, branch: 'Elsewhere' }], main, new Map([['Elsewhere', line]]));
      let u = -KEEPER_SIGHT + 10;
      for (let t = 0; t < 10; t += 0.1, u += 2) k.update(0.1, [at(u)]);
      expect(k.open[0]).toBe(0);
    });

    it("doesn't heed what's in the yard beside the line", () => {
      const k = new CrossingKeepers([c], line);
      for (let u = -200; u < 0; u += 5) k.update(0.5, [at(u, 15.3)]);
      expect(k.open[0]).toBe(1);
    });
  });
});
