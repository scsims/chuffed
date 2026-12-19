import { describe, expect, it } from 'vitest';
import { buildJunctionBox, junctionBoxRoutes, Railway, type TrackPosition } from '../../src/sim';
import { Countryside, generateNetwork, type Network } from '../../src/world';

/** Where a walk from `from` the way it faces ends up, and the names of the lines it runs over. */
function walkFrom(n: Network, from: TrackPosition, distance: number): { names: string[]; endOfLine: boolean; walked: number } {
  const names: string[] = [];
  const r = n.track.walk(from.seg, from.s, from.dir, distance, (span) => {
    const name = n.track.segment(span.seg).name ?? '';
    if (names.at(-1) !== name) names.push(name);
  });
  return { names, endOfLine: r.endOfLine !== null, walked: r.distance };
}

describe('mineral branches', () => {
  it.each([1930, 42, 7, 1])('lays two or three, and a steelworks if there\'s room, each to a different kind of works, off the open country (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    expect(n.minerals.length).toBeGreaterThanOrEqual(2);
    expect(n.minerals.filter((m) => m.kind !== 'steelworks').length).toBeLessThanOrEqual(3);
    expect(new Set(n.minerals.map((m) => m.kind)).size).toBe(n.minerals.length);
    for (const m of n.minerals) {
      expect(n.country.some(([a, b]) => m.chainage > a && m.chainage < b)).toBe(true);
      expect(n.places.some((p) => p.kind === 'works' && p.name === m.name && p.branch === m.name)).toBe(true);
      expect(n.places.some((p) => p.kind === 'junction' && p.name === m.junction)).toBe(true);
    }
    expect(n.track.checkConnections()).toEqual([]);
  });

  it.each([1930, 42, 7, 1])('runs out from the Down main to the works and back on to the Up main, as the box sets the road (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const railway = new Railway(n.track);
    for (const m of n.minerals) {
      const { box } = buildJunctionBox(railway, m.layout, m.junction, { branch: m.description });
      const set = (route: string) => {
        const r = junctionBoxRoutes({ branch: m.description, lead: true }).find((x) => x.name === route)!;
        for (const l of r.levers) expect(box.pull(l.lever, l.state)).toEqual({ ok: true });
      };
      const unset = (route: string) => {
        const r = junctionBoxRoutes({ branch: m.description, lead: true }).find((x) => x.name === route)!;
        for (const l of [...r.levers].reverse()) box.pull(l.lever, l.state === 'reverse' ? 'normal' : 'reverse');
      };
      // Out: from the Down home, over the facing points and the lead, along the single line, through the run-round loop's Road 1 to the works.
      set('Down main to the branch');
      const out = walkFrom(n, m.layout.sites.downHome, 6000);
      expect(out.endOfLine).toBe(true);
      expect(out.names).toContain(`${m.name} branch`);
      expect(out.names).toContain('Road 1');
      expect(out.names.at(-1)).toBe('Works siding 1');
      unset('Down main to the branch');
      // Back: from Road 1, off the single line over the lead's other way, across the diamond and on to the Up main, west.
      set('Branch to the Up main');
      const works = n.places.find((p) => p.name === m.name)!;
      const road1 = works.roads.find((r) => r.name === 'Road 1')!.at;
      const back = walkFrom(n, { ...road1, dir: (-road1.dir) as 1 | -1 }, 5000);
      expect(back.endOfLine).toBe(false);
      expect(back.names.at(-1)).toBe('Up main');
      expect(back.names).not.toContain('Down main');
      unset('Branch to the Up main');
    }
  });

  it('locks the lead with the routes over it: on to the branch only with it normal, off only with it reversed', () => {
    const n = generateNetwork(1930);
    const m = n.minerals[0]!;
    const { box } = buildJunctionBox(new Railway(n.track), m.layout, m.junction, { branch: m.description });
    expect(box.lever(10).points).toBe(m.layout.points.lead);
    box.pull(4, 'reverse');
    box.pull(10, 'reverse');
    expect(box.pull(3, 'reverse').ok).toBe(false);
    box.pull(10, 'normal');
    expect(box.pull(3, 'reverse').ok).toBe(true);
    // And the lead can't be moved under the route.
    expect(box.pull(10, 'reverse').ok).toBe(false);
    box.pull(3, 'normal');
    box.pull(4, 'normal');
    box.pull(5, 'reverse');
    expect(box.pull(6, 'reverse').ok).toBe(false);
    box.pull(10, 'reverse');
    expect(box.pull(6, 'reverse').ok).toBe(true);
  });

  it.each([1930, 42])('cuts the ground down along each branch and over its works, and keeps the fields off them (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const country = new Countryside(n.terrain, seed);
    for (const m of n.minerals) {
      for (const p of m.centreline) {
        expect(n.terrain.heightAt(p.x, p.z)).toBeLessThan(0.2);
        expect(country.farmland(p.x, p.z)).toBe(false);
      }
    }
  });
});

