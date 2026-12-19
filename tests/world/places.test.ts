import { describe, expect, it } from 'vitest';
import { generateNetwork, roadOf, SHORT_OF_BUFFERS } from '../../src/world';

const SEEDS = [1930, 1, 42, 1066];

describe('places on the network', () => {
  it.each(SEEDS)('lists the terminus, shed, stations, yards, junctions and docks, west to east, each once (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const kinds = n.places.filter((p) => !p.branch).map((p) => p.kind);
    expect(kinds.filter((k) => k === 'terminus')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'shed')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'station')).toHaveLength(n.stations.length);
    expect(kinds.filter((k) => k === 'yard')).toHaveLength(n.yards.length);
    expect(n.places.filter((p) => p.branch && p.kind === 'yard').map((p) => p.name)).toEqual(n.branches.map((b) => `${b.yard.name} Sidings`));
    expect(kinds.filter((k) => k === 'docks')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'junction')).toHaveLength(n.junctions.filter((j) => !j.branch).length + n.minerals.length);
    // Each branch has its terminus, each mineral branch its works.
    expect(n.places.filter((p) => p.branch && p.kind === 'terminus').map((p) => p.branch)).toEqual(n.branches.map((b) => b.name));
    expect(n.places.filter((p) => p.branch && p.kind === 'works').map((p) => p.branch)).toEqual(n.minerals.map((m) => m.name));
    expect(new Set(n.places.map((p) => p.id)).size).toBe(n.places.length);
    const chainages = n.places.map((p) => p.chainage);
    expect(chainages).toEqual([...chainages].sort((a, b) => a - b));
    expect(n.places[0]!.kind).toBe('terminus');
  });

  it.each(SEEDS)('puts each platform mark on its running line (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    for (const p of n.places.filter((x) => x.kind === 'station' || x.kind === 'terminus')) {
      for (const line of ['Down', 'Up'] as const) {
        const at = roadOf(p, `${line} platform`).at;
        // The branch terminus's Platform 1 takes arrivals off the branch Down, Platform 2 sends them off up the branch.
        // (The stations on its way have theirs on the branch's own lines.)
        expect(n.track.segment(at.seg).name).toBe(!p.branch ? `${line} main` : p.kind === 'terminus' ? `Platform ${line === 'Down' ? 1 : 2}` : `Branch ${line}`);
      }
    }
    // A goods calls at a yard on the main, alongside it; or on the branch's lines, at the branch's.
    for (const p of n.places.filter((x) => x.kind === 'yard')) {
      for (const line of ['Down', 'Up'] as const) expect(n.track.segment(roadOf(p, `${line} main`).at.seg).name).toBe(p.branch ? `Branch ${line}` : `${line} main`);
    }
  });

  it.each(SEEDS)('stands trains on dead-end roads just short of the buffer stops, facing them (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    // (A works's Roads 1 and 2 are its run-round loop.)
    const loop = (p: (typeof n.places)[number], name: string) => p.kind === 'works' && /^Road [12]$/.test(name);
    const deadEnds = n.places.filter((p) => p.kind !== 'junction').flatMap((p) => p.roads.filter((r) => !/(platform|main)$/.test(r.name) && !loop(p, r.name)).map((r) => ({ p, r })));
    expect(deadEnds.length).toBeGreaterThan(10);
    for (const { p, r } of deadEnds) {
      const run = n.track.move(r.at, 100);
      expect(run.blocked, `${p.name} ${r.name}`).toBe(true);
      expect(run.moved).toBeCloseTo(SHORT_OF_BUFFERS, 6);
    }
  });
});
