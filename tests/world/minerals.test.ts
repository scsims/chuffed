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
  it.each([1930, 42, 7, 1])('lays two or three, each to a different kind of works, off the open country (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    expect(n.minerals.length).toBeGreaterThanOrEqual(2);
    expect(n.minerals.length).toBeLessThanOrEqual(3);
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
