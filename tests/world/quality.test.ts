import { describe, expect, it } from 'vitest';
import { wantsLight } from '../../src/render/quality';

describe('the light picture', () => {
  it('is for phones, unless the address says otherwise', () => {
    expect(wantsLight('', true)).toBe(true);
    expect(wantsLight('?seed=7', false)).toBe(false);
    expect(wantsLight('?light=1', false)).toBe(true);
    expect(wantsLight('?light=0', true)).toBe(false);
  });
});
