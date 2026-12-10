import { describe, expect, it } from 'vitest';
import { parseLabel, townOf } from '../../src/render/livery';

describe('vehicle labels', () => {
  it('splits a private owner from the wagon number', () => {
    expect(parseLabel('Ashworth Coal Co. 112')).toEqual({ owner: 'Ashworth Coal Co.', number: '112', railway: false });
  });

  it('knows the railway own stock', () => {
    expect(parseLabel('LMS 304512')).toEqual({ owner: 'LMS', number: '304512', railway: true });
    expect(parseLabel('LMS brake van 284110')).toMatchObject({ number: '284110', railway: true });
  });

  it('numbers stock nobody named, the same each time', () => {
    const a = parseLabel('LMS 20T brake van #12');
    expect(a.railway).toBe(true);
    expect(a.number).toMatch(/^\d{6}$/);
    expect(parseLabel('LMS 20T brake van #12')).toEqual(a);
  });

  it('gives an owner one home town', () => {
    expect(townOf('Ashworth Coal Co.')).toBe(townOf('Ashworth Coal Co.'));
    expect(townOf('Ashworth Coal Co.')).toMatch(/^[A-Z]+$/);
  });
});
