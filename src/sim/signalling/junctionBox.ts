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
 * Where the branch goes off to the right, it's the branch Down that crosses
 * the Up main, so lever 3 is locked against 8, and 2 and 6 not against each
 * other.
 *
 * At a single lead lever 10 works the lead, where the branch's two lines
 * become one: the branch Down home needs it normal, the branch Up home
 * reversed.
 */
export function junctionBoxSpec(j: DoubleJunction, name: string): SignalBoxSpec {
  const { facing, trailing, lead } = j.points;
  const { sites } = j;
  const right = j.right ? { right: true as const } : {};
  /** The diamond: the branch Up over the Down main, or at a branch off to the right the branch Down over the Up. */
  const across = (on: boolean, lever: number) => (on ? [{ lever, state: 'normal' as const }] : []);
  const leadFor = (state: 'normal' | 'reverse') => (lead ? [{ lever: 10, state }] : []);
  return {
    name,
    levers: [
      { number: 1, kind: 'distant', name: 'Down distant', requires: [{ lever: 2, state: 'reverse' }] },
      {
        number: 2,
        kind: 'stop',
        name: 'Down main home',
        requires: [{ lever: 4, state: 'normal' }, ...across(!j.right, 6)],
      },
      { number: 3, kind: 'stop', name: 'Down branch home', requires: [{ lever: 4, state: 'reverse' }, ...across(!!j.right, 8), ...leadFor('normal')] },
      { number: 4, kind: 'points', name: `${facing}, facing points`, points: facing },
      { number: 5, kind: 'points', name: `${trailing}, trailing points`, points: trailing },
      {
        number: 6,
        kind: 'stop',
        name: 'Branch Up home',
        requires: [
          { lever: 5, state: 'reverse' },
          ...across(!j.right, 2),
          ...leadFor('reverse'),
        ],
      },
      { number: 7, kind: 'distant', name: 'Branch Up distant', requires: [{ lever: 6, state: 'reverse' }] },
      { number: 8, kind: 'stop', name: 'Up main home', requires: [{ lever: 5, state: 'normal' }, ...across(!!j.right, 3)] },
      { number: 9, kind: 'distant', name: 'Up main distant', requires: [{ lever: 8, state: 'reverse' }] },
      lead ? { number: 10, kind: 'points', name: `${lead}, lead points`, points: lead } : { number: 10, kind: 'spare', name: 'Spare' },
    ],
    signals: [
      { lever: 1, kind: 'distant', name: 'Down distant', at: sites.downDistant },
      { lever: 2, kind: 'stop', name: 'Down main home', at: sites.downHome, bracket: 'main', ...right, appliesWhen: { points: facing, setting: 'normal' } },
      { lever: 3, kind: 'stop', name: 'Down branch home', at: sites.downHome, bracket: 'branch', ...right, appliesWhen: { points: facing, setting: 'reverse' } },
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
 * other the main; or if the branch has a description of its own (`branch`),
 * only a train so described. At a single lead to a works (`lead` true) the
 * lead's set for each way, and the staff's handed over. `right`: the branch
 * goes off to the right, across the Up main.
 */
export function junctionBoxRoutes(options: { branch?: string; lead?: boolean; right?: boolean } = {}): RouteSpec[] {
  const lead = (state: 'normal' | 'reverse') => (options.lead ? [{ lever: 10, state }] : []);
  const described = options.branch !== undefined;
  const works = described && options.lead;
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
      ...(described ? { notVia: options.branch } : { via: 'main' }),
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
      // (Off the diamond as well, where it crosses the Up main.)
      releaseAfter: options.right ? 170 : 120,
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
  const spec = junctionBoxSpec(j, name);
  for (const x of [...spec.levers, ...spec.signals]) x.name = called(j, x.name);
  const box = new SignalBox(railway, spec);
  const { branch = j.via, ...rest } = options;
  const lead = j.points.lead !== undefined;
  const staff = lead ? { staff: 'the branch' } : {};
  const routes = junctionBoxRoutes({ ...(branch !== undefined ? { branch } : {}), lead, right: !!j.right }).map((r) => ({ ...r, name: called(j, r.name) }));
  return { box, signalman: new Signalman(box, routes, { ...staff, ...rest }) };
}

/** A lever's, signal's or route's name, by what the junction's lines are called. */
function called({ names }: DoubleJunction, name: string): string {
  if (!names) return name;
  const to: Record<string, string> = { 'Down branch': names.branchDown, 'Down distant': `${names.downMain} distant`, 'Down main': names.downMain, 'Up main': names.upMain, 'Branch Down': names.branchDown, 'Branch Up': names.branchUp, 'the branch': `the ${names.branch}`, Branch: names.branch[0]!.toUpperCase() + names.branch.slice(1) };
  return name.replace(/Down branch|Down distant|Down main|Up main|Branch Down|Branch Up|the branch|Branch/g, (x) => to[x]!);
}
