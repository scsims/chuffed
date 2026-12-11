import { describe, expect, it } from 'vitest';
import {
  AutoFireman,
  BLACK_FIVE,
  BOGIE_BOLSTER,
  BOGIE_VAN,
  BRAKE_VAN_20T,
  CATTLE_WAGON,
  CONFLAT,
  COVERED_VAN,
  CRAB,
  Driver,
  ENGINES,
  engineAtFront,
  engineLabel,
  FISH_VAN,
  FOWLER_4F,
  FOWLER_4P_TANK,
  GALLON,
  JINTY,
  JUBILEE,
  LMS_BRAKE_THIRD,
  LMS_THIRD,
  LNWR_BRAKE_VAN,
  LONG_TON,
  MIDLAND_BRAKE_VAN,
  MPH,
  OPEN_WAGON_12T,
  PSI,
  Railway,
  ROYAL_SCOT,
  SIX_WHEEL_VAN,
  startAt,
  stoppingTrain,
  Track,
  type VehicleSpec,
} from '../../src/sim';

const INCHES = 0.0254;
const TENDER_ENGINES = [FOWLER_4F, CRAB, ROYAL_SCOT, BLACK_FIVE, JUBILEE];
const WAGONS = [OPEN_WAGON_12T, COVERED_VAN, CATTLE_WAGON, CONFLAT, BOGIE_BOLSTER, BRAKE_VAN_20T, MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN, FISH_VAN, SIX_WHEEL_VAN, BOGIE_VAN];
const ALL: VehicleSpec[] = [...ENGINES, ...TENDER_ENGINES.map((e) => e.tender!), ...WAGONS, LMS_THIRD, LMS_BRAKE_THIRD];

/** Tractive effort at 85% boiler pressure, lbf, the books' formula: 0.85 P d² s / D, times half the cylinders. */
function ratedEffort(spec: VehicleSpec): number {
  const s = spec.traction!.steam;
  const inches = (m: number) => m / INCHES;
  return ((0.85 * (s.workingPressure / PSI) * inches(s.bore) ** 2 * inches(s.stroke)) / inches(spec.wheelDiameter)) * (s.cylinders / 2);
}

describe('stock specifications', () => {
  it('give every engine its published tractive effort from its cylinders, boiler and wheels', () => {
    for (const e of ENGINES) expect(ratedEffort(e) / e.traction!.ratedTractiveEffort, e.name).toBeCloseTo(1, 2);
    expect(ROYAL_SCOT.traction!.ratedTractiveEffort).toBe(33_150);
    expect(FOWLER_4F.traction!.ratedTractiveEffort).toBe(24_555);
  });

  it('weigh and size the engines as built', () => {
    const tons = (s: VehicleSpec) => s.tareMass / LONG_TON;
    expect(tons(FOWLER_4F)).toBeCloseTo(48.75, 1);
    expect(tons(ROYAL_SCOT)).toBeCloseTo(84.9, 1);
    expect(tons(BLACK_FIVE)).toBeCloseTo(72.1, 1);
    expect(tons(JUBILEE)).toBeCloseTo(79.55, 1);
    expect(tons(CRAB)).toBeCloseTo(66, 1);
    // Engine and tender together, over buffers, ft.
    const overall = (e: VehicleSpec) => (e.lengthOverBuffers + e.tender!.lengthOverBuffers) / 0.3048;
    expect(overall(BLACK_FIVE)).toBeCloseTo(63.67, 0);
    expect(overall(JUBILEE)).toBeCloseTo(64.5, 0);
    // Full tenders: Fowler 41 tons 4 cwt, Stanier 53 tons 13 cwt.
    const full = (t: VehicleSpec) => (t.tareMass + t.capacity) / LONG_TON;
    expect(full(FOWLER_4F.tender!)).toBeCloseTo(41.2, 1);
    expect(full(BLACK_FIVE.tender!)).toBeCloseTo(53.65, 1);
    expect(BLACK_FIVE.traction!.steam.tankCapacity / GALLON).toBeCloseTo(4000, 0);
  });

  it('carry no more weight on the coupled wheels than the engine weighs', () => {
    for (const e of ENGINES) expect(e.traction!.steam.adhesiveMass, e.name).toBeLessThanOrEqual(e.tareMass + 1);
  });

  it('give each engine a whistle: Fowler bells, Stanier hooters a deal deeper', () => {
    for (const e of ENGINES) expect(e.traction!.whistle.note, e.name).toBeGreaterThan(200);
    expect(BLACK_FIVE.traction!.whistle.kind).toBe('hooter');
    expect(JUBILEE.traction!.whistle.kind).toBe('hooter');
    for (const e of [JINTY, FOWLER_4P_TANK, FOWLER_4F, CRAB, ROYAL_SCOT]) expect(e.traction!.whistle.kind).toBe('bell');
    expect(BLACK_FIVE.traction!.whistle.note).toBeLessThan(FOWLER_4F.traction!.whistle.note * 0.7);
  });

  it('put every axle under the body, wheels clear of each other, and give a tender to each tender engine', () => {
    for (const s of ALL) {
      const half = s.lengthOverBuffers / 2;
      const d = (i: number) => s.wheelDiameters?.[i] ?? s.wheelDiameter;
      s.axleOffsets.forEach((x, i) => {
        expect(Math.abs(x) + d(i) / 2, s.name).toBeLessThan(half);
        if (i > 0) expect(s.axleOffsets[i - 1]! - x, s.name).toBeGreaterThan((d(i - 1) + d(i)) / 2);
      });
      expect(s.tareMass, s.name).toBeGreaterThan(0);
      expect(s.kind === 'tender-engine', s.name).toBe(s.tender !== undefined);
    }
  });

  it('fit the passenger-rated vans and fitted wagons with the vacuum brake', () => {
    for (const s of [COVERED_VAN, CATTLE_WAGON, CONFLAT, FISH_VAN, SIX_WHEEL_VAN, BOGIE_VAN, ...TENDER_ENGINES.map((e) => e.tender!)]) {
      expect(s.vacuumBrakeForce, s.name).toBeGreaterThan(0);
    }
    for (const s of [OPEN_WAGON_12T, BOGIE_BOLSTER, MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN]) expect(s.vacuumBrakeForce, s.name).toBeUndefined();
  });
});

