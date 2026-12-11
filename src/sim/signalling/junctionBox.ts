import type { Railway } from '../rolling/Railway';
import type { DoubleJunction } from '../track/layouts/doubleJunction';
import { SignalBox, type SignalBoxSpec } from './SignalBox';
import { Signalman, type RouteSpec, type SignalmanOptions } from './Signalman';

/**
 * The box at a double junction.
 *
 *   Lever  Colour  Works                          Locking: reversed requires
 *     1    yellow  Down distant                   2 reversed
 *     2    red     Down main home (bracket)       4, 6 normal
 *     3    red     Down branch home (bracket)     4 reversed
 *     4    black   P1, facing points              –
 *     5    black   P2, trailing points            –
 *     6    red     Branch Up home                 5 reversed; 2 normal
 *     7    yellow  Branch Up distant              6 reversed
 *     8    red     Up main home                   5 normal
 *     9    yellow  Up main distant                8 reversed
 *    10    white   Spare
 *
 * The Down home is a bracket signal: two arms side by side, the taller for
 * the main, the other for the branch, each only reading when P1 lies its
 * way. The Down distant can only come off for the main: a branch train
 * finds it at caution and slows for the turnout. Locking 2 against 6 keeps
 * a Down main train and a branch Up train off the diamond together.
 *
 * The signalman sets each Down train's route from its description: main or
 * branch.
 */
export function junctionBoxSpec(j: DoubleJunction, name: string): SignalBoxSpec {
  const { facing, trailing } = j.points;
  const { sites } = j;
  return {
    name,
    levers: [
      { number: 1, kind: 'distant', name: 'Down distant', requires: [{ lever: 2, state: 'reverse' }] },
      {
        number: 2,
        kind: 'stop',
        name: 'Down main home',
        requires: [
          { lever: 4, state: 'normal' },
          { lever: 6, state: 'normal' },
        ],
      },
      { number: 3, kind: 'stop', name: 'Down branch home', requires: [{ lever: 4, state: 'reverse' }] },
      { number: 4, kind: 'points', name: `${facing}, facing points`, points: facing },
      { number: 5, kind: 'points', name: `${trailing}, trailing points`, points: trailing },
      {
        number: 6,
        kind: 'stop',
        name: 'Branch Up home',
        requires: [
          { lever: 5, state: 'reverse' },
          { lever: 2, state: 'normal' },
        ],
      },
      { number: 7, kind: 'distant', name: 'Branch Up distant', requires: [{ lever: 6, state: 'reverse' }] },
      { number: 8, kind: 'stop', name: 'Up main home', requires: [{ lever: 5, state: 'normal' }] },
      { number: 9, kind: 'distant', name: 'Up main distant', requires: [{ lever: 8, state: 'reverse' }] },
      { number: 10, kind: 'spare', name: 'Spare' },
    ],
    signals: [
      { lever: 1, kind: 'distant', name: 'Down distant', at: sites.downDistant },
      { lever: 2, kind: 'stop', name: 'Down main home', at: sites.downHome, bracket: 'main', appliesWhen: { points: facing, setting: 'normal' } },
      { lever: 3, kind: 'stop', name: 'Down branch home', at: sites.downHome, bracket: 'branch', appliesWhen: { points: facing, setting: 'reverse' } },
      { lever: 6, kind: 'stop', name: 'Branch Up home', at: sites.branchHome },
      { lever: 7, kind: 'distant', name: 'Branch Up distant', at: sites.branchDistant },
      { lever: 8, kind: 'stop', name: 'Up main home', at: sites.upHome },
      { lever: 9, kind: 'distant', name: 'Up main distant', at: sites.upDistant },
    ],
  };
}

/** The routes the signalman sets, each when a train for it approaches. */
export function junctionBoxRoutes(): RouteSpec[] {
  return [
    {
      name: 'Down main',
      entrance: 2,
      levers: [
        { lever: 4, state: 'normal' },
        { lever: 2, state: 'reverse' },
        { lever: 1, state: 'reverse' },
      ],
      call: { approach: 1100 },
      clearAhead: 400,
      releaseAfter: 120,
      via: 'main',
    },
    {
      name: 'Down main to the branch',
      entrance: 3,
      levers: [
        { lever: 4, state: 'reverse' },
        { lever: 3, state: 'reverse' },
      ],
      call: { approach: 1100 },
      clearAhead: 400,
      releaseAfter: 120,
      via: 'branch',
    },
    {
      name: 'Branch to the Up main',
      entrance: 6,
      levers: [
        { lever: 5, state: 'reverse' },
        { lever: 6, state: 'reverse' },
        { lever: 7, state: 'reverse' },
      ],
      call: { approach: 1000 },
      clearAhead: 300,
      releaseAfter: 160,
    },
    {
      name: 'Up main',
      entrance: 8,
      levers: [
        { lever: 5, state: 'normal' },
        { lever: 8, state: 'reverse' },
        { lever: 9, state: 'reverse' },
      ],
      call: { approach: 1100 },
      clearAhead: 300,
      releaseAfter: 120,
    },
  ];
}

export function buildJunctionBox(railway: Railway, j: DoubleJunction, name: string, options: SignalmanOptions = {}): { box: SignalBox; signalman: Signalman } {
  const box = new SignalBox(railway, junctionBoxSpec(j, name));
  return { box, signalman: new Signalman(box, junctionBoxRoutes(), options) };
}
