import { expect, it } from 'vitest';
import { BRAKE_VAN_20T, COVERED_VAN, Driver, FOWLER_4F, MPH, OPEN_WAGON_12T, Railway, startAt, Track, type VehicleSpec } from '../../src/sim';
import { easing, ShuntingHands } from '../../src/sim/driving/shunting';

/** Rolled to a stand in the last couple of metres, where he only creeps, he opens up again and gets there. */
it.each([1, 4])('a shunting driver stood just short of the mark finishes the move (%i wagons)', (wagons) => {
  const track = new Track();
  startAt(track, 0, 0).straight(300);
  const railway = new Railway(track);
  const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [...Array.from({ length: wagons }, () => OPEN_WAGON_12T), FOWLER_4F.tender!, FOWLER_4F]);
  const engine = rake.at(-1)!;
  const hands = new ShuntingHands(engine);
  const mark = engine.position.s + 1.5;
  let there = false;
  for (let t = 0; t < 60 && !there; t += 1 / 30) {
    const left = mark - engine.position.s;
    if (left > 0) hands.drive(easing(left), 1 / 30);
    else hands.stand();
    there = left <= 0 && hands.stopped;
    railway.step(1 / 30);
  }
  expect(there).toBe(true);
  // Gently: not far by it.
  expect(engine.position.s - mark).toBeLessThan(1);
});

/** Fitted vans scattered about an unfitted goods don't brake it: he allows for only what's piped to the engine, and stops short of the buffers. */
it('a goods with vans beyond the first unfitted wagon pulls up short of the buffer stops', () => {
  const track = new Track();
  startAt(track, 0, 0).straight(4000);
  const railway = new Railway(track);
  const wagons = Array.from({ length: 20 }, (_, i): VehicleSpec => (i % 2 ? COVERED_VAN : OPEN_WAGON_12T));
  const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [BRAKE_VAN_20T, ...wagons, FOWLER_4F.tender!, FOWLER_4F]);
  for (const v of rake) v.load = v.spec.capacity * 0.75;
  const train = [...rake].reverse();
  const driver = new Driver(railway, train, { lineSpeed: 25 * MPH, boxes: [], stops: [] });
  let fastest = 0;
  let nearest = Infinity;
  for (let t = 0; t < 15 * 60; t += 1 / 30) {
    driver.update(1 / 30);
    railway.step(1 / 30);
    fastest = Math.max(fastest, train[0]!.velocity);
    nearest = Math.min(nearest, railway.neighbourAt(train[0]!, 'front', 5000)?.gap ?? Infinity);
  }
  expect(fastest).toBeGreaterThan(20 * MPH);
  expect(train[0]!.velocity).toBeCloseTo(0, 2);
  expect(nearest).toBeGreaterThan(1);
  expect(nearest).toBeLessThan(40);
  expect(railway.drainEvents().filter((e) => e.type === 'coupling-broken')).toEqual([]);
}, 60000);
