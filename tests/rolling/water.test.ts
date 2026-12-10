import { describe, expect, it } from 'vitest';
import { columnInReach, COLUMN_RATE, GALLON, JINTY, SteamLocomotive, type WaterColumn } from '../../src/sim';

const column = (x: number, z: number): WaterColumn => ({ x, y: 0, z, heading: 0 });

describe('water columns', () => {
  it('reaches the nearest filler of the nearest column', () => {
    const columns = [column(0, 3), column(20, 2.5)];
    const fillers = [
      { x: 19, z: 1 },
      { x: 19, z: -1 },
    ];
    expect(columnInReach(columns, fillers)).toMatchObject({ column: 1, filler: 0 });
  });

  it('reaches nothing out of reach', () => {
    expect(columnInReach([column(0, 3)], [{ x: 5, z: 1 }])).toBeNull();
  });

  it('delivers about 1,000 gallons a minute', () => {
    expect(COLUMN_RATE * 60).toBeCloseTo(1000 * GALLON, 3);
  });

  it('tops the tanks up to their capacity and no further', () => {
    const steam = JINTY.traction!.steam;
    const engine = new SteamLocomotive(steam, JINTY.wheelDiameter);
    engine.tankWater = 100;
    expect(engine.takeWater(COLUMN_RATE, 10)).toBeCloseTo(COLUMN_RATE * 10, 6);
    engine.takeWater(COLUMN_RATE, 1000);
    expect(engine.tankWater).toBe(steam.tankCapacity);
    expect(engine.tanksFull).toBe(true);
  });
});
