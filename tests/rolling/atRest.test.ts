import { describe, expect, it } from 'vitest';
import { JINTY, LONG_TON, OPEN_WAGON_12T, Railway, startAt, Track } from '../../src/sim';

/**
 * Wagons standing with nothing moving near them aren't worked out step by
 * step. Whatever disturbs one has to be noticed at once all the same.
 */
function yard(grade = 0) {
  const track = new Track();
  startAt(track, 0, 0).straight(1000, { grade });
  return new Railway(track);
}

const run = (railway: Railway, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) railway.step(1 / 60);
};

describe('a wagon at rest', () => {
  it('runs away when its brake is let off', () => {
    const railway = yard(1 / 60);
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    w.handBrakeOn = true;
    run(railway, 5);
    expect(w.velocity).toBe(0);
    w.handBrakeOn = false;
    run(railway, 5);
    expect(w.velocity).toBeLessThan(-0.3);
  });

  it('runs away when its load is too much for its brake', () => {
    const railway = yard(1 / 12);
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    w.handBrakeOn = true;
    const fresh = yard(1 / 12);
    const x = fresh.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    x.handBrakeOn = true;
    x.load = 12 * LONG_TON;
    run(railway, 5);
    w.load = 12 * LONG_TON;
    const [from, other] = [w.position.s, x.position.s];
    run(railway, 5);
    run(fresh, 5);
    expect(w.position.s - from).toBeCloseTo(x.position.s - other, 1);
  });

  it('is knocked on by another running into it', () => {
    const railway = yard();
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    const other = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 450, dir: 1 });
    run(railway, 5);
    other.velocity = 2;
    run(railway, 40);
    expect(w.position.s).toBeGreaterThan(502);
    expect(w.position.s - other.position.s).toBeGreaterThan(OPEN_WAGON_12T.lengthOverBuffers - 0.1);
  });

  it('feels one put down hard against it', () => {
    const railway = yard();
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    const other = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 300, dir: 1 });
    run(railway, 5);
    other.position = { seg: 0, s: 500 - OPEN_WAGON_12T.lengthOverBuffers + 0.2, dir: 1 };
    run(railway, 2);
    expect(w.position.s).toBeGreaterThan(500.01);
  });

  it('goes with an engine coupled to it after standing, the whole rake of them', () => {
    const railway = yard();
    const rake = railway.placeRake({ seg: 0, s: 300, dir: 1 }, Array(20).fill(OPEN_WAGON_12T));
    const last = rake[rake.length - 1]!;
    const engine = railway.addVehicle(JINTY, { seg: 0, s: last.position.s + last.halfLength + JINTY.lengthOverBuffers / 2 + 0.1, dir: 1 });
    run(railway, 10);
    expect(railway.couple(last, 'front').ok).toBe(true);
    const from = rake.map((v) => v.position.s);
    engine.velocity = 1;
    run(railway, 5);
    expect(railway.couplings.length).toBe(20);
    rake.forEach((v, i) => expect(v.position.s).toBeGreaterThan(from[i]! + 0.05));
  });
});
