import type { Railway } from '../rolling/Railway';
import type { SegmentId, TrackPosition } from '../track/Track';
import { SignalBox, type SignalBoxSpec } from './SignalBox';
import { Signalman, type RouteSpec, type SignalmanOptions } from './Signalman';

/**
 * A swing bridge on the main line, and the box that guards it.
 *
 *   Lever  Colour  Works                     Locking: reversed requires
 *     1    yellow  Down distant              2 reversed
 *     2    red     Down home                 3 normal
 *     3    blue    The bolts holding the span  –
 *     4    red     Up home                   3 normal
 *     5    yellow  Up distant                4 reversed
 *
 * The span's held shut by bolts shot into the piers. While a home's off its
 * lever holds 3 normal, so the bolts can't be drawn; they can't be while
 * anything's between the homes, either; and they can't be shot again till
 * the span is right round and in line. So a signal only ever comes off over
 * a span shut and bolted, and the span never moves under a train.
 *
 * The bridgeman works lever 3 and the span himself, when a ship wants it;
 * the signals come off for each train as it nears, as at any other box.
 */
export interface SwingBridgeLayout {
  sites: { downDistant: TrackPosition; downHome: TrackPosition; upHome: TrackPosition; upDistant: TrackPosition };
  /** From one home to the other along the line, m. */
  between: number;
  /** Where the cabin is. */
  box: { x: number; z: number; heading: number };
}

const BOLTS = 3;
/** The span's swing, shut to open, s; and drawing or shooting the bolts. */
export const SWING_SECONDS = 75;
export const BOLT_SECONDS = 6;

export type BridgeState = 'shut' | 'drawing the bolts' | 'opening' | 'open' | 'closing' | 'shooting the bolts';

export class SwingBridge {
  readonly box: SignalBox;
  readonly signalman: Signalman;
  state: BridgeState = 'shut';
  /** How far round the span is: 0 in line for the trains, 1 right across for the ships. */
  turn = 0;
  /** A ship wants it open, and the bridgeman's content to. */
  wanted = false;
  private timer = 0;
  private readonly guarded: Array<{ seg: SegmentId; lo: number; hi: number }> = [];

  constructor(
    private readonly railway: Railway,
    layout: SwingBridgeLayout,
    name: string,
    options: SignalmanOptions = {},
  ) {
    for (const home of [layout.sites.downHome, layout.sites.upHome]) {
      railway.track.walk(home.seg, home.s, home.dir, layout.between, (span) => {
        this.guarded.push({ seg: span.seg, lo: Math.min(span.from, span.to), hi: Math.max(span.from, span.to) });
      });
    }
    this.box = new SignalBox(railway, this.boxSpec(layout, name));
    this.signalman = new Signalman(this.box, routes(layout.between), options);
  }

  /** Whether anything's on the line between the homes. */
  occupied(): boolean {
    return this.railway.vehicles.some((v) => this.guarded.some((g) => g.seg === v.position.seg && v.position.s + v.halfLength > g.lo && v.position.s - v.halfLength < g.hi));
  }

  /** Call each step, as the signalman's `update`. */
  update(dt: number): void {
    switch (this.state) {
      case 'shut':
        // Not while there's a road set over it, or being set: the locking would stop him anyway.
        if (!this.wanted || this.signalman.activeRoutes.length > 0) return;
        if (!this.box.pull(BOLTS, 'reverse').ok) return;
        this.next('drawing the bolts');
        return;
      case 'drawing the bolts':
        if (this.after(dt, BOLT_SECONDS)) this.next('opening');
        return;
      case 'opening':
        this.turn = Math.min(1, this.turn + dt / SWING_SECONDS);
        if (this.turn === 1) this.next('open');
        return;
      case 'open':
        if (!this.wanted) this.next('closing');
        return;
      case 'closing':
        this.turn = Math.max(0, this.turn - dt / SWING_SECONDS);
        if (this.turn === 0) this.next('shooting the bolts');
        return;
      case 'shooting the bolts':
        if (this.after(dt, BOLT_SECONDS) && this.box.pull(BOLTS, 'normal').ok) this.next('shut');
    }
  }

  private next(state: BridgeState): void {
    this.state = state;
    this.timer = 0;
  }

  private after(dt: number, seconds: number): boolean {
    this.timer += dt;
    return this.timer >= seconds;
  }

  private boxSpec(layout: SwingBridgeLayout, name: string): SignalBoxSpec {
    const { sites } = layout;
    return {
      name,
      levers: [
        { number: 1, kind: 'distant', name: 'Down distant', requires: [{ lever: 2, state: 'reverse' }] },
        { number: 2, kind: 'stop', name: 'Down home', requires: [{ lever: BOLTS, state: 'normal' }] },
        {
          number: BOLTS,
          kind: 'lock',
          name: 'Bridge bolts',
          held: (to) => {
            if (to === 'reverse') return this.occupied() ? "there's a train on the bridge" : null;
            return this.turn > 0 ? "the bridge isn't shut" : null;
          },
        },
        { number: 4, kind: 'stop', name: 'Up home', requires: [{ lever: BOLTS, state: 'normal' }] },
        { number: 5, kind: 'distant', name: 'Up distant', requires: [{ lever: 4, state: 'reverse' }] },
      ],
      signals: [
        { lever: 1, kind: 'distant', name: 'Down distant', at: sites.downDistant },
        { lever: 2, kind: 'stop', name: 'Down home', at: sites.downHome },
        { lever: 4, kind: 'stop', name: 'Up home', at: sites.upHome },
        { lever: 5, kind: 'distant', name: 'Up distant', at: sites.upDistant },
      ],
    };
  }
}

function routes(between: number): RouteSpec[] {
  return [
    { name: 'Down main over the bridge', home: 2, distant: 1 },
    { name: 'Up main over the bridge', home: 4, distant: 5 },
  ].map(({ name, home, distant }) => ({
    name,
    entrance: home,
    levers: [
      { lever: BOLTS, state: 'normal' as const },
      { lever: home, state: 'reverse' as const },
      { lever: distant, state: 'reverse' as const },
    ],
    call: { approach: 1100 },
    clearAhead: between,
    releaseAfter: between,
  }));
}
