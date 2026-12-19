import { describe, expect, it } from 'vitest';
import { CANAL, canalCuts, canalOutline, dockToWorld, generateCity, generateNetwork, inPolygon, planTown, sampleTrack, townOptions, type CanalArm, type Vec2 } from '../../src/world';

/** How far a point is from a polyline. */
function fromPath(p: Vec2, path: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
  }
  return best;
}

describe('the canal', () => {
  const seeds = [1930, 1, 42];
  const towns = seeds.map((seed) => {
    const network = generateNetwork(seed);
    const rail = [...sampleTrack(network.track), ...network.reserved];
    return { seed, network, city: generateCity(townOptions(network, seed, rail)[0]!) };
  });

  it('passes under the branch in its cutting, with room for a boat and a horse on the towpath', () => {
    for (const { network, city } of towns) {
      const canal = city.canals[0]!;
      expect(canal.underRail.length).toBeGreaterThanOrEqual(1);
      for (const b of canal.underRail) {
        // Carried on both sides of the bridge, not ended at it.
        const i = canal.path.reduce((k, p, j) => (Math.hypot(p.x - b.x, p.z - b.z) < Math.hypot(canal.path[k]!.x - b.x, canal.path[k]!.z - b.z) ? j : k), 0);
        expect(i).toBeGreaterThan(5);
        expect(i).toBeLessThan(canal.path.length - 6);
        // The rails there, and the room beneath the girders.
        const poses = network.track.segments
          .filter((s) => s.name === 'Branch Down' || s.name === 'Branch Up')
          .flatMap((s) => Array.from({ length: Math.ceil(s.length / 2) + 1 }, (_, k) => network.track.poseAt({ seg: s.id, s: Math.min(s.length, k * 2), dir: 1 })))
          .filter((p) => Math.hypot(p.x - b.x, p.z - b.z) < b.length / 2);
        expect(poses.length).toBeGreaterThan(0);
        for (const p of poses) {
          const under = p.y - CANAL.railDeck;
          expect(under - CANAL.level).toBeGreaterThanOrEqual(3);
          expect(under - (CANAL.level + CANAL.towpathAbove)).toBeGreaterThanOrEqual(2.5);
          // Spanning the whole cutting, both lines on it.
          const across = Math.abs(-(p.x - b.x) * Math.sin(b.angle) + (p.z - b.z) * Math.cos(b.angle));
          expect(across).toBeLessThan(b.width / 2);
        }
        // Wherever the tracks are, the cutting's walls are within the bridge's length: its abutments stand behind them.
        const u = { x: Math.cos(b.angle), z: Math.sin(b.angle) };
        // (Every metre of the walls, about the crossing.)
        const walls = canalOutline(canal);
        for (let k = 0; k < walls.length; k++) {
          const w0 = walls[k]!;
          const w1 = walls[(k + 1) % walls.length]!;
          const n = Math.max(1, Math.ceil(Math.hypot(w1.x - w0.x, w1.z - w0.z)));
          for (let m = 0; m <= n; m++) {
            const dx = w0.x + ((w1.x - w0.x) * m) / n - b.x;
            const dz = w0.z + ((w1.z - w0.z) * m) / n - b.z;
            const along = Math.abs(dx * u.x + dz * u.z);
            if (Math.abs(-dx * u.z + dz * u.x) < b.width / 2 && along < 50) expect(along).toBeLessThan(b.length / 2);
          }
        }
      }
      // The road bridges' arches spring from its towpaths.
      for (const b of city.bridges.filter((x) => x.kind === 'humpback')) expect(b.waterLevel).toBe(CANAL.level);
    }
  });

  it('has narrow boats on the water, tied up clear of the bridges and of each other', () => {
    for (const { city } of towns) {
      const canal = city.canals[0]!;
      // (A handful, by chance: how many have room depends on where the bridges fall.)
      expect(canal.boats.length).toBeGreaterThan(1);
      const bridges: Vec2[] = [...city.bridges, ...canal.underRail];
      for (const b of canal.boats) {
        const f = { x: Math.cos(b.angle), z: Math.sin(b.angle) };
        const r = { x: -f.z, z: f.x };
        for (const [u, v] of [
          [b.length / 2, 1.05],
          [b.length / 2, -1.05],
          [-b.length / 2, 1.05],
          [-b.length / 2, -1.05],
        ] as const) {
          const corner = { x: b.x + f.x * u + r.x * v, z: b.z + f.z * u + r.z * v };
          expect(fromPath(corner, canal.path)).toBeLessThan(canal.width / 2 + 0.5);
        }
        for (const q of bridges) expect(Math.hypot(q.x - b.x, q.z - b.z)).toBeGreaterThan(30);
      }
      // No two in the same water: abreast a beam apart at least, or nose to tail.
      for (let i = 0; i < canal.boats.length; i++) {
        for (let j = i + 1; j < canal.boats.length; j++) {
          const a = canal.boats[i]!;
          const b = canal.boats[j]!;
          const f = { x: Math.cos(a.angle), z: Math.sin(a.angle) };
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const along = Math.abs(dx * f.x + dz * f.z);
          const across = Math.abs(-dx * f.z + dz * f.x);
          expect(along > a.length || across > 2.1).toBe(true);
        }
      }
    }
  });

  // (Eight seeds' first towns, planned but not built.)
  const arms = [...seeds, 2, 4, 6, 1924, 30].map((seed) => {
    const network = generateNetwork(seed);
    const plan = planTown(townOptions(network, seed, [...sampleTrack(network.track), ...network.reserved])[0]!);
    return { seed, network, plan };
  });

  it('has an arm under the main line and up a lock to the docks', () => {
    for (const { seed, network, plan } of arms) {
      const arm = plan.arm!;
      expect(arm, `${seed}`).toBeTruthy();
      const { docks } = network;
      // Its lock's head at the basin's end, with only the gate's thickness of ground between.
      const { lock } = arm;
      const head = { x: lock.x + Math.cos(lock.angle) * lock.length, z: lock.z + Math.sin(lock.angle) * lock.length };
      const end = dockToWorld(docks, docks.basin.x1, 75);
      expect(Math.hypot(head.x - end.x, head.z - end.z)).toBeLessThan(0.7);
      expect(lock.upper).toBe(docks.waterLevel);
      // Every track over it is on its bridge.
      const cut = canalCuts([plan.canal, arm]);
      expect(cut).toHaveLength(1);
      const b = arm.underRail[0]!;
      const over = sampleTrack(network.track, 1).filter((p) => inPolygon(p, cut[0]!) && Math.hypot(p.x - b.x, p.z - b.z) < 400 && Math.min(...arm.path.map((q) => Math.hypot(p.x - q.x, p.z - q.z))) < 15);
      expect(over.length).toBeGreaterThan(20);
      for (const p of over) {
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        expect(Math.abs(dx * Math.cos(b.angle) + dz * Math.sin(b.angle))).toBeLessThan(b.length / 2);
        expect(Math.abs(-dx * Math.sin(b.angle) + dz * Math.cos(b.angle))).toBeLessThan(b.width / 2);
      }
    }
  });

  it('is cut with its arm as one outline, crossing neither itself nor the docks', () => {
    const cross = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) => {
      const o = (p: Vec2, q: Vec2, r: Vec2) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    for (const { seed, network, plan } of arms) {
      const [cut] = canalCuts([plan.canal, plan.arm!]);
      const edges = (w: Vec2[]) => w.map((p, i) => [p, w[(i + 1) % w.length]!] as const);
      const own = edges(cut!);
      let crossings = 0;
      for (let i = 0; i < own.length; i++) for (let j = i + 2; j < own.length; j++) if (cross(...own[i]!, ...own[j]!)) crossings++;
      const near = network.docks.water.some((p) => inPolygon(p, cut!));
      for (const a of own) for (const b of edges(network.docks.water)) if (cross(...a, ...b)) crossings++;
      expect([crossings, near], `${seed}`).toEqual([0, false]);
      // The whole arm's in it, and so is what's afloat there.
      for (const p of plan.arm!.path.slice(0, -1)) expect(inPolygon(p, cut!), `${seed}`).toBe(true);
      for (const p of plan.arm!.boats) expect(inPolygon(p, cut!), `${seed}`).toBe(true);
    }
    expect(arms.reduce((n, a) => n + a.plan.arm!.boats.length, 0)).toBeGreaterThan(arms.length);
  });
});
