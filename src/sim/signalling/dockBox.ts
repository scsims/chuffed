import type { Railway } from '../rolling/Railway';
import type { PointsId, TrackPosition } from '../track/Track';
import { SignalBox, type SignalBoxSpec } from './SignalBox';
import { Signalman, type RouteSpec, type SignalmanOptions } from './Signalman';

/**
 * A dock junction's box: the single connection off the Up main down to the
 * quays, trailing for the traffic, so a train for the docks runs by it,
 * stops clear, and sets back in.
 *
 *   Lever  Colour  Works                   Locking: reversed requires
 *     1    yellow  Up distant              2 reversed
 *     2    red     Up home                 4 normal
 *     3    red     Disc: Up main to docks  4 reversed; 2, 5 normal
 *     4    black   Dock connection         –
 *     5    red     Dock exit (small arm)   4 reversed; 2, 3 normal
 *     6    white   Spare
 *
 * The Down main runs by untouched: there's no way across to it here.
 */
export interface DockJunction {
  points: PointsId;
  sites: { upDistant: TrackPosition; upHome: TrackPosition; disc: TrackPosition; exit: TrackPosition };
  /** From the exit signal to the connection's toe, and from the toe to the disc, m. */
  exitToToe: number;
  toeToDisc: number;
  /** Where the box stands. */
  box: { x: number; z: number; heading: number };
}

/** Clear beyond the dock exit signal, m: the train's way out on to the Up main, and a margin beyond. */
const OUT_CLEAR = 450;

export function dockBoxSpec(j: DockJunction, name: string): SignalBoxSpec {
  return {
    name,
    levers: [
      { number: 1, kind: 'distant', name: 'Up distant', requires: [{ lever: 2, state: 'reverse' }] },
      { number: 2, kind: 'stop', name: 'Up home', requires: [{ lever: 4, state: 'normal' }] },
      {
        number: 3,
        kind: 'shunt',
        name: 'Up main to docks disc',
        requires: [
          { lever: 4, state: 'reverse' },
          { lever: 2, state: 'normal' },
          { lever: 5, state: 'normal' },
        ],
      },
      { number: 4, kind: 'points', name: 'Dock connection', points: j.points },
      {
        number: 5,
        kind: 'stop',
        name: 'Dock exit',
        requires: [
          { lever: 4, state: 'reverse' },
          { lever: 2, state: 'normal' },
          { lever: 3, state: 'normal' },
        ],
      },
      { number: 6, kind: 'spare', name: 'Spare' },
    ],
    signals: [
      { lever: 1, kind: 'distant', name: 'Up distant', at: j.sites.upDistant },
      { lever: 2, kind: 'stop', name: 'Up home', at: j.sites.upHome },
      { lever: 3, kind: 'shunt', name: 'Up main to docks disc', at: j.sites.disc, appliesWhen: { points: j.points, setting: 'reverse' } },
      { lever: 5, kind: 'stop', name: 'Dock exit', at: j.sites.exit, smallArm: true },
    ],
  };
}

export function dockBoxRoutes(j: DockJunction): RouteSpec[] {
  return [
    {
      name: 'Up main into the docks',
      entrance: 3,
      levers: [
        { lever: 4, state: 'reverse' },
        { lever: 3, state: 'reverse' },
      ],
      call: 'whistle',
      clearAhead: 0,
      // In past the exit signal.
      releaseAfter: j.toeToDisc + j.exitToToe + 10,
    },
    {
      name: 'Docks to Up main',
      entrance: 5,
      levers: [
        { lever: 4, state: 'reverse' },
        { lever: 5, state: 'reverse' },
      ],
      call: 'whistle',
      clearAhead: OUT_CLEAR,
      releaseAfter: j.exitToToe + 10,
    },
    {
      name: 'Up main through',
      entrance: 2,
      levers: [
        { lever: 4, state: 'normal' },
        { lever: 2, state: 'reverse' },
        { lever: 1, state: 'reverse' },
      ],
      call: { approach: 700 },
      clearAhead: 600,
      releaseAfter: 130,
    },
  ];
}

export function buildDockBox(railway: Railway, j: DockJunction, name: string, options: SignalmanOptions = {}): { box: SignalBox; signalman: Signalman } {
  const box = new SignalBox(railway, dockBoxSpec(j, name));
  return { box, signalman: new Signalman(box, dockBoxRoutes(j), options) };
}
