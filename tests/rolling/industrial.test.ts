import { describe, expect, it } from 'vitest';
import {
  AutoFireman,
  BARCLAY_0_4_0ST,
  Driver,
  LONG_TON,
  MPH,
  OPEN_WAGON_12T,
  parseWorksEngine,
  PSI,
  Railway,
  startAt,
  Track,
  worksEngine,
  worksName,
  type VehicleSpec,
} from '../../src/sim';

const INCHES = 0.0254;

describe('the works engine', () => {
  it('is an Andrew Barclay 14 in 0-4-0ST, its tractive effort from its cylinders, boiler and wheels', () => {
    const s = BARCLAY_0_4_0ST.traction!.steam;
    const inches = (m: number) => m / INCHES;
    const rated = (0.85 * (s.workingPressure / PSI) * inches(s.bore) ** 2 * inches(s.stroke)) / inches(BARCLAY_0_4_0ST.wheelDiameter);
    expect(rated / BARCLAY_0_4_0ST.traction!.ratedTractiveEffort).toBeCloseTo(1, 2);
    expect(BARCLAY_0_4_0ST.axleOffsets).toHaveLength(2);
    expect(BARCLAY_0_4_0ST.tareMass / LONG_TON).toBeCloseTo(26.5, 1);
    // All her weight is on the coupled wheels.
    expect(s.adhesiveMass).toBe(BARCLAY_0_4_0ST.tareMass);
    // Shriller than any of the railway's engines.
    expect(BARCLAY_0_4_0ST.traction!.whistle.note).toBeGreaterThan(900);
  });

  it('is labelled with its works and number, and the label read back', () => {
    const e = worksEngine('colliery', 'Hollinwood', 2);
    expect(e.spec).toBe(BARCLAY_0_4_0ST);
    expect(e.label).toBe('Hollinwood Colliery No. 2');
    expect(worksEngine('powerStation', 'Ashley Power Station', 1).label).toBe('Ashley Power Station No. 1');
    expect(worksName('brickworks', 'Claymount')).toBe('Claymount Brickworks');
    expect(parseWorksEngine('Hollinwood Colliery No. 2')).toEqual({ works: 'Hollinwood Colliery', kind: 'colliery', number: 2 });
    expect(parseWorksEngine('Stonewood Quarry No. 3')?.kind).toBe('quarry');
    expect(parseWorksEngine('LMS 7456')).toBeNull();
  });

  // A works train: loaded wagons behind her, worked by the driver at a walking pace with the auto-fireman.
  const run = (wagons: number, grade: number) => {
    const track = new Track();
    startAt(track, 0, 0).straight(3000, { grade });
    const railway = new Railway(track);
    const { spec, label } = worksEngine('colliery', 'Hollinwood', 2);
    const rake = railway.placeRake(
      { seg: 0, s: 20, dir: 1 },
      [...Array.from({ length: wagons }, (_, i): [VehicleSpec, string] => [OPEN_WAGON_12T, `Hollinwood Colliery ${i + 1}`]), [spec, label]],
    );
    rake.forEach((v) => (v.load = v.spec.capacity));
    const vehicles = [...rake].reverse();
    const engine = vehicles[0]!;
    engine.autoFireman = new AutoFireman();
    const driver = new Driver(railway, vehicles, { lineSpeed: 10 * MPH, boxes: [], stops: [] });
    let slipped = 0;
    const DT = 1 / 30;
    for (let t = 0; t < 300; t += DT) {
      driver.update(DT);
      railway.step(DT);
      if (engine.slipping) slipped += DT;
    }
    return { engine, slipped, steam: engine.engine! };
  };

  it('starts eight loaded wagons up 1 in 100 and keeps them going at a walk, still with steam', () => {
    const { engine, slipped, steam } = run(8, 1 / 100);
    expect(engine.velocity).toBeGreaterThan(6 * MPH);
    expect(slipped).toBeLessThan(10);
    expect(steam.pressureGauge / steam.spec.workingPressure).toBeGreaterThan(0.7);
    expect(steam.glassLevel).toBeGreaterThan(0.3);
  }, 30000);

  it('takes fifteen loaded on the level at her line speed', () => {
    const { engine, steam } = run(15, 0);
    expect(engine.velocity).toBeGreaterThan(8 * MPH);
    expect(steam.pressureGauge / steam.spec.workingPressure).toBeGreaterThan(0.85);
  }, 30000);
});
