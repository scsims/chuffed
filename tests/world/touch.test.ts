import { describe, expect, it } from 'vitest';
import { driversSide, pipeVacuum, reversedBy, windowSeen } from '../../src/render/cabWindows';
import { BLACK_FIVE, CASTLE, HALL, JINTY, LARGE_PRAIRIE, MOGUL, PANNIER } from '../../src/sim';
import type { CabSpec } from '../../src/render/vehicleMesh';
import { clear } from '../../src/ui/markers';

describe('looking about by touch', () => {
  // The Jinty's.
  const c: CabSpec = {
    front: -1.65,
    back: -3.65,
    halfWidth: 1.3,
    floor: 1.34,
    eaves: 3.62,
    lookout: { z: 0.94, y: 3.2, pane: { half: 0.15, sill: 2.94, outer: 3.48, inner: 3.48, corner: 0.1 } },
    rise: 0.2,
    opening: { x0: 0.28, x1: 1.6, y0: 2.38, y1: 3.36 },
    backSheet: 2.9,
  };
  const eye = { x: c.front - 1.45, y: c.lookout.y, z: -c.lookout.z };
  const towards = (x: number, y: number, z: number) => windowSeen(c, eye, { x: x - eye.x, y: y - eye.y, z: z - eye.z });

  it('finds the window that was tapped', () => {
    expect(towards(c.front, c.lookout.y, -c.lookout.z)).toEqual({ at: 'lookout', side: -1 });
    expect(towards(c.front, c.lookout.y, c.lookout.z)).toEqual({ at: 'lookout', side: 1 });
    expect(towards(c.back + 1, 2.9, -c.halfWidth)).toEqual({ at: 'side', side: -1 });
    expect(towards(c.back + 1, 2.9, c.halfWidth)).toEqual({ at: 'side', side: 1 });
  });

  it('finds none in the backhead, the roof or the side below the opening', () => {
    expect(towards(c.front, 2.4, 0)).toBeNull();
    expect(windowSeen(c, eye, { x: 0, y: 1, z: 0 })).toBeNull();
    expect(towards(c.back + 1, 1.6, c.halfWidth)).toBeNull();
  });

  it('drives from the left, and on the Great Western from the right, its smaller engines with a lever to reverse', () => {
    expect([JINTY, BLACK_FIVE].map(driversSide)).toEqual([-1, -1]);
    expect([PANNIER, LARGE_PRAIRIE, MOGUL, HALL, CASTLE].map(driversSide)).toEqual([1, 1, 1, 1, 1]);
    expect([JINTY, PANNIER, LARGE_PRAIRIE, MOGUL, HALL, CASTLE].map(reversedBy)).toEqual(['screw', 'lever', 'lever', 'lever', 'screw', 'screw']);
  });

  it('has 25 inches of vacuum with the brakes off, and none with them hard on', () => {
    expect([0, 0.5, 1, 1.2, -0.1].map(pipeVacuum)).toEqual([25, 12.5, 0, 0, 25]);
  });

  it('never lays one icon on another, and keeps the first', () => {
    expect(clear([{ x: 0, y: 0 }, { x: 10, y: 0 }, null, { x: 50, y: 0 }], 42)).toEqual([true, false, false, true]);
  });
});
