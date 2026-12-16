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
 *
 * At a single lead lever 10 works the lead, where the branch's two lines
 * become one: the branch Down home needs it normal, the branch Up home
 * reversed.
 */
export function junctionBoxSpec(j: DoubleJunction, name: string): SignalBoxSpec {
  const { facing, trailing, lead } = j.points;
  const { sites } = j;
  const leadFor = (state: 'normal' | 'reverse') => (lead ? [{ lever: 10, state }] : []);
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
      { number: 3, kind: 'stop', name: 'Down branch home', requires: [{ lever: 4, state: 'reverse' }, ...leadFor('normal')] },
      { number: 4, kind: 'points', name: `${facing}, facing points`, points: facing },
      { number: 5, kind: 'points', name: `${trailing}, trailing points`, points: trailing },
      {
        number: 6,
        kind: 'stop',
        name: 'Branch Up home',
        requires: [
          { lever: 5, state: 'reverse' },
          { lever: 2, state: 'normal' },
          ...leadFor('reverse'),
        ],
      },
      { number: 7, kind: 'distant', name: 'Branch Up distant', requires: [{ lever: 6, state: 'reverse' }] },
      { number: 8, kind: 'stop', name: 'Up main home', requires: [{ lever: 5, state: 'normal' }] },
      { number: 9, kind: 'distant', name: 'Up main distant', requires: [{ lever: 8, state: 'reverse' }] },
      lead ? { number: 10, kind: 'points', name: `${lead}, lead points`, points: lead } : { number: 10, kind: 'spare', name: 'Spare' },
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

/**
 * The routes the signalman sets, each when a train for it approaches. At a
 * passenger junction a train described 'branch' goes to the branch, any
 * other the main. At a single lead to a works (`branch` its description,
 * `lead` true) only a train for the works goes in, and the lead's set for
 * each way.
 */
export function junctionBoxRoutes(options: { branch?: string; lead?: boolean } = {}): RouteSpec[] {
  const lead = (state: 'normal' | 'reverse') => (options.lead ? [{ lever: 10, state }] : []);
  const works = options.branch !== undefined;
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
      // A trip for a works is on the main till its own junction; there, it's for the branch.
      ...(works ? { notVia: options.branch } : { via: 'main' }),
    },
    {
      name: 'Down main to the branch',
      entrance: 3,
      levers: [
        { lever: 4, state: 'reverse' },
        ...lead('normal'),
        { lever: 3, state: 'reverse' },
      ],
      call: { approach: 1100 },
      clearAhead: 400,
      releaseAfter: 120,
      via: options.branch ?? 'branch',
      // On to a works's single line only with its staff.
      ...(works ? { staff: 'give' as const } : {}),
    },
    {
      name: 'Branch to the Up main',
      entrance: 6,
      levers: [
        { lever: 5, state: 'reverse' },
        ...lead('reverse'),
        { lever: 6, state: 'reverse' },
        { lever: 7, state: 'reverse' },
      ],
      call: { approach: 1000 },
      clearAhead: 300,
      releaseAfter: 160,
      ...(works ? { staff: 'take' as const } : {}),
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

/**
 * The box and its signalman. For a single lead to a works, `branch` is the
 * description of a train for it: 'main:' and the works's id, so that it's
 * on the main at every other junction; and the branch is one engine in
 * steam, the signalman keeping its train staff.
 */
export function buildJunctionBox(railway: Railway, j: DoubleJunction, name: string, options: SignalmanOptions & { branch?: string } = {}): { box: SignalBox; signalman: Signalman } {
  const box = new SignalBox(railway, junctionBoxSpec(j, name));
  const { branch, ...rest } = options;
  const staff = branch !== undefined ? { staff: 'the branch' } : {};
  return { box, signalman: new Signalman(box, junctionBoxRoutes({ ...(branch !== undefined ? { branch } : {}), lead: j.points.lead !== undefined }), { ...staff, ...rest }) };
}
