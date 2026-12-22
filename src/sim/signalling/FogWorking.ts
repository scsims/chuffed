import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox, SignalSpec } from './SignalBox';

/**
 * Fog working. When it's too thick to see the arms, the platelayers are
 * called out as fogmen, one to each distant signal, with a brazier and a
 * box of detonators. While the arm's at caution he has two on the rail: an
 * engine going over them sets them off, and its driver knows to look for
 * the home at danger without having seen the distant. With the arm off, he
 * takes them up again, and there's nothing to hear.
 */

/** Fog this thick, 0 to 1, and the men are called out; they're stood down again when it's thinned to rather less. */
export const FOGMEN_OUT = 0.4;
const STOOD_DOWN = 0.3;
/** The two are this far apart on the rail, m: ten yards. */
export const DETONATORS_APART = 9;

/** An engine's gone over a fogman's detonators. */
export interface Detonation {
  box: SignalBox;
  signal: SignalSpec;
  engine: Vehicle;
}

export class FogWorking {
  out = false;
  private readonly posts: Array<{ box: SignalBox; signal: SignalSpec }>;
  private readonly was = new Map<Vehicle, { seg: number; s: number }>();
  private events: Detonation[] = [];

  constructor(
    readonly railway: Railway,
    boxes: readonly SignalBox[],
  ) {
    this.posts = boxes.flatMap((box) => box.signals.filter((s) => s.kind === 'distant').map((signal) => ({ box, signal })));
  }

  /** Where the men stand. */
  get distants(): ReadonlyArray<{ box: SignalBox; signal: SignalSpec }> {
    return this.posts;
  }

  drainEvents(): Detonation[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Call each step, after the railway has stepped, with how thick the fog is, 0 to 1. */
  update(fog: number): void {
    this.out = fog >= (this.out ? STOOD_DOWN : FOGMEN_OUT);
    if (!this.out) return void this.was.clear();
    for (const v of this.railway.vehicles) {
      if (!v.engine) continue;
      const { seg, s } = v.position;
      const before = this.was.get(v);
      this.was.set(v, { seg, s });
      if (!before || before.seg !== seg || before.s === s) continue;
      const way = s > before.s ? 1 : -1;
      for (const { box, signal } of this.posts) {
        const { at } = signal;
        if (at.seg !== seg || at.dir !== way || (before.s - at.s) * way >= 0 || (s - at.s) * way < 0) continue;
        if (box.aspect(signal) === 'caution') this.events.push({ box, signal, engine: v });
      }
    }
  }
}
