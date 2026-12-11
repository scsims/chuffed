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

describe('engine names', () => {
  it('reads the name after a named engine number', () => {
    expect(parseLabel('LMS 5552 Silver Jubilee')).toEqual({ owner: 'LMS', number: '5552', railway: true, name: 'Silver Jubilee' });
    expect(parseLabel('LMS 6125 3rd Carabinier')).toMatchObject({ number: '6125', name: '3rd Carabinier' });
  });

  it('leaves unnamed stock without one', () => {
    expect(parseLabel('LMS 4027').name).toBeUndefined();
    expect(parseLabel('LMS tender 5552')).toEqual({ owner: 'LMS', number: '5552', railway: true });
  });
});
