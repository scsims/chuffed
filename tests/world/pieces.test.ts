import { describe, expect, it } from 'vitest';
import { generateNetwork, sampleTrack } from '../../src/world';
import { cityInPieces, generateCity } from '../../src/world/city';
import { atOnce, inPieces, type Pieces } from '../../src/world/pieces';
import { townOptions } from '../../src/world/towns';

describe('long work in pieces', () => {
  it('comes out the same, breathing between them', async () => {
    const work = function* (): Pieces<number[]> {
      const out: number[] = [];
      for (let i = 0; i < 4; i++) {
        yield;
        out.push(i);
      }
      return out;
    };
    let breaths = 0;
    expect(await inPieces(work(), async () => void breaths++)).toEqual(atOnce(work()));
    expect(breaths).toBe(4);
  });

  it('builds a town the same, though another’s built between its pieces', () => {
    const seed = 1934;
    const n = generateNetwork(seed, 'coast');
    const [a, b] = townOptions(n, seed, [...sampleTrack(n.track), ...n.reserved]);
    const [one, two] = [cityInPieces(a!), cityInPieces(b!)];
    let [x, y] = [one.next(), two.next()];
    while (!x.done || !y.done) {
      if (!x.done) x = one.next();
      if (!y.done) y = two.next();
    }
    expect(x.value).toEqual(generateCity(a!));
    expect(y.value).toEqual(generateCity(b!));
  });
});
