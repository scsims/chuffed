import { describe, expect, it } from 'vitest';
import { BARE, dateOn, dayBefore, DayWeather, grassOn, hayOn, lyingOn, tillageOn, treeOn } from '../../src/world';

const on = (m: number, d: number) => dateOn(m, d)!;

describe('the seasons', () => {
  it('has the trees bare in winter, fresh in May, dark in July and gold in October', () => {
    for (const vary of [0, 0.5, 1]) {
      for (const [m, d] of [[1, 1], [3, 1], [12, 10]] as const) expect(treeOn(on(m, d), vary).leaf).toBeLessThan(BARE);
      expect(treeOn(on(7, 20), vary)).toEqual({ leaf: 1, fresh: 0, gold: 0 });
    }
    expect(treeOn(on(5, 8), 0.5).leaf).toBe(1);
    expect(treeOn(on(5, 8), 0.5).fresh).toBeGreaterThan(0.8);
    expect(treeOn(on(10, 22), 0.5)).toEqual({ leaf: 1, fresh: 0, gold: 1 });
    // One tree's bare while the next still has its leaves.
    expect(treeOn(on(11, 5), 0).leaf).toBeGreaterThan(BARE);
    expect(treeOn(on(11, 5), 1).leaf).toBeLessThan(BARE);
  });

  it('takes the fields through ploughing, corn and stubble, and the hay in its time', () => {
    expect([on(1, 10), on(4, 18), on(6, 10), on(8, 6), on(9, 25), on(11, 20)].map((d) => tillageOn(d, 0.5))).toEqual(['plough', 'shoots', 'green', 'ripe', 'stubble', 'plough']);
    expect([on(3, 1), on(5, 15), on(6, 18), on(7, 15), on(9, 10)].map((d) => hayOn(d, 0.5))).toEqual(['short', 'growing', 'standing', 'mown', 'short']);
    expect(grassOn(on(1, 10))).toEqual({ lush: 0, sere: 1 });
    expect(grassOn(on(5, 20))).toEqual({ lush: 1, sere: 0 });
  });
});

describe('what lies on the ground', () => {
  it('is the day\u2019s snow, and what\u2019s left of yesterday\u2019s', () => {
    expect(dayBefore(on(3, 1))).toEqual(on(2, 28));
    let [snowed, after] = [0, 0];
    for (let seed = 0; seed < 60; seed++) {
      for (let d = 2; d <= 28; d++) {
        const date = on(1, d);
        const lies = lyingOn(date, 'mill', seed);
        const today = new DayWeather(date, 'mill', seed).kind === 'snow';
        const yesterday = new DayWeather(dayBefore(date), 'mill', seed).kind === 'snow';
        const l = lies(6);
        if (today) snowed++;
        else if (yesterday) after++;
        expect(l.snow > 0.5).toBe(today || yesterday);
        expect(l.tops).toBeGreaterThanOrEqual(l.snow);
      }
    }
    expect(snowed).toBeGreaterThan(20);
    expect(after).toBeGreaterThan(20);
  });

  it('has the frost thickest at dawn, and none in summer', () => {
    let frosts = 0;
    for (let seed = 0; seed < 60; seed++) {
      const lies = lyingOn(on(1, 16), 'mill', seed);
      expect(lies(13).frost).toBeLessThanOrEqual(lies(6).frost);
      if (lies(6).frost > 0.5) frosts++;
      expect(lyingOn(on(7, 16), 'mill', seed)(5)).toEqual({ snow: 0, tops: 0, frost: 0 });
    }
    expect(frosts).toBeGreaterThan(8);
  });
});
