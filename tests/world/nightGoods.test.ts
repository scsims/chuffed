import { describe, expect, it } from 'vitest';
import { generateNetwork, playerDuties, trainsFrom, workingDay } from '../../src/world';

const HOUR = 3600;
const DAY = 24 * HOUR;

describe('the night goods', () => {
  it.each([1930, 42, 7, 5, 10, 1066])('run both ways all through the night, clear of the trains either side of midnight, and are offered as turns (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const night = trains.filter((t) => t.kind === 'goods' && (t.enters.time >= 20 * HOUR || t.enters.time < 5 * HOUR));
    for (const line of ['D', 'U']) expect(night.filter((t) => t.id[0] === line).length, line).toBeGreaterThanOrEqual(4);
    // Both before midnight and after.
    expect(night.filter((t) => t.enters.time < 5 * HOUR).length).toBeGreaterThanOrEqual(3);
    for (const t of trains) expect(t.enters.time).toBeGreaterThanOrEqual(0);
    const turns = playerDuties(n, trains).filter((d) => d.night && d.train);
    expect(turns.length).toBeGreaterThanOrEqual(6);
    for (const d of turns) expect(d.summary).not.toContain('undefined');

    // Over two days run end to end, no goods is within four minutes of a train on its line at a place they share.
    const two = trainsFrom(trains, 12 * HOUR);
    expect(two.length).toBe(trains.length);
    expect(two.every((t) => t.enters.time >= 12 * HOUR && t.enters.time < 12 * HOUR + DAY)).toBe(true);
    for (const g of two.filter((t) => t.kind === 'goods')) {
      for (const o of two.filter((t) => t !== g && t.id[0] === g.id[0] && t.kind !== 'mineral')) {
        for (const c of g.calls) {
          if (c.work.some((w) => w.type === 'refuge')) continue;
          const x = o.calls.find((k) => k.place === c.place && !k.work.some((w) => w.type === 'refuge'));
          const mine = c.arrive ?? c.pass;
          const theirs = x?.arrive ?? x?.pass;
          if (mine !== undefined && theirs !== undefined) expect(Math.abs(mine - theirs), `${g.name} and ${o.name} at ${c.name}`).toBeGreaterThanOrEqual(4 * 60);
        }
      }
    }
  });

  it.each([1930, 42, 7, 5])('stand at a yard only between the trains that run by it (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const chainage = new Map(n.places.filter((p) => !p.branch && p.kind !== 'works').map((p) => [p.id, p.chainage]));
    /** A train's times at the places along the main it's timed at. */
    const marks = (t: (typeof trains)[number]) => t.calls.flatMap((c) => [c.arrive, c.pass, c.depart].flatMap((x) => (x !== undefined && chainage.has(c.place) ? [[chainage.get(c.place)!, x] as const] : [])));
    let stood = 0;
    for (const g of trains.filter((t) => t.id.startsWith('DG') && (t.enters.time >= 20 * HOUR || t.enters.time < 5 * HOUR))) {
      for (const c of g.calls.filter((x) => x.arrive !== undefined && x.depart !== undefined && x.work.some((w) => w.type === 'detach'))) {
        const yard = chainage.get(c.place)!;
        stood++;
        for (const o of trains.filter((t) => t.id[0] === 'D' && t.kind !== 'goods' && t.kind !== 'mineral')) {
          const m = marks(o);
          for (let i = 1; i < m.length; i++) {
            const [[a, ta], [b, tb]] = [m[i - 1]!, m[i]!];
            if (!(a < yard && yard < b)) continue;
            const by = ta + ((tb - ta) * (yard - a)) / (b - a);
            for (const d of [-DAY, 0, DAY]) expect(by + d > c.arrive! && by + d < c.depart!, `${o.name} by ${g.name} at ${c.name}`).toBe(false);
          }
        }
      }
    }
    expect(stood).toBeGreaterThan(6);
  });
});
