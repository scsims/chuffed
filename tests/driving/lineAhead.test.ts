import { describe, expect, it } from 'vitest';
import { gradeText, lineAhead } from '../../src/sim';
import { generateNetwork } from '../../src/world';

describe('the line ahead', () => {
  it('measures the way to a place along the line, and how it rises and falls on the way', () => {
    const n = generateNetwork(1930);
    const start = n.starts.down;
    for (const d of [150, 2400, 7000]) {
      const to = n.track.move(start, d).position;
      const ahead = lineAhead(n.track, start, start.dir, 10_000, to);
      expect(ahead.distance).toBeCloseTo(d, 3);
      // The stretches run on from each other, and the profile's height is what they rise and fall.
      let at = 0;
      let h = 0;
      for (const s of ahead.stretches) {
        expect(s.from).toBeCloseTo(at, 6);
        at += s.length;
        h += s.grade * s.length;
      }
      expect(ahead.profile.at(-1)![1]).toBeCloseTo(h, 6);
      expect(at).toBeCloseTo(10_000, 3);
    }
    // Going the other way, the same line falls where it rose; and a place behind isn't ahead.
    const mid = n.track.move(start, 3000).position;
    const on = lineAhead(n.track, mid, mid.dir, 1000);
    const back = lineAhead(n.track, n.track.move(mid, 1000).position, (-mid.dir) as 1 | -1, 1000, n.track.move(mid, 2000).position);
    expect(back.profile.at(-1)![1]).toBeCloseTo(-on.profile.at(-1)![1], 6);
    expect(back.distance).toBe(null);
  });

  it('gives gradients as the railway did', () => {
    expect(gradeText(1 / 100)).toBe('1 in 100 up');
    expect(gradeText(-1 / 264)).toBe('1 in 264 down');
    expect(gradeText(0.0002)).toBe('level');
  });
});
