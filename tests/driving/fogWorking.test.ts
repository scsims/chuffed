import { describe, expect, it } from 'vitest';
import { buildYardBox, engineAtFront, FogWorking, CRAB, Railway } from '../../src/sim';
import { generateNetwork } from '../../src/world';

const DT = 1 / 30;

/** An engine run past a yard's Down distant, one way or the other, with the arm as it is: how many times the detonators went off. */
function past({ fog, off = false, back = false }: { fog: number; off?: boolean; back?: boolean }) {
  const n = generateNetwork(1930);
  const railway = new Railway(n.track);
  const { box } = buildYardBox(railway, n.yards[0]!.layout, 'the yard');
  const working = new FogWorking(railway, [box]);
  const distant = working.distants.find((d) => d.signal.name.startsWith('Down'))!.signal;
  if (off) {
    for (const l of box.lever(distant.lever).requires ?? []) expect(box.pull(l.lever, l.state).ok).toBe(true);
    expect(box.pull(distant.lever, 'reverse').ok).toBe(true);
  }
  const at = n.track.move({ ...distant.at, dir: (distant.at.dir * (back ? 1 : -1)) as 1 | -1 }, 30).position;
  const train = railway.placeRake({ ...at, dir: distant.at.dir }, engineAtFront(CRAB, 'LMS 1').map((c) => [c.spec, c.label]));
  for (const v of train) v.velocity = back ? -10 : 10;
  let bangs = 0;
  for (let t = 0; t < 8; t += DT) {
    railway.step(DT);
    working.update(fog);
    bangs += working.drainEvents().length;
  }
  return bangs;
}

describe('fog working', () => {
  it('has detonators down at a distant at caution, for an engine coming up to it', () => {
    expect(past({ fog: 0.8 })).toBe(1);
  });
  it('has them up again with the arm off, for one going the other way, and in clear weather', () => {
    expect(past({ fog: 0.8, off: true })).toBe(0);
    expect(past({ fog: 0.8, back: true })).toBe(0);
    expect(past({ fog: 0.2 })).toBe(0);
  });
});
