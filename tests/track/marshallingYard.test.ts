import { describe, expect, it } from 'vitest';
import { buildSmallYard, ENGINE_SIDING, MARSHALLING_YARD, YARD_ROAD_SPACING, type Track } from '../../src/sim';

const segNamed = (t: Track, name: string) => {
  const s = t.segments.find((x) => x.name === name);
  if (!s) throw new Error(`no segment ${name}`);
  return s;
};

describe('marshalling yard', () => {
  const yard = buildSmallYard({ size: MARSHALLING_YARD });

  it('is geometrically continuous', () => {
    expect(yard.track.checkConnections()).toEqual([]);
  });

  it('has its fan of roads off a ladder, and a long shunting neck', () => {
    expect(yard.roads).toHaveLength(MARSHALLING_YARD.roads);
    expect(yard.roadSegments).toHaveLength(MARSHALLING_YARD.roads);
    expect(yard.ladder).toEqual(['P0', ...Array.from({ length: MARSHALLING_YARD.roads - 1 }, (_, i) => `L${i + 1}`)]);
    expect(segNamed(yard.track, 'Shunting neck').length).toBeCloseTo(MARSHALLING_YARD.neck);
  });

  it('runs from the neck to the buffers of every road, each long enough for a whole goods', () => {
    const { track } = yard;
    const ladder = yard.ladder.slice(1);
    for (let n = 1; n <= MARSHALLING_YARD.roads; n++) {
      // Road n: its own turnout reversed, the rest normal (Road 1 is straight on through them all).
      ladder.forEach((id, i) => track.setPoints(id, i === MARSHALLING_YARD.roads - n ? 'reverse' : 'normal'));
      const r = track.move({ seg: segNamed(track, 'Shunting neck').id, s: 50, dir: 1 }, 3000);
      expect(r.blocked, `Road ${n}`).toBe(true);
      const road = track.segment(r.position.seg);
      expect(road.name).toBe(`Road ${n}`);
      expect(r.events.some((e) => e.type === 'points-run-through')).toBe(false);
      // Parallel, at its place across the yard, and long enough for a goods of 40 wagons and its engine.
      expect(road.length, `Road ${n}`).toBeGreaterThan(320);
      const end = track.poseAt(r.position);
      expect(end.z, `Road ${n}`).toBeCloseTo(-(n - 1) * YARD_ROAD_SPACING, 3);
    }
  });

  it('has an engine siding off the yard exit, between it and the ladder, for the train engines', () => {
    const { track } = yard;
    const siding = yard.engineSiding!;
    expect(siding.points).toBe('E1');
    // From the neck out over P0 on to the exit, and over E1 into the siding, up to its buffers.
    track.setPoints('P0', 'reverse');
    track.setPoints('E1', 'reverse');
    const r = track.move({ seg: segNamed(track, 'Shunting neck').id, s: 50, dir: 1 }, 3000);
    expect(r.blocked).toBe(true);
    expect(r.position.seg).toBe(siding.siding);
    expect(r.events.some((e) => e.type === 'points-run-through')).toBe(false);
    // Parallel, halfway between the exit and Road 1, and room for several engines.
    const end = track.poseAt(r.position);
    expect(end.z).toBeCloseTo(-ENGINE_SIDING.z, 3);
    expect(track.segment(siding.siding).length).toBeGreaterThan(150);
    // The exit runs on past E1 to the main as before.
    track.setPoints('E1', 'normal');
    expect(track.segment(track.move({ seg: segNamed(track, 'Shunting neck').id, s: 50, dir: 1 }, 500).position.seg).name).toBe('Yard exit');
  });
});
