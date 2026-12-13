import { describe, expect, it } from 'vitest';
import {
  admissionFactor,
  AutoFireman,
  BRAKE_VAN_20T,
  Driver,
  expressTrain,
  FOWLER_4F,
  hf,
  JINTY,
  LBF,
  LONG_TON,
  MPH,
  OPEN_WAGON_12T,
  pressureFromHf,
  PSI,
  Railway,
  regulatorOpening,
  startAt,
  SteamLocomotive,
  steamDensity,
  Track,
  type SteamEvent,
  type SteamState,
} from '../../src/sim';

const spec = JINTY.traction!.steam;
const engine = (initial: Partial<SteamState> = {}) => new SteamLocomotive(spec, JINTY.wheelDiameter, initial);

/** Run an engine on its own; returns all events. */
function run(e: SteamLocomotive, seconds: number, speed = 0, regulator = 0, reverser = 0, each?: () => void) {
  const h = 1 / 240;
  const events: SteamEvent[] = [];
  for (let t = 0; t < seconds; t += h) {
    e.step(h, speed, regulator, reverser);
    events.push(...e.drainEvents());
    each?.();
  }
  return events;
}

describe('steam tables', () => {
  it('match standard values and invert cleanly', () => {
    expect(hf(10e5) / 1000).toBeCloseTo(762.6, 1);
    expect(steamDensity(10e5)).toBeCloseTo(1 / 0.1944, 2);
    for (const p of [1.2e5, 4.4e5, 9.9e5, 12.3e5]) expect(pressureFromHf(hf(p)) / p).toBeCloseTo(1, 4);
  });
});

describe('cylinders', () => {
  it('get more work from each pound of steam at a short cut-off', () => {
    const clearance = spec.clearance;
    const perSteam = (c: number) => admissionFactor(c, clearance) / (c + clearance);
    expect(admissionFactor(0.75, clearance)).toBeGreaterThan(admissionFactor(0.25, clearance));
    expect(perSteam(0.25)).toBeGreaterThan(1.4 * perSteam(0.75));
  });

  it('give about the published 20,835 lbf starting tractive effort', () => {
    const e = engine({ pressureGauge: 160 * PSI * 0.995 });
    run(e, 2, 0, 1, 1);
    // The published figure is a formula at 85% of boiler pressure;
    // this model's full-gear indicator diagram lands within 10% of it.
    expect(e.tractiveForce / (20_835 * LBF)).toBeCloseTo(1, 0);
    expect(Math.abs(e.tractiveForce / (20_835 * LBF) - 1)).toBeLessThan(0.1);
  });

  it('open the regulator gently through its pilot valve', () => {
    expect(regulatorOpening(0.1)).toBeCloseTo(0.05);
    expect(regulatorOpening(1)).toBe(1);
  });

  it('let the steam chest empty when the regulator is shut', () => {
    const e = engine();
    run(e, 2, 0, 1, 1);
    expect(e.tractiveForce).toBeGreaterThan(50_000);
    run(e, 15, 0, 0, 1);
    expect(e.tractiveForce).toBeLessThan(2_000);
  });
});

describe('boiler and fire', () => {
  it('raises steam on the blower until the safety valves lift, and no higher', () => {
    const e = engine({ pressureGauge: 140 * PSI });
    e.fireman.blower = 1;
    e.fireman.damper = 1;
    let highest = 0;
    const events = run(e, 600, 0, 0, 0, () => (highest = Math.max(highest, e.pressureGauge)));
    expect(events).toContainEqual({ type: 'safety-valves', lifted: true });
    expect(highest).toBeLessThan(165 * PSI);
  });

  it('holds pressure for a while with the fire banked', () => {
    const e = engine({ pressureGauge: 150 * PSI });
    e.fireman.damper = 0;
    const events = run(e, 600);
    expect(e.pressureGauge).toBeGreaterThan(120 * PSI);
    expect(events.filter((x) => x.type === 'safety-valves')).toEqual([]);
  });

  it('runs down when worked hard without firing', () => {
    const e = engine({ pressureGauge: 155 * PSI, burning: 120 });
    e.fireman.damper = 1;
    run(e, 600, 5, 1, 0.5);
    expect(e.pressureGauge).toBeLessThan(120 * PSI);
    expect(e.burning).toBeLessThan(40);
  });

  it('fires only through an open door, a shovelful at a time', () => {
    const e = engine();
    expect(e.fire()).toBe(false);
    e.fireman.fireholeDoor = true;
    const coal = e.bunkerCoal;
    expect(e.fire()).toBe(true);
    expect(e.fire()).toBe(false); // still swinging the shovel
    expect(e.green).toBe(7);
    expect(e.bunkerCoal).toBe(coal - 7);
  });

  it('makes black smoke when a lot of coal goes on with the door shut', () => {
    const e = engine();
    e.fireman.fireholeDoor = true;
    for (let i = 0; i < 6; i++) {
      e.fire();
      run(e, 1.5);
    }
    e.fireman.fireholeDoor = false;
    run(e, 1);
    expect(e.telemetry.smoke).toBeGreaterThan(0.5);
  });
});

