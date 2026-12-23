import { describe, expect, it } from 'vitest';
import * as sim from '../../src/sim';
import { AutoCocks, AutoFireman, Driver, endPressure, FOWLER_4F, JINTY, MPH, PSI, Railway, startAt, SteamLocomotive, Track, type SteamEvent, type VehicleSpec } from '../../src/sim';

const engines = [...new Set(Object.values(sim).filter((x): x is VehicleSpec => typeof x === 'object' && x !== null && 'traction' in x && 'wheelDiameter' in x && !!(x as VehicleSpec).traction))];

const make = (spec: VehicleSpec) => new SteamLocomotive(spec.traction!.steam, spec.wheelDiameter);
function run(e: SteamLocomotive, seconds: number, speed: number, regulator: number, reverser = 1): SteamEvent[] {
  const events: SteamEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 120) {
    e.step(1 / 120, speed, regulator, reverser);
    events.push(...e.drainEvents());
  }
  return events;
}
const knocked = (events: SteamEvent[]) => events.some((x) => x.type === 'water-in-cylinders');

describe('cylinder cocks', () => {
  it('finds every class of engine', () => expect(engines.length).toBe(13));

  it.each(engines.map((s) => [s.name, s] as const))('%s: blows steam only with the cocks and the regulator both open', (_, spec) => {
    const e = make(spec);
    run(e, 3, 0, 0.3);
    expect(e.telemetry.cocks).toBe(0);
    e.cylinderCocks = true;
    run(e, 3, 0, 0.3);
    const blowing = e.telemetry.cocks;
    expect(blowing).toBeGreaterThan(0.03);
    // The steam chest empties through them once it's shut.
    run(e, 20, 0, 0);
    expect(e.telemetry.cocks).toBeLessThan(0.05 * blowing);
  });

  it.each(engines.map((s) => [s.name, s] as const))('%s: started cold, knocks with them shut, and warms through dry with them open', (_, spec) => {
    const shut = make(spec);
    shut.cylinderWarmth = 0;
    expect(knocked(run(shut, 60, 1, 0.5))).toBe(true);

    const open = make(spec);
    open.cylinderWarmth = 0;
    open.cylinderCocks = true;
    expect(knocked(run(open, 150, 1, 0.5))).toBe(false);
    expect(open.cylinderWarmth).toBeGreaterThan(0.8);
    expect(open.cylinderWetness).toBeLessThan(0.2);
    open.cylinderCocks = false;
    expect(knocked(run(open, 60, 1, 0.5))).toBe(false);
  });

  it('loses pull with water in her, and has it back once the cocks are open', () => {
    const wet = make(JINTY);
    const dry = make(JINTY);
    run(dry, 10, 1, 0.5);
    wet.cylinderWater = 20;
    run(wet, 1, 1, 0.5);
    expect(wet.waterlogged).toBe(true);
    expect(wet.tractiveForce).toBeLessThan(0.7 * dry.tractiveForce);
    wet.cylinderCocks = true;
    run(wet, 15, 1, 0.5);
    expect(wet.waterlogged).toBe(false);
    expect(wet.tractiveForce).toBeGreaterThan(0.85 * dry.tractiveForce);
  });

  it('cools a little at a station, and a lot in an hour', () => {
    const e = make(JINTY);
    run(e, 60, 0, 0);
    expect(e.cylinderWarmth).toBeGreaterThan(0.95);
    run(e, 3540, 0, 0);
    expect(e.cylinderWarmth).toBeLessThan(0.15);
  });

  it('drives the piston from the back end as the crank comes over the top going forward, and from the front going back', () => {
    const top = Math.PI / 2;
    expect(endPressure(top, -1, 1, 0.75, 0.08)).toBe(1);
    expect(endPressure(top, 1, 1, 0.75, 0.08)).toBe(0);
    expect(endPressure(top, 1, -1, 0.75, 0.08)).toBe(1);
    // Near the end of its stroke, linked up, the steam's expanded.
    expect(endPressure(0.3, -1, 1, 0.2, 0.08)).toBeLessThan(0.4);
  });

  it('is worked by the other drivers: open after a long stand, shut again soon after starting', () => {
    const track = new Track();
    startAt(track, 0, 0).straight(5000);
    const railway = new Railway(track);
    const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [FOWLER_4F.tender!, FOWLER_4F]);
    const loco = rake.at(-1)!;
    loco.autoFireman = new AutoFireman();
    const e = loco.engine!;
    e.cylinderWarmth = 0.5;
    const driver = new Driver(railway, [...rake].reverse(), { lineSpeed: 30 * MPH, boxes: [], stops: [{ name: 'here', at: railway.track.move(loco.position, loco.halfLength).position, dwell: 60 }] });
    expect(loco.autoCocks).toBeInstanceOf(AutoCocks);
    let opened = false;
    let blew = false;
    let shutAt = Infinity;
    const events: SteamEvent[] = [];
    for (let t = 0; t < 240; t += 1 / 60) {
      driver.update(1 / 60);
      railway.step(1 / 60);
      opened ||= e.cylinderCocks;
      blew ||= e.telemetry.cocks > 0.05;
      if (opened && !e.cylinderCocks) shutAt = Math.min(shutAt, loco.odometer);
      for (const x of railway.drainEvents()) if (x.type === 'engine') events.push(x.event);
    }
    expect([opened, blew, knocked(events)]).toEqual([true, true, false]);
    expect(shutAt).toBeGreaterThan(5);
    expect(shutAt).toBeLessThan(300);
    expect(e.pressureGauge).toBeGreaterThan(120 * PSI);
  });
});
