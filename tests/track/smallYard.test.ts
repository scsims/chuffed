import { describe, expect, it } from 'vitest';
import { buildSmallYard, YARD_ROAD_SPACING, type PointsSetting, type Track } from '../../src/sim';

const segNamed = (t: Track, name: string) => {
  const s = t.segments.find((x) => x.name === name);
  if (!s) throw new Error(`no segment ${name}`);
  return s;
};

describe('small yard', () => {
  it('is geometrically continuous', () => {
    expect(buildSmallYard().track.checkConnections()).toEqual([]);
  });

  const routes: Array<[string, Record<string, PointsSetting>]> = [
    ['Road 1', { P1: 'normal', P2: 'normal', P3: 'normal' }],
    ['Road 2', { P1: 'normal', P2: 'normal', P3: 'reverse' }],
    ['Road 3', { P1: 'normal', P2: 'reverse' }],
    ['Road 4', { P1: 'reverse' }],
  ];

  it.each(routes)('runs from the headshunt to the buffers of %s', (road, settings) => {
    const { track } = buildSmallYard();
    for (const [id, setting] of Object.entries(settings)) track.setPoints(id, setting);
    const head = segNamed(track, 'Headshunt');
    const r = track.move({ seg: head.id, s: 50, dir: 1 }, 2000);
    expect(r.blocked).toBe(true);
    expect(track.segment(r.position.seg).name).toBe(road);
    expect(r.events.some((e) => e.type === 'points-run-through')).toBe(false);
  });

  describe("with a works's private siding", () => {
    it('is geometrically continuous', () => {
      expect(buildSmallYard({ works: true }).track.checkConnections()).toEqual([]);
    });

    it('runs from the headshunt into the siding by P4, and on to Road 4 past it', () => {
      for (const [p4, road] of [['reverse', 'Works siding'], ['normal', 'Road 4']] as const) {
        const { track, works } = buildSmallYard({ works: true });
        track.setPoints('P1', 'reverse');
        track.setPoints(works!.points, p4);
        const r = track.move({ seg: segNamed(track, 'Headshunt').id, s: 50, dir: 1 }, 2000);
        expect(r.blocked).toBe(true);
        expect(track.segment(r.position.seg).name).toBe(road);
        expect(r.events.some((e) => e.type === 'points-run-through')).toBe(false);
      }
    });

    it('lays the siding beyond the cart road, parallel to the roads', () => {
      const { track, works } = buildSmallYard({ works: true });
      const end = track.endPoseOutward({ seg: works!.siding, end: 'B' });
      expect(end.x).toBeCloseTo(300);
      // Road 4 at z = -13.5 in this frame; the siding 13.5 m beyond, past the cart road.
      expect(end.z).toBeCloseTo(-27);
      expect(Math.cos(end.heading)).toBeCloseTo(1);
      expect(track.segment(works!.siding).length).toBeGreaterThan(100);
    });
  });

  it('lays the roads parallel, evenly spaced, ending together', () => {
    const { track, roads } = buildSmallYard();
    roads.forEach((road, i) => {
      const seg = segNamed(track, road);
      const end = track.endPoseOutward({ seg: seg.id, end: 'B' });
      expect(end.x).toBeCloseTo(260);
      // North of the main (which is at z = 13.5), on the left of eastbound trains.
      expect(end.z).toBeCloseTo(-i * YARD_ROAD_SPACING);
      expect(Math.cos(end.heading)).toBeCloseTo(1);
    });
  });

  it('lets an arriving train trail into the headshunt via P0', () => {
    const { track } = buildSmallYard();
    track.setPoints('P0', 'reverse');
    const run = segNamed(track, 'Yard exit');
    const r = track.move({ seg: run.id, s: 10, dir: -1 }, 2000);
    expect(track.segment(r.position.seg).name).toBe('Headshunt');
    expect(r.position.s).toBe(0);
    expect(r.events).toContainEqual({ type: 'points-trailing', points: 'P0', leg: 'reverse' });
  });
});
