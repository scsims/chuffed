import { describe, expect, it } from 'vitest';
import { startAt, Track, type SegmentGeometry, type TrackPosition } from '../../src/sim';

const straight = (x: number, length: number, heading = 0): SegmentGeometry => ({
  start: { x, y: 0, z: 0, heading },
  shape: { kind: 'straight', length },
  grade: 0,
});

/** Two 100 m straights end to end: seg 0 from x=0, seg 1 from x=100. */
function twoStraights() {
  const t = new Track();
  const a = t.addSegment(straight(0, 100));
  const b = t.addSegment(straight(100, 100));
  t.connect({ seg: a, end: 'B' }, { seg: b, end: 'A' });
  return { t, a, b };
}

describe('Track.move', () => {
  it('moves within a segment', () => {
    const { t, a } = twoStraights();
    const r = t.move({ seg: a, s: 10, dir: 1 }, 25);
    expect(r.position).toEqual({ seg: a, s: 35, dir: 1 });
    expect(r.moved).toBe(25);
    expect(r.blocked).toBe(false);
  });

  it('crosses a rail joint', () => {
    const { t, b } = twoStraights();
    const r = t.move({ seg: 0, s: 90, dir: 1 }, 30);
    expect(r.position.seg).toBe(b);
    expect(r.position.s).toBeCloseTo(20);
    expect(t.poseAt(r.position).x).toBeCloseTo(120);
  });

  it('moves backwards with a negative distance, keeping its facing', () => {
    const { t, a } = twoStraights();
    const r = t.move({ seg: 1, s: 10, dir: 1 }, -30);
    expect(r.position).toEqual({ seg: a, s: 80, dir: 1 });
    expect(r.moved).toBe(-30);
  });

  it('stops at the end of the line and reports how far it got', () => {
    const { t } = twoStraights();
    const r = t.move({ seg: 1, s: 90, dir: 1 }, 50);
    expect(r.blocked).toBe(true);
    expect(r.moved).toBeCloseTo(10);
    expect(r.position.s).toBe(100);
    expect(r.events).toContainEqual({ type: 'end-of-line', at: { seg: 1, end: 'B' } });
  });

  it('keeps a vehicle the right way round across a B-to-B joint', () => {
    // Seg 1 is laid backwards: it starts at x=200 heading west (-x).
    const t = new Track();
    const a = t.addSegment(straight(0, 100));
    const b = t.addSegment(straight(200, 100, Math.PI));
    t.connect({ seg: a, end: 'B' }, { seg: b, end: 'B' });
    expect(t.checkConnections()).toEqual([]);

    const start: TrackPosition = { seg: a, s: 90, dir: 1 };
    const r = t.move(start, 30);
    // Now 20 m into seg b from its B end, facing towards its A end.
    expect(r.position.seg).toBe(b);
    expect(r.position.s).toBeCloseTo(80);
    expect(r.position.dir).toBe(-1);
    const pose = t.poseAt(r.position);
    expect(pose.x).toBeCloseTo(120);
    expect(Math.cos(pose.heading)).toBeCloseTo(1); // still facing east

    // And back again exactly.
    const back = t.move(r.position, -30);
    expect(back.position.seg).toBe(a);
    expect(back.position.s).toBeCloseTo(90);
    expect(back.position.dir).toBe(1);
  });

  it('refuses to connect an end twice', () => {
    const { t } = twoStraights();
    expect(() => t.connect({ seg: 0, end: 'B' }, { seg: 1, end: 'B' })).toThrow(/already connected/);
  });
});

describe('points', () => {
  function turnout() {
    const t = new Track();
    const lead = startAt(t, 0, 0).straight(50);
    const { normal, reverse } = lead.points('P1', { hand: 'right', radius: 150, length: 15 });
    normal.straight(50, { name: 'main' });
    reverse.straight(50, { name: 'branch' });
    const named = (n: string) => t.segments.find((s) => s.name === n)!.id;
    return { t, main: named('main'), branch: named('branch') };
  }

  it('lays continuous geometry', () => {
    expect(turnout().t.checkConnections()).toEqual([]);
  });

  it('sends a facing movement along the leg it is set for', () => {
    const { t, main, branch } = turnout();
    const start: TrackPosition = { seg: 0, s: 40, dir: 1 };

    let r = t.move(start, 40);
    expect(r.position.seg).toBe(main);
    expect(r.events).toContainEqual({ type: 'points-facing', points: 'P1', leg: 'normal' });

    t.setPoints('P1', 'reverse');
    r = t.move(start, 40);
    expect(r.position.seg).toBe(branch);
    expect(t.poseAt(r.position).z).toBeGreaterThan(1); // turned right, to +z
  });

  it('trails through from either leg, reporting a run-through', () => {
    const { t, branch } = turnout();
    // On the branch, facing back towards the points.
    const r = t.move({ seg: branch, s: 10, dir: -1 }, 40);
    expect(r.position.seg).toBe(0);
    expect(r.events).toContainEqual({ type: 'points-run-through', points: 'P1', leg: 'reverse' });

    t.setPoints('P1', 'reverse');
    const ok = t.move({ seg: branch, s: 10, dir: -1 }, 40);
    expect(ok.events).toContainEqual({ type: 'points-trailing', points: 'P1', leg: 'reverse' });
  });

  it('toggles', () => {
    const { t } = turnout();
    expect(t.togglePoints('P1')).toBe('reverse');
    expect(t.togglePoints('P1')).toBe('normal');
  });
});
