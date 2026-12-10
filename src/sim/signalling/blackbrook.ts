import type { Railway } from '../rolling/Railway';
import type { SmallYard } from '../track/layouts/smallYard';
import { SignalBox, type LeverSpec, type SignalBoxSpec, type SignalSpec } from './SignalBox';
import { Signalman, type RouteSpec } from './Signalman';

/**
 * A yard box, such as Blackbrook Sidings: a small LMS box working the
 * junction between a goods yard and the Down main.
 *
 *   Lever  Colour  Works                        Locking: reversed requires
 *     1    yellow  Down distant                 2, 3 reversed
 *     2    red     Down home                    5 normal
 *     3    red     Down starter                 4 normal
 *     4    red     Disc: Down main to yard      5, 6 reversed; 3, 7 normal
 *     5    black   P5, yard connection          –
 *     6    black   T6, trap points              5 reversed
 *     7    red     Yard exit (small arm)        5, 6 reversed; 4 normal
 *     8    white   Spare (with an Up main: Up starter)
 *
 * Where an Up main runs past, the box works it too, on levers added at the
 * far end of the frame:
 *
 *     8    red     Up starter                   –
 *     9    red     Up home                      –
 *    10    yellow  Up distant                   8, 9 reversed
 *    11    white   Spare
 *
 * T6 lies open (to the trap siding) with lever 6 normal, so nothing can run
 * out of the yard on to the main unless the connection is set for it.
 */
export function yardBoxSpec(yard: SmallYard, name = 'Blackbrook Sidings'): SignalBoxSpec {
  const { sites, junction } = yard;
  return {
    name,
    levers: [
      {
        number: 1,
        kind: 'distant',
        name: 'Down distant',
        requires: [
          { lever: 2, state: 'reverse' },
          { lever: 3, state: 'reverse' },
        ],
      },
      { number: 2, kind: 'stop', name: 'Down home', requires: [{ lever: 5, state: 'normal' }] },
      { number: 3, kind: 'stop', name: 'Down starter', requires: [{ lever: 4, state: 'normal' }] },
      {
        number: 4,
        kind: 'shunt',
        name: 'Main to yard disc',
        requires: [
          { lever: 5, state: 'reverse' },
          { lever: 6, state: 'reverse' },
          { lever: 3, state: 'normal' },
          { lever: 7, state: 'normal' },
        ],
      },
      { number: 5, kind: 'points', name: 'Yard connection', points: junction.points },
      {
        number: 6,
        kind: 'points',
        name: 'Trap points',
        points: junction.trap,
        pointsNormal: 'reverse',
        requires: [{ lever: 5, state: 'reverse' }],
      },
      {
        number: 7,
        kind: 'stop',
        name: 'Yard exit',
        requires: [
          { lever: 5, state: 'reverse' },
          { lever: 6, state: 'reverse' },
          { lever: 4, state: 'normal' },
        ],
      },
      ...(sites.up
        ? ([
            { number: 8, kind: 'stop', name: 'Up starter' },
            { number: 9, kind: 'stop', name: 'Up home' },
            {
              number: 10,
              kind: 'distant',
              name: 'Up distant',
              requires: [
                { lever: 8, state: 'reverse' },
                { lever: 9, state: 'reverse' },
              ],
            },
            { number: 11, kind: 'spare', name: 'Spare' },
          ] satisfies LeverSpec[])
        : ([{ number: 8, kind: 'spare', name: 'Spare' }] satisfies LeverSpec[])),
    ],
    signals: [
      { lever: 1, kind: 'distant', name: 'Down distant', at: sites.downDistant },
      { lever: 2, kind: 'stop', name: 'Down home', at: sites.downHome },
      { lever: 3, kind: 'stop', name: 'Down starter', at: sites.downStarter },
      {
        lever: 4,
        kind: 'shunt',
        name: 'Main to yard disc',
        at: sites.mainToYard,
        appliesWhen: { points: junction.points, setting: 'reverse' },
      },
      { lever: 7, kind: 'stop', name: 'Yard exit', at: sites.yardExit, smallArm: true },
      ...(sites.up
        ? ([
            { lever: 10, kind: 'distant', name: 'Up distant', at: sites.up.distant },
            { lever: 9, kind: 'stop', name: 'Up home', at: sites.up.home },
            { lever: 8, kind: 'stop', name: 'Up starter', at: sites.up.starter },
          ] satisfies SignalSpec[])
        : []),
    ],
  };
}

export function yardBoxRoutes(withUp = false): RouteSpec[] {
  return [
    ...(withUp
      ? [
          {
            name: 'Up main through',
            entrance: 9,
            levers: [
              { lever: 8, state: 'reverse' as const },
              { lever: 9, state: 'reverse' as const },
              { lever: 10, state: 'reverse' as const },
            ],
            call: { approach: 700 },
            clearAhead: 600,
            releaseAfter: 100,
          },
        ]
      : []),
    {
      name: 'Yard to Down main',
      entrance: 7,
      levers: [
        { lever: 5, state: 'reverse' },
        { lever: 6, state: 'reverse' },
        { lever: 3, state: 'reverse' },
        { lever: 7, state: 'reverse' },
      ],
      call: 'whistle',
      clearAhead: 450,
      releaseAfter: 200,
    },
    {
      name: 'Down main into the yard',
      entrance: 4,
      levers: [
        { lever: 5, state: 'reverse' },
        { lever: 6, state: 'reverse' },
        { lever: 4, state: 'reverse' },
      ],
      call: 'whistle',
      clearAhead: 0,
      releaseAfter: 220,
    },
    {
      name: 'Down main through',
      entrance: 2,
      levers: [
        { lever: 5, state: 'normal' },
        { lever: 3, state: 'reverse' },
        { lever: 2, state: 'reverse' },
        { lever: 1, state: 'reverse' },
      ],
      call: { approach: 700 },
      clearAhead: 600,
      releaseAfter: 100,
    },
  ];
}

export function buildYardBox(railway: Railway, yard: SmallYard, name?: string): { box: SignalBox; signalman: Signalman } {
  const box = new SignalBox(railway, yardBoxSpec(yard, name));
  return { box, signalman: new Signalman(box, yardBoxRoutes(yard.sites.up !== undefined)) };
}

/** The box for the stand-alone yard in the tests. */
export const buildBlackbrook = (railway: Railway, yard: SmallYard) => buildYardBox(railway, yard, 'Blackbrook Sidings');
