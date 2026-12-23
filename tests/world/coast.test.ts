import { beforeAll, describe, expect, it } from 'vitest';
import type { Track } from '../../src/sim';
import { aboutNetwork, dayTimetable, generateNetwork, generateTowns, playerDuties, sampleTrack, SEA_WALL_OFF, signedDistance, type Network, type Shore } from '../../src/world';

describe.each([1930, 42, 3, 7])('a line along the coast (seed %i)', (seed) => {
  let n: Network;
  let shore: Shore;
  beforeAll(() => {
    n = generateNetwork(seed, 'coast');
    shore = n.shore!;
  }, 60_000);

  it('keeps the whole railway on dry land', () => {
    // A fish quay's siding goes as near the edge as a ship's side needs, and no nearer than a van's clear of; the rest keeps well back.
    const quays = new Set((n.fishQuays ?? []).flatMap((q) => [...q.line, ...Object.values(q.roads), q.headshunt, ...(q.curves ?? [])]));
    const nearest = (quay: boolean) => Math.min(...sampleTrack({ segments: n.track.segments.filter((s) => quays.has(s.id) === quay) } as unknown as Track).map((p) => shore.from(p.x, p.z)));
    expect(nearest(false)).toBeGreaterThan(7);
    if (quays.size) expect(nearest(true)).toBeGreaterThan(3.5);
    for (const p of n.reserved) {
      const from = shore.from(p.x, p.z);
      expect(from).toBeGreaterThan(0);
      // Only the towns' promenades and quays, kept clear too, come right to the edge.
      if (from <= 3) expect(shore.fronts.some((f) => f.wall.some((w) => Math.hypot(w.x - p.x, w.z - p.z) < 12))).toBe(true);
    }
    expect(n.docks).toBeUndefined();
    expect(n.river).toBeUndefined();
  });

  it('runs on the sea wall for a good way, and well back from the sea in the towns', () => {
    const along = shore.points.filter((p) => p.c >= 0 && p.c <= n.length);
    const wall = along.filter((p) => p.kind === 'wall');
    expect(wall.length * 10).toBeGreaterThan(3000);
    for (const p of wall) expect(p.off).toBeGreaterThanOrEqual(SEA_WALL_OFF - 0.01);
    for (const s of n.stations) expect(shore.from(s.path[0]!.x, s.path[0]!.z)).toBeGreaterThan(150);
  });

  it('goes through headlands that end in cliffs', () => {
    expect(n.terrain.tunnels.length).toBeGreaterThanOrEqual(2);
    const cliff = Math.max(...shore.points.filter((p) => p.c > 0 && p.c < n.length).map((p) => n.terrain.heightAt(p.x, p.z - 3)));
    expect(cliff).toBeGreaterThan(15);
    // Nothing stands out of the sea.
    for (const p of shore.points) if (p.c > 0 && p.c < n.length) expect(n.terrain.heightAt(p.x, p.z + 5)).toBe(0);
  });

  it('knows how far anywhere is from the sea', () => {
    const { outline } = shore;
    const along = shore.points.filter((p) => p.c > 0 && p.c < n.length);
    for (let i = 0; i < 200; i++) {
      const p = along[(i * 37) % along.length]!;
      const at = { x: p.x + 3, z: p.z + ((i * 53) % 500) - 250 };
      expect(shore.from(at.x, at.z)).toBeCloseTo(signedDistance(at, outline), 3);
    }
  });

  it('has a full day of trains, turns to work, and towns that stay out of the sea', () => {
    const day = dayTimetable(n);
    expect(day.length).toBeGreaterThan(30);
    expect(playerDuties(n, day).length).toBeGreaterThan(8);
    expect(aboutNetwork(n).join()).not.toMatch(/docks/);
    const city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
    expect(city.buildings.length).toBeGreaterThan(300);
    for (const b of city.buildings) expect(shore.from(b.x, b.z)).toBeGreaterThan(0);
  }, 120_000);
});
