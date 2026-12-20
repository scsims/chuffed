import { describe, expect, it } from 'vitest';
import { Railway } from '../../src/sim';
import { BOAT, craneRoads, DockShipping, DockWork, dockToWorld, generateNetwork, inPolygon, mulberry32, signedDistance, TUG, type DockShip, type WithDocks, type Sailing } from '../../src/world';

const setUp = (n: WithDocks, sailing: Sailing | null = null, now = 8 * 3600) => {
  const work = new DockWork(new Railway(n.track), n.docks, mulberry32(5));
  const bridges = n.bridges.filter((b) => b.opens && n.terrain.line.locate(b.x, b.z)!.c < n.terrain.line.locate(n.docks.origin.x, n.docks.origin.z)!.c);
  const shipping = new DockShipping(n.docks, bridges, work, 7, now, sailing);
  work.moored = () => shipping.moored;
  return { work, shipping, bridges };
};

/** Points round a hull, round at the ends, in the world. */
const outline = (p: { x: number; z: number; heading: number }, length: number, beam: number) => {
  const half = (length - beam) / 2;
  return Array.from({ length: 25 }, (_, i) => -half + (2 * half * i) / 24).map((u) => ({ x: p.x + Math.cos(p.heading) * u, z: p.z + Math.sin(p.heading) * u, r: beam / 2 }));
};

