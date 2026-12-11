import { describe, expect, it } from 'vitest';
import { generateNetwork, passengerRoutes, roadOf, SHORT_OF_BUFFERS } from '../../src/world';

const SEEDS = [1930, 1, 42, 1066];

describe('places on the network', () => {
  it.each(SEEDS)('lists the terminus, shed, stations, yards and docks, west to east, each once (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const kinds = n.places.map((p) => p.kind);
    expect(kinds.filter((k) => k === 'terminus')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'shed')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'station')).toHaveLength(n.stations.length);
    expect(kinds.filter((k) => k === 'yard')).toHaveLength(n.yards.length);
    expect(kinds.filter((k) => k === 'docks')).toHaveLength(1);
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
        expect(n.track.segment(at.seg).name).toBe(`${line} main`);
      }
    }
  });

  it.each(SEEDS)('stands trains on dead-end roads just short of the buffer stops, facing them (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const deadEnds = n.places.flatMap((p) => p.roads.filter((r) => !/platform$/.test(r.name)).map((r) => ({ p, r })));
    expect(deadEnds.length).toBeGreaterThan(10);
    for (const { p, r } of deadEnds) {
      const run = n.track.move(r.at, 100);
      expect(run.blocked, `${p.name} ${r.name}`).toBe(true);
      expect(run.moved).toBeCloseTo(SHORT_OF_BUFFERS, 6);
    }
  });

  it('builds the stopping service on the places', () => {
    const n = generateNetwork(1930);
    const [down, up] = passengerRoutes(n);
    expect(down!.stops.map((s) => s.name)).toEqual(n.places.filter((p) => p.kind === 'station').map((p) => p.name));
    expect(up!.stops.at(-1)!.name).toBe(n.terminus.name);
    expect(up!.stops.at(-1)!.at).toEqual(n.terminus.stop);
  });
});
