import type { Track, TrackPosition } from '../sim';
import { poseAlong } from '../sim';
import type { GameDate } from './calendar';
import type { Vec2 } from './city';

/**
 * Where the leaves come down on the rails in autumn, and the wheels roll
 * them to a black film as slippery as soap: beside the trees, and worst in
 * cuttings, where they've nowhere to blow away to.
 */

/** When they're down. */
export const leavesDown = (d: GameDate) => d.month === 10 || d.month === 11;

/** A tree sheds this far, m; and it takes so many of them near by, fewer in a cutting. */
const REACH = 16;
const ENOUGH = { open: 3, cutting: 1 };
/** A wood's edge is kept back from the line; from this far off to either side its leaves still blow down on it, m. */
const WOODS = [-42, -30, 30, 42];
/** Looked at every so often along the line, m. */
const STEP = 12;
/** A cutting: the ground this much over the rails, so far to either side, m. */
const SIDE = { rise: 2, off: 12 };

export class LeafFall {
  /** The leafy lengths of each piece of track, by its number. */
  private readonly lengths = new Map<TrackPosition['seg'], Array<{ from: number; to: number }>>();
  /** How much of the railway it is, m. */
  readonly total: number = 0;

  constructor(track: Track, trees: readonly Vec2[], ground: (x: number, z: number) => number, woods: (x: number, z: number) => boolean = () => false) {
    const cells = new Map<string, Vec2[]>();
    const cell = (x: number, z: number) => `${Math.floor(x / REACH)},${Math.floor(z / REACH)}`;
    for (const t of trees) {
      const key = cell(t.x, t.z);
      const there = cells.get(key);
      if (there) there.push(t);
      else cells.set(key, [t]);
    }
    const near = (x: number, z: number) => {
      let n = 0;
      for (const dx of [-REACH, 0, REACH]) for (const dz of [-REACH, 0, REACH]) for (const t of cells.get(cell(x + dx, z + dz)) ?? []) if (Math.hypot(t.x - x, t.z - z) < REACH) n++;
      return n;
    };
    for (const seg of track.segments) {
      const n = Math.max(1, Math.ceil(seg.length / STEP));
      const out: Array<{ from: number; to: number }> = [];
      for (let i = 0; i < n; i++) {
        const p = poseAlong(seg.geometry, (seg.length * (i + 0.5)) / n);
        const [nx, nz] = [-Math.sin(p.heading), Math.cos(p.heading)];
        const wooded = WOODS.some((d) => woods(p.x + nx * d, p.z + nz * d));
        const count = wooded ? ENOUGH.open : near(p.x, p.z);
        if (count < ENOUGH.cutting) continue;
        const [ox, oz] = [nx * SIDE.off, nz * SIDE.off];
        const cutting = Math.min(ground(p.x + ox, p.z + oz), ground(p.x - ox, p.z - oz)) > p.y + SIDE.rise;
        if (count < (cutting ? ENOUGH.cutting : ENOUGH.open)) continue;
        const [from, to] = [(seg.length * i) / n, (seg.length * (i + 1)) / n];
        const last = out[out.length - 1];
        if (last && last.to >= from - 0.01) last.to = to;
        else out.push({ from, to });
        this.total += to - from;
      }
      if (out.length) this.lengths.set(seg.id, out);
    }
  }

  /** Whether they lie on the rails there. */
  on({ seg, s }: TrackPosition): boolean {
    return this.lengths.get(seg)?.some((l) => s >= l.from && s <= l.to) ?? false;
  }
}