describe('water', () => {
  it('rises in the glass with an injector on, at the cost of some pressure', () => {
    const fed = engine({ pressureGauge: 150 * PSI });
    const unfed = engine({ pressureGauge: 150 * PSI });
    fed.fireman.injectors[0] = true;
    const tank = fed.tankWater;
    run(fed, 120);
    run(unfed, 120);
    expect(fed.glassLevel - unfed.glassLevel).toBeGreaterThan(0.1);
    expect(fed.pressureGauge).toBeLessThan(unfed.pressureGauge - 5 * PSI);
    expect(fed.tankWater).toBeCloseTo(tank - 1.5 * 120, -1);
  });

  it('knocks the injector off when there is not enough steam', () => {
    const e = engine({ pressureGauge: 30 * PSI });
    e.fireman.injectors[0] = true;
    const events = run(e, 1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'injector-knocked-off', injector: 0 }));
    expect(e.fireman.injectors[0]).toBe(false);
  });

  it('melts the fusible plug if the crown is left uncovered', () => {
    const e = engine({ glassLevel: -0.5 });
    expect(e.levelAboveCrown).toBeLessThan(0);
    const events = run(e, 12);
    expect(events).toContainEqual({ type: 'fusible-plug-melted' });
    expect(e.burning).toBe(0);
  });
});

describe('a day’s work', () => {
  it('with the auto-fireman, hauls a loaded goods up 1 in 100 for ten minutes and keeps her steaming', () => {
    const track = new Track();
    startAt(track, 0, 0).straight(4000, { grade: 1 / 100 });
    const railway = new Railway(track);
    const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [
      BRAKE_VAN_20T,
      ...Array.from({ length: 5 }, () => OPEN_WAGON_12T),
      JINTY,
    ]);
    rake.slice(1, 6).forEach((w) => (w.load = 12 * LONG_TON));
    const loco = rake[rake.length - 1]!;
    const e = loco.engine!;
    loco.autoFireman = new AutoFireman();
    const c = loco.controls!;
    c.reverser = 0.4; // 30% cut-off

    let lowest = Infinity;
    let glassLow = Infinity;
    let glassHigh = -Infinity;
    let integral = 0;
    const dt = 1 / 30;
    for (let t = 0; t < 600; t += dt) {
      // A driver holding about 10 mph on the regulator.
      const error = 4.5 - loco.velocity;
      integral = Math.min(Math.max(integral + error * dt * 0.05, 0), 1);
      c.regulator = Math.min(1, Math.max(0, 0.3 * error + integral));
      railway.step(dt);
      if (t > 60) {
        lowest = Math.min(lowest, e.pressureGauge);
        glassLow = Math.min(glassLow, e.glassLevel);
        glassHigh = Math.max(glassHigh, e.glassLevel);
      }
    }
    const events = railway.drainEvents();
    expect(loco.position.s).toBeGreaterThan(1800);
    expect(lowest).toBeGreaterThan(110 * PSI);
    expect(glassLow).toBeGreaterThan(0.2);
    expect(glassHigh).toBeLessThan(1);
    expect(e.plugMelted).toBe(false);
    expect(events.filter((x) => x.type === 'coupling-broken')).toEqual([]);
  }, 30_000);
  it('with the auto-fireman, keeps a fire on her through a long easy run on the level, and her steam with it', () => {
    // A light trip behind a 4F at 25 mph, the regulator barely open: the fire mustn't burn away while she's near blowing off.
    const track = new Track();
    startAt(track, 0, 0).straight(30000);
    const railway = new Railway(track);
    const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [BRAKE_VAN_20T, ...Array.from({ length: 12 }, () => OPEN_WAGON_12T), FOWLER_4F.tender!, FOWLER_4F]);
    const loco = rake.at(-1)!;
    const e = loco.engine!;
    loco.autoFireman = new AutoFireman();
    const c = loco.controls!;
    c.reverser = 0.5;
    let integral = 0;
    let lowest = Infinity;
    let thinnest = Infinity;
    const dt = 1 / 30;
    for (let t = 0; t < 25 * 60; t += dt) {
      const error = 11 - loco.velocity;
      integral = Math.min(Math.max(integral + error * dt * 0.05, 0), 1);
      c.regulator = Math.min(1, Math.max(0, 0.3 * error + integral));
      railway.step(dt);
      if (t > 120) {
        lowest = Math.min(lowest, e.pressureGauge);
        thinnest = Math.min(thinnest, e.fireMass);
      }
    }
    expect(thinnest).toBeGreaterThan(60 * e.grateScale);
    expect(lowest).toBeGreaterThan(140 * PSI);
    expect(loco.velocity).toBeGreaterThan(10);
  }, 120_000);
  it('with the auto-fireman, a Royal Scot worked hard with an express keeps her fire, and her speed', () => {
    const track = new Track();
    startAt(track, 0, 0).straight(48000);
    const railway = new Railway(track);
    const formation = expressTrain(0);
    const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, formation.map((c) => [c.spec, c.label] as [typeof c.spec, string]));
    rake.forEach((v, i) => (v.load = v.spec.capacity * formation[i]!.load));
    const loco = rake.find((v) => v.engine)!;
    const e = loco.engine!;
    loco.autoFireman = new AutoFireman();
    const driver = new Driver(railway, [...rake].reverse(), { lineSpeed: 60 * MPH, boxes: [], stops: [] });
    let thinnest = Infinity;
    const dt = 1 / 30;
    for (let t = 0; t < 25 * 60; t += dt) {
      driver.update(dt);
      railway.step(dt);
      if (t > 120) thinnest = Math.min(thinnest, e.fireMass);
      if (t > 8 * 60) expect(loco.velocity).toBeGreaterThan(55 * MPH);
    }
    expect(thinnest).toBeGreaterThan(75 * e.grateScale);
    expect(e.pressureGauge).toBeGreaterThan(80 * PSI);
  }, 120_000);
});
