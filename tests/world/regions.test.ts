import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { aboutNetwork, dayTimetable, generateNetwork, generateTowns, linesOf, playerDuties, REGION_KINDS, regionNamed, regionOf, REGIONS, sampleTrack, type Network, type Region } from '../../src/world';

/** A railway's layout, to the centimetre: its track, its stations and works, and where everything can be booked to. */
const layout = (n: Network) => {
  const cm = (x: number) => String(Math.round(x * 100) + 0);
  const h = createHash('sha1');
  for (const s of n.track.segments) {
    const ends = [0, s.length].map((at) => n.track.poseAt({ seg: s.id, s: at, dir: 1 }));
    h.update(`${s.name}:${[...ends.flatMap((p) => [p.x, p.y, p.z]), s.length].map(cm).join()};`);
  }
  for (const p of n.places) h.update(`${p.id}:${p.name}:${p.kind}:${cm(p.chainage)};`);
  for (const t of n.towns) h.update(`${t.name}:${t.kind}:${cm(t.c0)}:${cm(t.c1)};`);
  return h.digest('hex').slice(0, 12);
};

describe('the regions', () => {
  // The mill region's seeds go on giving the railways they always have. Don't change these: draw anything new from a stream of its own.
  it.each([
    [1930, '963ce88db5c2'],
    [42, 'b966472d43cd'],
    [3, '05fdb6e65d90'],
    // (The two with a fishing harbour have had a siding down to its quay put in since, and nothing of theirs moved.)
    [1924, 'ee67dfa6fc6d'],
    [4, '2ab04637c7fa'],
  ])('lays the mill region as it always has been (seed %i)', (seed, was) => {
    expect(layout(generateNetwork(seed))).toBe(was);
    expect(generateNetwork(seed, 'mill').region).toBe('mill');
  }, 60_000);

  it('gives a seed the same region every time, and knows one by its name', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(regionOf(seed)).toBe(regionOf(seed));
      expect(REGION_KINDS).toContain(regionOf(seed));
    }
    expect(regionNamed('mill')).toBe('mill');
    expect(regionNamed('moon')).toBeNull();
    expect(regionNamed(null)).toBeNull();
  });

  it.each([42, 3, 7])('can lay a line with no docks, and work a day and a set of turns on it (seed %i)', (seed) => {
    const inland: Region = { ...REGIONS.mill, features: (rng) => REGIONS.mill.features(rng).filter((f) => f !== 'docks') };
    const n = generateNetwork(seed, inland);
    expect(n.docks).toBeUndefined();
    expect(n.bridges).toEqual([]);
    expect(n.places.some((p) => p.kind === 'docks')).toBe(false);
    expect(n.track.segments.some((s) => /(north|south) quay|dock/i.test(s.name ?? ''))).toBe(false);
    const day = dayTimetable(n);
    expect(day.filter((t) => t.kind === 'goods').length).toBeGreaterThan(8);
    expect(day.filter((t) => t.kind !== 'goods' && t.kind !== 'mineral').length).toBeGreaterThan(20);
    const turns = playerDuties(n, day);
    expect(turns.length).toBeGreaterThan(10);
    expect(turns.some((d) => d.docks || /docks/i.test(d.title + d.summary))).toBe(false);
    expect(aboutNetwork(n).join()).not.toMatch(/docks/);
    expect(linesOf(n).length).toBeGreaterThan(1);
    const city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
    expect(city.buildings.length).toBeGreaterThan(1000);
  }, 120_000);
});