/** Each mineral branch's works's own buildings and structures: those within its reach. */
function worksOf(n: Network, m: Network['minerals'][number]) {
  const near = (p: { x: number; z: number }) => Math.hypot(p.x - m.works.x, p.z - m.works.z) < (m.kind === 'steelworks' ? 1400 : 900);
  return {
    buildings: n.buildings.filter(near),
    structures: n.industry.structures.filter(near),
    chimneys: n.industry.chimneys.filter(near),
    powerLines: n.industry.powerLines.filter((l) => near(l.pylons[0]!)),
  };
}

/** A point in a frame at (x, z) turned `angle`: along it and across it. */
function local(p: { x: number; z: number }, o: { x: number; z: number; angle: number }) {
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  return { u: dx * Math.cos(o.angle) + dz * Math.sin(o.angle), v: -dx * Math.sin(o.angle) + dz * Math.cos(o.angle) };
}

describe('the works at the end of the mineral branches', () => {
  const SEEDS = [1930, 42, 7];

  it('builds every kind of works across these seeds', () => {
    const kinds = new Set(SEEDS.flatMap((seed) => generateNetwork(seed).minerals.map((m) => m.kind)));
    expect([...kinds].sort()).toEqual(['brickworks', 'colliery', 'powerStation', 'quarry', 'steelworks']);
  });

  it.each(SEEDS)('gives each works what its kind needs (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    for (const m of n.minerals) {
      const w = worksOf(n, m);
      const count = (k: string) => w.structures.filter((s) => s.kind === k).length;
      expect(w.chimneys.length, m.name).toBeGreaterThan(0);
      if (m.kind === 'colliery') {
        expect(count('headframe')).toBe(2);
        expect(count('screens')).toBe(1);
        expect(w.structures.some((s) => s.kind === 'stockpile' && s.tone === 'spoil')).toBe(true);
      } else if (m.kind === 'powerStation') {
        expect(count('coolingTower')).toBe(2);
        expect(w.chimneys.length).toBe(2);
        expect(count('tippler')).toBe(1);
        expect(m.tippler).toBeDefined();
        expect(w.structures.some((s) => s.kind === 'stockpile' && s.tone === 'coal')).toBe(true);
        expect(w.powerLines).toHaveLength(1);
      } else if (m.kind === 'brickworks') {
        expect(w.buildings.some((b) => b.kind === 'kiln')).toBe(true);
        expect(count('bricks')).toBe(1);
      } else if (m.kind === 'steelworks') {
        expect(count('blastFurnace')).toBe(3);
        expect(count('meltingShop')).toBe(1);
      } else {
        expect(count('hopper')).toBe(1);
        expect(w.structures.some((s) => s.kind === 'stockpile' && s.tone === 'stone')).toBe(true);
      }
    }
  });

  it.each([...SEEDS, 3, 11, 30])('keeps the buildings and structures off the track, and sidings clear under what straddles them (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const rails = n.track.segments.flatMap((s) => {
      const k = Math.ceil(s.length / 2);
      return Array.from({ length: k + 1 }, (_, i) => n.track.poseAt({ seg: s.id, s: (s.length * i) / k, dir: 1 }));
    });
    // Out to the loading gauge's edge and a little beyond.
    const CLEAR = 2.4;
    for (const m of n.minerals) {
      const w = worksOf(n, m);
      const near = rails.filter((r) => Math.hypot(r.x - m.works.x, r.z - m.works.z) < 1600);
      for (const b of w.buildings) {
        for (const r of near) {
          const { u, v } = local(r, b);
          expect(Math.abs(u) < b.length / 2 + CLEAR && Math.abs(v) < b.depth / 2 + CLEAR, `${m.name}: a ${b.kind} on the track`).toBe(false);
        }
      }
      for (const s of w.structures) {
        for (const r of near) {
          const { u, v } = local(r, s);
          const what = `${m.name}: its ${s.kind} on the track`;
          if (s.kind === 'screens' || s.kind === 'hopper' || s.kind === 'washery' || s.kind === 'tippler' || s.kind === 'gantry' || s.kind === 'meltingShop') {
            if (Math.abs(u) > (s.length ?? 0) / 2 + 1) continue;
            // Under it, or clear of its legs.
            expect(Math.abs(Math.abs(v) - s.radius), what).toBeGreaterThan(CLEAR);
            expect(s.height).toBeGreaterThan(9);
          } else if (s.kind === 'conveyor') {
            const low = s.from ?? 1.2;
            const high = low + ((s.height - low) * Math.max(0, u)) / s.radius;
            if (u > -1 && u < s.radius + 1 && Math.abs(v) < 1.6 + CLEAR) expect(high, what).toBeGreaterThan(5);
          } else if (s.kind === 'stockpile' || s.kind === 'bricks' || s.kind === 'cokeOvens') {
            const half = Math.max(0, (s.length ?? 0) / 2 - (s.kind === 'stockpile' ? s.radius : 0));
            const d = Math.hypot(Math.max(0, Math.abs(u) - half), v);
            const reach = s.kind === 'stockpile' ? s.radius * 1.1 : Math.hypot(1, s.radius);
            expect(d, what).toBeGreaterThan(reach + CLEAR);
          } else if (s.kind !== 'locoShed' && s.kind !== 'coalStaithe' && s.kind !== 'waterTank') {
            // (An engine's shed and what's about it: see stabling.test.ts.)
            expect(Math.hypot(u, v), what).toBeGreaterThan(s.radius * (s.kind === 'headframe' ? 1.5 : 1.1) + CLEAR);
            if (s.kind === 'headframe') expect(Math.hypot(u + s.height * 0.55, v), what).toBeGreaterThan(2 * s.radius + CLEAR);
          }
        }
      }
      for (const c of w.chimneys) for (const r of near) expect(Math.hypot(r.x - c.x, r.z - c.z)).toBeGreaterThan(c.baseRadius + CLEAR);
    }
  });

  it.each(SEEDS)('stands each works on level ground, with no fields under it, a pit dug for clay and a face cut into a hill for stone (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const country = new Countryside(n.terrain, seed);
    for (const m of n.minerals) {
      const w = worksOf(n, m);
      for (const b of w.buildings) {
        expect(Math.abs(n.terrain.heightAt(b.x, b.z)), `${m.name}: its ${b.kind}`).toBeLessThan(0.5);
        expect(country.farmland(b.x, b.z)).toBe(false);
      }
      // How deep and high the ground goes about the works.
      let low = Infinity;
      let high = -Infinity;
      for (let x = -400; x <= 400; x += 10) {
        for (let z = -400; z <= 400; z += 10) {
          const h = n.terrain.heightAt(m.works.x + x, m.works.z + z);
          low = Math.min(low, h);
          high = Math.max(high, h);
        }
      }
      if (m.kind === 'brickworks') expect(low, m.name).toBeLessThan(-5);
      if (m.kind === 'quarry') expect(high, m.name).toBeGreaterThan(25);
    }
  });
});
