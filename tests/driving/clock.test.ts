import { describe, expect, it } from 'vitest';
import { GameClock, MAX_STEP, railwayTime } from '../../src/sim';

describe('the game clock', () => {
  it('runs at 1:1 until asked, then steps up and down through the rates', () => {
    const c = new GameClock(6 * 3600);
    expect(c.rate).toBe(1);
    expect([c.faster(), c.faster(), c.faster(), c.faster()]).toEqual([2, 4, 8, 8]);
    expect([c.slower(), c.slower(), c.slower(), c.slower()]).toEqual([4, 2, 1, 1]);
  });

  it('runs a frame of game time in steps no longer than the railway takes', () => {
    const c = new GameClock(0);
    c.setRate(8);
    const steps = c.advance(1 / 60);
    expect(steps.reduce((a, b) => a + b, 0)).toBeCloseTo(8 / 60, 12);
    for (const h of steps) expect(h).toBeLessThanOrEqual(MAX_STEP + 1e-12);
    expect(c.time).toBeCloseTo(8 / 60, 12);
  });

  it('slows time rather than taking a huge step when a frame is late', () => {
    const c = new GameClock(0);
    c.setRate(8);
    const steps = c.advance(5);
    expect(steps.reduce((a, b) => a + b, 0)).toBeLessThan(1);
  });

  it('tells the time the railway way, through midnight', () => {
    expect(railwayTime(6 * 3600 + 42 * 60 + 59)).toBe('06.42');
    expect(railwayTime(24 * 3600 + 5 * 60)).toBe('00.05');
    expect(new GameClock(25 * 3600).hours).toBeCloseTo(1, 12);
  });
});
