import { describe, expect, it } from 'vitest';
import { ExhaustBeats } from '../../src/render/exhaustBeats';
import { JINTY, ROYAL_SCOT, Vehicle } from '../../src/sim';

describe('exhaust beats', () => {
  it.each([
    ['two cylinders, forward', JINTY, 1, 4],
    ['two cylinders, back', JINTY, -1, 4],
    ['three cylinders, forward', ROYAL_SCOT, 1, 6],
  ] as const)('fall evenly however unevenly the frames come (%s)', (_, spec, way, perTurn) => {
    const loco = new Vehicle(spec, { seg: 0, s: 0, dir: 1 });
    const beats = new ExhaustBeats();
    beats.update(loco, 0);
    const speed = 20;
    const every = (Math.PI * spec.wheelDiameter) / perTurn / speed;
    const times: number[] = [];
    let now = 0;
    for (let i = 0; i < 200; i++) {
      const dt = [0.016, 0.033, 0.021, 0.07][i % 4]!;
      now += dt;
      loco.wheelTravel += way * speed * dt;
      for (const b of beats.update(loco, dt)) times.push(now - b.ago * dt);
    }
    expect(times.length).toBeGreaterThan(50);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeCloseTo(every, 4);
  });
});
