import type { Railway } from '../rolling/Railway';
import type { PointsId, TrackPosition } from '../track/Track';
import { SignalBox, type SignalBoxSpec } from './SignalBox';
import { Signalman, type RouteSpec, type SignalmanOptions } from './Signalman';

/**
 * A fishing port's box, for its quay siding: facing points on the Up main,
 * so a train for the quay runs straight in; and a crossover just east of
 * them, so what's loaded there comes out along the Up main for a train's
 * length and over it on to the Down. (Off a branch's Down main, the two lines'
 * names change places.)
 *
 *   Lever  Colour  Works                          Locking: reversed requires
 *     1    yellow  Down distant                   2 reversed
 *     2    red     Down home                      6 normal
 *     3    yellow  Up distant                     4 reversed
 *     4    red     Up home                        5, 7 normal
 *     5    black   Quay points                    –
 *     6    black   Crossover, Down end            –
 *     7    black   Crossover, Up end              6 reversed
 *     8    red     Up home to the quay (small)    5 reversed; 7, 9 normal
 *     9    red     Exit (small arm)               5, 6, 7 reversed; 2, 4, 8 normal
 */
export interface QuayJunction {
  points: PointsId;
  crossover: { down: PointsId; up: PointsId };
  /** (No distants close by a terminus, where everything's stopping or starting.) */
  sites: { downDistant?: TrackPosition; downHome: TrackPosition; upDistant?: TrackPosition; upHome: TrackPosition; exit: TrackPosition };
  /** The siding's off the Down, and it's all the other way about: 'Up' for Down throughout, and Down for Up. */
  offDown?: boolean;
  /** Along the line: the Up home to in past the exit signal; and from there out over the crossover, m. */
  inward: number;
  outward: number;
  /** The description of a train that's for the quay. */
  via: string;
  /** Where the box stands. */
  box: { x: number; z: number; heading: number };
}

/** Clear on the Down beyond the crossover before he lets a train out: room for it short of the next box's home, m. */
const OUT_CLEAR = 130;

const linesOf = (j: QuayJunction) => (j.offDown ? { down: 'Up', up: 'Down' } : { down: 'Down', up: 'Up' });

export function quayBoxSpec(j: QuayJunction, name: string): SignalBoxSpec {
  const n = (lever: number) => ({ lever, state: 'normal' as const });
  const r = (lever: number) => ({ lever, state: 'reverse' as const });
  const { down, up } = linesOf(j);
  const { downDistant, upDistant } = j.sites;
  return {
    name,
    levers: [
      ...(downDistant ? [{ number: 1, kind: 'distant' as const, name: `${down} distant`, requires: [r(2)] }] : []),
      { number: 2, kind: 'stop', name: `${down} home`, requires: [n(6)] },
      ...(upDistant ? [{ number: 3, kind: 'distant' as const, name: `${up} distant`, requires: [r(4)] }] : []),
      { number: 4, kind: 'stop', name: `${up} home`, requires: [n(5), n(7)] },
      { number: 5, kind: 'points', name: 'Quay points', points: j.points },
      { number: 6, kind: 'points', name: `Crossover, ${down} end`, points: j.crossover.down },
      { number: 7, kind: 'points', name: `Crossover, ${up} end`, points: j.crossover.up, requires: [r(6)] },
      { number: 8, kind: 'stop', name: `${up} home to the quay`, requires: [r(5), n(7), n(9)] },
      { number: 9, kind: 'stop', name: 'Exit', requires: [r(5), r(6), r(7), n(2), n(4), n(8)] },
    ],
    signals: [
      ...(downDistant ? [{ lever: 1, kind: 'distant' as const, name: `${down} distant`, at: downDistant }] : []),
      { lever: 2, kind: 'stop', name: `${down} home`, at: j.sites.downHome },
      ...(upDistant ? [{ lever: 3, kind: 'distant' as const, name: `${up} distant`, at: upDistant }] : []),
      { lever: 4, kind: 'stop', name: `${up} home`, at: j.sites.upHome, appliesWhen: { points: j.points, setting: 'normal' } },
      { lever: 8, kind: 'stop', name: `${up} home to the quay`, at: j.sites.upHome, smallArm: true, appliesWhen: { points: j.points, setting: 'reverse' } },
      { lever: 9, kind: 'stop', name: 'Exit', at: j.sites.exit, smallArm: true },
    ],
  };
}

export function quayBoxRoutes(j: QuayJunction): RouteSpec[] {
  const n = (lever: number) => ({ lever, state: 'normal' as const });
  const r = (lever: number) => ({ lever, state: 'reverse' as const });
  const { down, up } = linesOf(j);
  return [
    { name: `${down} main through`, entrance: 2, levers: [n(6), r(2), ...(j.sites.downDistant ? [r(1)] : [])], call: { approach: 1100 }, clearAhead: 400, releaseAfter: 60 },
    { name: `${up} main through`, entrance: 4, levers: [n(5), n(7), r(4), ...(j.sites.upDistant ? [r(3)] : [])], call: { approach: 1100 }, clearAhead: 400, releaseAfter: 120, notVia: j.via },
    { name: `${up} main to the quay`, entrance: 8, levers: [n(7), r(5), r(8)], call: { approach: 700 }, clearAhead: j.inward, releaseAfter: j.inward, via: j.via },
    { name: `Quay to the ${down} main`, entrance: 9, levers: [r(5), r(6), r(7), r(9)], call: 'whistle', clearAhead: j.outward + OUT_CLEAR, releaseAfter: j.outward },
  ];
}

export function buildQuayBox(railway: Railway, j: QuayJunction, name: string, options: SignalmanOptions = {}): { box: SignalBox; signalman: Signalman } {
  const box = new SignalBox(railway, quayBoxSpec(j, name));
  return { box, signalman: new Signalman(box, quayBoxRoutes(j), options) };
}
