import { describe, expect, it } from 'vitest';
import { adhesion, OPEN_WAGON_12T, Railway, startAt, Track } from '../../src/sim';

/** How far a wagon let go at `speed` along a level line to the east has got, and how fast it's going, a minute later. */
function roll(speed: number, wind: { x: number; z: number } | null) {
  const track = new Track();
  startAt(track, 0, 0).straight(3000);
  const railway = new Railway(track);
  const v = railway.addVehicle(OPEN_WAGON_12T, { seg: track.segments[0]!.id, s: 1500, dir: 1 });
  v.velocity = speed;
  if (wind) railway.windAt = () => wind;
  for (let t = 0; t < 60; t += 1 / 30) railway.step(1 / 30);
  return v;
}

describe('the wind on a train', () => {
  it('holds it back from ahead and from the side, and helps a little from behind', () => {
    const still = roll(10, null).velocity;
    expect(roll(10, { x: 0, z: 0 }).velocity).toBeCloseTo(still, 6);
    expect(roll(10, { x: -15, z: 0 }).velocity).toBeLessThan(still - 0.2);
    expect(roll(10, { x: 0, z: 15 }).velocity).toBeLessThan(still - 0.1);
    expect(roll(10, { x: 15, z: 0 }).velocity).toBeGreaterThan(still);
    // The same going the other way.
    expect(roll(-10, { x: 15, z: 0 }).velocity).toBeCloseTo(-roll(10, { x: -15, z: 0 }).velocity, 6);
  });

  it('never blows a standing wagon away, or drives a rolling one on', () => {
    expect(roll(0, { x: 25, z: 0 }).velocity).toBe(0);
    expect(roll(3, { x: 25, z: 0 }).velocity).toBeLessThan(3);
  });
});

describe('leaves on the rail', () => {
  it('are the worst of all, and only where they lie', () => {
    for (const c of ['dry', 'wet', 'damp', 'frost', 'snow'] as const) expect(adhesion(5, 'leaves')).toBeLessThan(adhesion(5, c));
    const track = new Track();
    startAt(track, 0, 0).straight(500);
    const railway = new Railway(track);
    const v = railway.addVehicle(OPEN_WAGON_12T, { seg: track.segments[0]!.id, s: 100, dir: 1 });
    railway.leavesOn = ({ s }) => s > 200;
    expect(railway.railUnder(v)).toBe('dry');
    v.position = { ...v.position, s: 300 };
    expect(railway.railUnder(v)).toBe('leaves');
    // A downpour washes them off; frost and snow lie on them.
    railway.railCondition = 'wet';
    expect(railway.railUnder(v)).toBe('wet');
  });
});
