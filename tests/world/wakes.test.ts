import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/sim';
import { Air, dateFrom, dayTimetable, generateNetwork, generateTowns, isCoast, playerDuties, regionOf, sampleTrack, SIGHT } from '../../src/world';

describe.each([1934, 7, 42])('a line from the mills to the sea (seed %i)', (seed) => {
  const n = generateNetwork(seed, 'wakes');
  const mills = n.towns.at(-1)!;

  it('has a resort at one end, a port on the way and a mill town at the other', () => {
    expect(n.towns.map((t) => t.kind)).toEqual(['resort', 'port', 'mill']);
    expect(n.length).toBeGreaterThan(34_000);
    // Coal for the mills.
    expect(n.minerals.at(-1)!.kind).toBe('colliery');
    // A fish quay's siding goes as near the edge as a ship's side needs, and no nearer than a van's clear of; the rest keeps well back.
    const quays = new Set((n.fishQuays ?? []).flatMap((q) => [...q.line, ...Object.values(q.roads), q.headshunt, ...(q.curves ?? [])]));
    const nearest = (quay: boolean) => Math.min(...sampleTrack({ segments: n.track.segments.filter((s) => quays.has(s.id) === quay) } as unknown as Track).map((p) => n.shore!.from(p.x, p.z)));
    expect(nearest(false)).toBeGreaterThan(7);
    if (quays.size) expect(nearest(true)).toBeGreaterThan(3.5);
  });

  it('runs along the sea, and leaves it for good before the mills', () => {
    const along = n.shore!.points.filter((p) => p.c >= 0 && p.c <= n.length);
    expect(along.filter((p) => p.kind === 'wall').length * 10).toBeGreaterThan(3000);
    for (const p of along.filter((p) => p.c > mills.c0)) {
      expect(p.off).toBeGreaterThan(3000);
      expect(p.kind).toBe('open');
    }
    expect(n.shore!.fronts.map((f) => f.kind)).toEqual(['resort', 'port']);
    // Hills on both sides of it, once the sea's behind.
    const c = mills.c0 - 2500;
    const p = n.centreline.find((q) => q.chainage >= c)!;
    const side = (t: number) => n.terrain.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t);
    expect(side(900)).toBeGreaterThan(10);
    expect(side(-900)).toBeGreaterThan(10);
  });

  it('builds the mill town of brick, in its own smoke', () => {
    const city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
    const x0 = n.centreline.find((q) => q.chainage >= mills.c0)!.x;
    const there = city.buildings.filter((b) => b.x > x0);
    expect(there.filter((b) => b.kind === 'mill').length).toBeGreaterThan(3);
    expect(there.filter((b) => b.kind === 'cottage').length).toBeLessThan(there.length * 0.1);
    const air = new Air(n);
    const at = n.centreline.find((q) => q.chainage >= mills.c0 + 1500)!;
    expect(air.at(at).sight).toBe(SIGHT.town);
    expect(air.at(n.centreline.find((q) => q.chainage >= 12_000)!).sight).toBeGreaterThan(SIGHT.resort);
  }, 60_000);

  it("offers the whole day's excursion, from the town's furthest station and back to it", () => {
    const day = dayTimetable(n, { date: dateFrom('1934-08-04')! });
    const duty = playerDuties(n, day).find((d) => d.id.startsWith('EX'))!;
    const calls = duty.train!.calls;
    const inTown = n.places.filter((p) => p.kind === 'station' && !p.branch && p.chainage >= mills.c0).sort((a, b) => b.chainage - a.chainage).map((p) => p.id);
    const stops = calls.filter((c) => c.pass === undefined).map((c) => c.place);
    expect(stops).toEqual([...inTown, n.places.find((p) => p.kind === 'terminus' && !p.branch)!.id, ...[...inTown].reverse()]);
    expect(duty.summary).toMatch(/over the hills and along the sea/);
    expect(duty.summary).not.toMatch(/another crew|undefined|NaN/);
  });
});

it("doesn't change which region a seed chooses for itself", () => {
  expect(isCoast('wakes')).toBe(true);
  for (let seed = 0; seed < 400; seed++) expect(['mill', 'coast']).toContain(regionOf(seed));
});
