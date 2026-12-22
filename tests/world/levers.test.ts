import { describe, expect, it } from 'vitest';
import { settle } from '../../src/ui/levers';

describe('a handle on the screen', () => {
  it('stays within its travel, and drops into a notch it’s by', () => {
    expect(settle(1.4, 0, 1, [0])).toBe(1);
    expect(settle(-3, -1, 1, [0])).toBe(-1);
    expect(settle(0.03, 0, 1, [0])).toBe(0);
    expect(settle(-0.05, -1, 1, [0])).toBe(0);
    expect(settle(0.2, -1, 1, [0])).toBe(0.2);
  });
});