describe('trains', () => {
  it('put the tender behind its engine, and name the named engines', () => {
    const [tender, engine] = engineAtFront(JUBILEE, engineLabel(JUBILEE, 0));
    expect(tender!.spec).toBe(JUBILEE.tender);
    expect(engine!.label).toMatch(/^LMS 55\d\d [A-Z]/);
    expect(tender!.label).toBe(`LMS tender ${/\d+/.exec(engine!.label)![0]}`);
    expect(engineAtFront(JINTY, 'LMS 7456')).toHaveLength(1);
  });

  it('work the stopping trains with tank and tender engines, some with a van behind', () => {
    const engines = new Set<VehicleSpec>();
    let vans = 0;
    for (let n = 0; n < 10; n++) {
      const t = stoppingTrain(n);
      const front = t[t.length - 1]!.spec;
      expect(front.traction).toBeDefined();
      engines.add(front);
      if (t[0]!.spec.kind === 'passenger-van') vans++;
    }
    expect(engines.size).toBeGreaterThanOrEqual(4);
    expect(vans).toBeGreaterThan(0);
  });

  it('each tender engine starts a train of five coaches and runs it up to speed with the auto-fireman', () => {
    for (const spec of TENDER_ENGINES) {
      const track = new Track();
      startAt(track, 0, 0).straight(5000);
      const railway = new Railway(track);
      const items = [
        ...Array.from({ length: 5 }, () => ({ spec: LMS_THIRD, label: 'LMS 1', load: 0.35 })),
        ...engineAtFront(spec, engineLabel(spec, 1)),
      ];
      const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, items.map((c) => [c.spec, c.label]));
      rake.forEach((v, i) => (v.load = v.spec.capacity * items[i]!.load));
      const vehicles = [...rake].reverse();
      const engine = vehicles[0]!;
      engine.autoFireman = new AutoFireman();
      const driver = new Driver(railway, vehicles, { lineSpeed: 45 * MPH, boxes: [], stops: [] });
      let slipped = 0;
      const DT = 1 / 30;
      for (let t = 0; t < 180; t += DT) {
        driver.update(DT);
        railway.step(DT);
        if (engine.slipping) slipped += DT;
      }
      expect(engine.velocity, spec.name).toBeGreaterThan(35 * MPH);
      expect(slipped, spec.name).toBeLessThan(10);
      // Worked flat out from a stand, a saturated engine is pulled down some, but has steam and water still.
      expect(engine.engine!.pressureGauge / engine.engine!.spec.workingPressure, spec.name).toBeGreaterThan(0.65);
      expect(engine.engine!.glassLevel, spec.name).toBeGreaterThan(0.15);
      // The tender kept close behind.
      const link = railway.couplingAt(engine, 'rear');
      expect(link?.a === engine || link?.b === engine).toBe(true);
    }
  }, 60000);
});
