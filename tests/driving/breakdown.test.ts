import { describe, expect, it } from 'vitest';
import { dayTimetable, generateNetwork, playerDuties } from '../../src/world';
import { workBreakdown } from './assistance';

describe('an engine failed on the road', () => {
  it.each([
    [42, 'mill'],
    [7, 'wakes'],
  ] as const)('is gone out to, let in to the section, and its train pushed into the platform (seed %i, %s)', (seed, region) => {
    const n = generateNetwork(seed, region);
    const day = dayTimetable(n);
    const duty = playerDuties(n, day).find((d) => d.id === 'breakdown')!;
    // The train itself, and those that'd have come up behind it, don't run as booked.
    expect(duty.replaces).toContain(duty.failed!.train.id);
    const r = workBreakdown(n, day, duty);
    expect(r.trouble).toEqual([]);
    // Told once, by the one box.
    expect(r.said).toHaveLength(1);
    expect(r.done).toEqual([true, true]);
    expect(r.finished).toBe(true);
    expect(r.roughShunts).toBe(0);
  }, 300_000);
});