describe("the docks' ships", () => {
  it.each([42, 4])('come and go clear of the quays, each other and the tug, with the bridges open for them (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { docks } = n;
    const { work, shipping, bridges } = setUp(n);
    // The water by the docks: all of its edge would take too long.
    const near = docks.water.filter((p) => Math.hypot(p.x - docks.fairway[0]!.x, p.z - docks.fairway[0]!.z) < 900);
    const kinds = new Set<string>();
    const berthsSeen = new Set<number>();
    let last: string | null = null;
    let least = Infinity;
    let tugged = 0;
    let begun = 0;
    const told: string[] = [];
    for (let t = 0; t < 14 * 3600; t += 0.5) {
      work.update(0.5);
      shipping.update(0.5, 8 * 3600 + t, null);
      told.push(...shipping.drainNews());
      const m = shipping.movement;
      if (!m) {
        begun = t;
        continue;
      }
      // None stuck.
      expect(t - begun, `${m.ship.name} ${m.way} ${m.stage} at ${m.s.toFixed(0)}`).toBeLessThan(80 * 60);
      const key = `${shipping.moved} ${m.way}`;
      if (key !== last) {
        last = key;
        kinds.add(m.way === 'in' ? 'in' : m.ship.west ? 'astern' : 'ahead');
        berthsSeen.add(m.berth);
      }
      if (m.ship.state !== 'moving' || Math.round(t * 2) % 10) continue;
      const hull = outline(m.ship.pose, m.ship.spec.length, m.ship.spec.beam);
      for (const b of shipping.riverBridges) if (Math.hypot(b.x - m.ship.pose.x, b.z - m.ship.pose.z) < m.ship.spec.length / 2 + 40) expect(b.bridge.turn).toBe(1);
      const local = (p: { x: number; z: number }) => {
        const { x, z, heading } = docks.origin;
        return { x: (p.x - x) * Math.cos(heading) + (p.z - z) * Math.sin(heading), z: -(p.x - x) * Math.sin(heading) + (p.z - z) * Math.cos(heading) };
      };
      const at = hull.map((p) => ({ ...local(p), r: p.r }));
      if (at.some((p) => p.z + p.r > 124 && p.z - p.r < 156 && p.x > docks.channel.x0 - 10 && p.x < docks.channel.x1 + 4)) expect(shipping.quayBridge.turn).toBe(1);
      if (Math.abs(at[12]!.x - docks.channel.x0) < 500) {
        for (const p of hull) least = Math.min(least, -signedDistance(p, near) - p.r);
        // The rest at their berths, and the narrow boats.
        for (const o of [...shipping.moored.map((s: DockShip) => [s.x, s.z, s.spec.length / 2, s.spec.beam / 2] as const), ...docks.boats.map((b) => [b.x, b.z, BOAT.length / 2, BOAT.beam / 2] as const)]) {
          for (const p of at) least = Math.min(least, Math.hypot(Math.max(0, Math.abs(p.x - o[0]) - o[2]), Math.max(0, Math.abs(p.z - o[1]) - o[3])) - p.r);
        }
        // The cranes by her out of the way.
        for (const c of work.cranes) {
          const tip = { x: c.x.at + Math.sin(c.slew.at) * c.out.at, z: c.z + Math.cos(c.slew.at) * c.out.at };
          for (const p of at) expect(Math.hypot(p.x - tip.x, p.z - tip.z) - p.r).toBeGreaterThan(1);
        }
      }
      const { tug } = shipping;
      const world = dockToWorld(docks, tug.x, tug.z);
      const hers = outline({ ...world, heading: tug.heading + docks.origin.heading }, TUG.length, TUG.beam);
      if (tug.line) tugged++;
      for (const a of hers) {
        expect(-signedDistance(a, near) - a.r, `the tug ${tug.x.toFixed(0)},${tug.z.toFixed(0)}`).toBeGreaterThan(0);
        for (const b of hull) expect(Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r, `the tug and the ${m.ship.name} ${m.way} at ${m.s.toFixed(0)}`).toBeGreaterThan(1);
      }
    }
    expect(least).toBeGreaterThan(0.6);
    expect(shipping.moved).toBeGreaterThan(8);
    expect([...kinds].sort()).toEqual(['ahead', 'astern', 'in']);
    expect(berthsSeen.size).toBeGreaterThan(2);
    expect(tugged).toBeGreaterThan(20);
    expect(told.some((x) => /casting off from the (North|South) quay$/.test(x))).toBe(true);
    expect(bridges.length).toBeGreaterThan(0);
    // The way down to the sea's all water.
    for (const p of docks.fairway.filter((_, i) => i % 40 === 0)) expect(inPolygon(p, docks.water)).toBe(true);
  }, 600_000);

  it("sails when she's booked to, once she has her coal, and not for ever waiting for it", () => {
    const n = generateNetwork(42);
    const now = 8 * 3600;
    for (const coaled of [now + 70 * 60, now + 80 * 60, Infinity]) {
      let t = now;
      const { work, shipping } = setUp(n, { berth: 3, at: now + 75 * 60, ready: () => t >= coaled });
      const ship = shipping.fleet[3]!;
      let left = 0;
      const told: string[] = [];
      for (; t < now + 2 * 3600 && !left; t++) {
        work.update(1);
        shipping.update(1, t, null);
        told.push(...shipping.drainNews());
        if (ship.state === 'moving') left = (t - now) / 60;
      }
      const want = coaled === Infinity ? 95 : Math.max(75, (coaled - now) / 60);
      expect(left).toBeGreaterThanOrEqual(want);
      expect(left).toBeLessThan(want + 8);
      expect(told.some((x) => x.includes('without her coal'))).toBe(coaled === Infinity);
    }
  }, 120_000);

  it("leaves a ship that's on the move alone, and the cranes go back to work after", () => {
    const n = generateNetwork(42);
    const { work, shipping } = setUp(n);
    let t = 0;
    while (shipping.movement?.stage !== 'under way' && t < 3600) {
      work.update(0.5);
      shipping.update(0.5, 8 * 3600 + t, null);
      t += 0.5;
    }
    const ship = shipping.movement!.ship;
    expect(shipping.moored).not.toContain(ship);
    const by = work.cranes.filter((c) => c.aside);
    expect(by.length).toBeGreaterThan(0);
    const lifts = by.map((c) => c.lifts);
    for (let k = 0; k < 2 * 3600; k += 0.5) {
      work.update(0.5);
      shipping.update(0.5, 8 * 3600 + t + k, null);
    }
    expect(by.some((c, i) => c.lifts > lifts[i]!)).toBe(true);
    expect(craneRoads(n.docks).length).toBe(2);
  }, 120_000);
});
