import { describe, expect, it } from 'vitest';
import {
  adhesion,
  crankEffortFactor,
  JINTY,
  LONG_TON,
  OPEN_WAGON_12T,
  Railway,
  startAt,
  Track,
  type RailCondition,
  type RailwayEvent,
  type Vehicle,
} from '../../src/sim';

describe('adhesion', () => {
  it('is best on a dry rail and worst on a greasy one', () => {
    expect(adhesion(0, 'dry')).toBeGreaterThan(adhesion(0, 'wet'));
    expect(adhesion(0, 'wet')).toBeGreaterThan(adhesion(0, 'damp'));
    expect(adhesion(0, 'dry')).toBeCloseTo(0.28, 2);
  });

  it('falls with speed', () => {
    expect(adhesion(20, 'dry')).toBeLessThan(adhesion(0, 'dry'));
  });

  it('is improved by sand, but never beyond a dry rail', () => {
    expect(adhesion(0, 'damp', true)).toBeGreaterThan(adhesion(0, 'damp') + 0.05);
    expect(adhesion(0, 'dry', true)).toBe(adhesion(0, 'dry'));
  });

  it('varies through each turn of the wheels, averaging out', () => {
    let sum = 0;
    const n = 3600;
    for (let i = 0; i < n; i++) sum += crankEffortFactor((i / n) * 2 * Math.PI);
    expect(sum / n).toBeCloseTo(1, 3);
    expect(crankEffortFactor(Math.PI / 4)).toBeCloseTo(1.11, 2);
    expect(crankEffortFactor(0)).toBeCloseTo(0.785, 2);
  });
});

/** The Jinty buffered up to six loaded wagons on a level line. */
function heavyStart(condition: RailCondition) {
  const track = new Track();
  startAt(track, 0, 0).straight(2000);
  const railway = new Railway(track);
  railway.railCondition = condition;
  const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [...Array.from({ length: 6 }, () => OPEN_WAGON_12T), JINTY]);
  rake.slice(0, 6).forEach((w) => (w.load = 12 * LONG_TON));
  const loco = rake[rake.length - 1]!;
  const events: RailwayEvent[] = [];
  const run = (seconds: number, each?: () => void) => {
    const dt = 1 / 60;
    for (let t = 0; t < seconds; t += dt) {
      railway.step(dt);
      events.push(...railway.drainEvents());
      each?.();
    }
  };
  return { railway, loco, events, run };
}

const slips = (events: RailwayEvent[], loco: Vehicle) =>
  events.filter((e) => e.type === 'wheelslip' && e.vehicle === loco && e.slipping).length;

describe('wheelslip', () => {
  it('does not happen starting a heavy train on a dry rail', () => {
    const { loco, events, run } = heavyStart('dry');
    loco.controls!.reverser = 1;
    loco.controls!.regulator = 1;
    run(10);
    expect(slips(events, loco)).toBe(0);
    expect(loco.velocity).toBeGreaterThan(1);
  });

  it('sets the wheels spinning on a greasy rail with the regulator wide open', () => {
    const { loco, events, run } = heavyStart('damp');
    loco.controls!.reverser = 1;
    loco.controls!.regulator = 1;
    let worst = 0;
    run(6, () => (worst = Math.max(worst, loco.wheelSpeed - loco.velocity)));
    expect(slips(events, loco)).toBeGreaterThan(0);
    expect(worst).toBeGreaterThan(2); // a proper slip, not a twitch
    // Spinning wheels eat steam: the exhaust is far heavier than the train's speed needs.
    expect(loco.wheelTravel).toBeGreaterThan(loco.odometer + 5);
  });

  it('stops when the driver shuts the regulator', () => {
    const { loco, run } = heavyStart('damp');
    loco.controls!.reverser = 1;
    loco.controls!.regulator = 1;
    run(4);
    expect(loco.slipping).toBe(true);
    loco.controls!.regulator = 0;
    run(10);
    expect(loco.slipping).toBe(false);
    expect(loco.wheelSpeed).toBeCloseTo(loco.velocity, 5);
  });

  it('can be cured with sand', () => {
    // A moderate start at 37½% cut-off: too much for a greasy rail, fine with sand.
    const without = heavyStart('damp');
    without.loco.controls!.reverser = 0.5;
    without.loco.controls!.regulator = 1;
    without.run(10);
    expect(slips(without.events, without.loco)).toBeGreaterThan(0);

    const sanded = heavyStart('damp');
    sanded.loco.sanding = true;
    sanded.loco.controls!.reverser = 0.5;
    sanded.loco.controls!.regulator = 1;
    const sand = sanded.loco.sand;
    sanded.run(10);
    expect(slips(sanded.events, sanded.loco)).toBe(0);
    expect(sanded.loco.velocity).toBeGreaterThan(0.5);
    expect(sanded.loco.sand).toBeLessThan(sand);
  });
});

describe('braking on a bad rail', () => {
  function stop(condition: RailCondition) {
    const track = new Track();
    startAt(track, 0, 0).straight(2000);
    const railway = new Railway(track);
    railway.railCondition = condition;
    const loco = railway.addVehicle(JINTY, { seg: 0, s: 100, dir: 1 });
    loco.velocity = 8;
    loco.controls!.brake = 1;
    const events: RailwayEvent[] = [];
    let wheelsTurned = 0;
    const start = loco.wheelTravel;
    for (let t = 0; t < 60 && loco.velocity > 0; t += 1 / 60) {
      railway.step(1 / 60);
      events.push(...railway.drainEvents());
    }
    wheelsTurned = loco.wheelTravel - start;
    return { distance: loco.position.s - 100, events, wheelsTurned, loco };
  }

  it('locks the wheels and slides much further on a greasy rail', () => {
    const dry = stop('dry');
    const greasy = stop('damp');
    expect(dry.events.some((e) => e.type === 'skid' && e.skidding)).toBe(false);
    expect(greasy.events.some((e) => e.type === 'skid' && e.skidding)).toBe(true);
    expect(greasy.distance).toBeGreaterThan(dry.distance * 1.3);
    // Locked wheels don't turn.
    expect(greasy.wheelsTurned).toBeLessThan(greasy.distance * 0.5);
    expect(greasy.loco.skidding).toBe(false); // released once stopped
  });
});
