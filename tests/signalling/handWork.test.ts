import { describe, expect, it } from 'vitest';
import { buildBlackbrook, buildSmallYard, Railway, workPoints, workSignal } from '../../src/sim';

function setup() {
  const yard = buildSmallYard();
  const railway = new Railway(yard.track);
  const { box } = buildBlackbrook(railway, yard);
  return { yard, railway, box };
}

describe('working points and signals by hand', () => {
  it('throws hand points and back', () => {
    const { railway, box, yard } = setup();
    expect(workPoints(railway, [box], 'P1')).toMatchObject({ ok: true });
    expect(yard.track.points('P1').setting).toBe('reverse');
    workPoints(railway, [box], 'P1');
    expect(yard.track.points('P1').setting).toBe('normal');
  });

  it('works box points by their lever, as the interlocking allows', () => {
    const { railway, box, yard } = setup();
    // The trap's lever needs the connection reversed first.
    expect(workPoints(railway, [box], 'T6')).toMatchObject({ ok: false });
    expect(workPoints(railway, [box], 'P5')).toMatchObject({ ok: true });
    expect(box.lever(5).state).toBe('reverse');
    expect(workPoints(railway, [box], 'T6')).toMatchObject({ ok: true });
    expect(yard.track.points('T6').setting).toBe('normal');
  });

  it('clears a signal only when its locking allows, and puts it back', () => {
    const { railway, box } = setup();
    const exit = box.signal(7);
    expect(workSignal(box, exit).ok).toBe(false);
    workPoints(railway, [box], 'P5');
    workPoints(railway, [box], 'T6');
    expect(workSignal(box, exit)).toMatchObject({ ok: true });
    expect(box.aspect(exit)).toBe('clear');
    workSignal(box, exit);
    expect(box.aspect(exit)).toBe('danger');
  });
});
