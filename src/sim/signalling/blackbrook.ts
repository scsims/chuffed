import type { Railway } from '../rolling/Railway';
import type { SmallYard } from '../track/layouts/smallYard';
import { SignalBox, type LeverSpec, type SignalBoxSpec, type SignalSpec } from './SignalBox';
import { Signalman, type RouteSpec, type SignalmanOptions } from './Signalman';

/** From the main-to-yard disc, in through the connection and past the trap points, m: then he can put the road back. */
const INTO_YARD_CLEAR = 195;
/** From the exit signal, out through the trap and the connection to clear of P5's toe (165 m), m: then he can put the points back. */
const PICK_UP_CLEAR = 170;
/** Clear beyond the Down starter before he pulls it for a train stood there, m: as far as the through road's clear beyond it. */
const STARTER_CLEAR = 250;
/** A whistle's for the starter only from a train standing at it, m in rear. */
const STARTER_REACH = 30;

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
 *     9    red     Up home                      12 normal
 *    10    yellow  Up distant                   8, 9 reversed
 *
 * and where there's a crossover from the Down main to the Up beyond the
 * junction (so an engine leaving the yard can go back west), its two ends
 * and the disc for setting back over it:
 *
 *    11    black   Crossover, Down end          –
 *    12    black   Crossover, Up end            11 reversed
 *    13    red     Disc: Down main to Up main   11, 12 reversed; 2, 3 normal
 *    14    white   Spare
 *
 * The Down home and starter need the crossover's Down end normal, the Up
 * home its Up end, so no train on the main can run through it set over.
 *
 * T6 lies open (to the trap siding) with lever 6 normal, so nothing can run
 * out of the yard on to the main unless the connection is set for it.
 */
export function yardBoxSpec(yard: SmallYard, name = 'Blackbrook Sidings'): SignalBoxSpec {
  const { sites, junction } = yard;
  const cross = sites.up && sites.crossover ? junction.crossover : undefined;
  /** A main-line signal locked at danger while the crossover end on its lever is set over. */
  const crossed = (lever: number) => (cross ? [{ lever, state: 'normal' as const }] : []);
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
      { number: 2, kind: 'stop', name: 'Down home', requires: [{ lever: 5, state: 'normal' }, ...crossed(11)] },
      { number: 3, kind: 'stop', name: 'Down starter', requires: [{ lever: 4, state: 'normal' }, ...crossed(11)] },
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
            { number: 9, kind: 'stop', name: 'Up home', requires: crossed(12) },
            {
              number: 10,
              kind: 'distant',
              name: 'Up distant',
              requires: [
                { lever: 8, state: 'reverse' },
                { lever: 9, state: 'reverse' },
              ],
            },
            ...(cross
              ? ([
                  { number: 11, kind: 'points', name: 'Crossover, Down end', points: cross.down },
                  { number: 12, kind: 'points', name: 'Crossover, Up end', points: cross.up, requires: [{ lever: 11, state: 'reverse' }] },
                  {
                    number: 13,
                    kind: 'shunt',
                    name: 'Down main to Up main disc',
                    requires: [
                      { lever: 11, state: 'reverse' },
                      { lever: 12, state: 'reverse' },
                      { lever: 2, state: 'normal' },
                      { lever: 3, state: 'normal' },
                    ],
                  },
                  sites.crossover?.up
                    ? {
                        number: 14,
                        kind: 'shunt',
                        name: 'Up main to Down main disc',
                        requires: [
                          { lever: 11, state: 'reverse' },
                          { lever: 12, state: 'reverse' },
                          { lever: 2, state: 'normal' },
                          { lever: 3, state: 'normal' },
                        ],
                      }
                    : { number: 14, kind: 'spare', name: 'Spare' },
                ] satisfies LeverSpec[])
              : ([{ number: 11, kind: 'spare', name: 'Spare' }] satisfies LeverSpec[])),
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
      ...(cross && sites.crossover
        ? ([
            {
              lever: 13,
              kind: 'shunt',
              name: 'Down main to Up main disc',
              at: sites.crossover.disc,
              appliesWhen: { points: cross.down, setting: 'reverse' },
            },
            ...(sites.crossover.up
              ? [
                  {
                    lever: 14,
                    kind: 'shunt' as const,
                    name: 'Up main to Down main disc',
                    at: sites.crossover.up.disc,
                    appliesWhen: { points: cross.up, setting: 'reverse' as const },
                  },
                ]
              : []),
          ] satisfies SignalSpec[])
        : []),
    ],
  };
}

/**
 * The yard box's routes. `upOver`: where an Up goods can set back over the
 * crossover on to the Down main, the way from the Up disc to the toe of the
 * crossover's Down end, m. `toStarter`: from the yard exit signal to the
 * Down starter, m.
 */
export function yardBoxRoutes(withUp = false, withCrossover = false, upOver?: number, toStarter = 310): RouteSpec[] {
  return [
    ...(withUp && withCrossover && upOver !== undefined
      ? [
          {
            // An Up goods, standing on the Up main beyond the crossover, sets back over it on to the Down main, to go
            // into the yard. The points back once it's clear of the Down end.
            name: 'Up main to Down main',
            entrance: 14,
            levers: [
              { lever: 11, state: 'reverse' as const },
              { lever: 12, state: 'reverse' as const },
              { lever: 14, state: 'reverse' as const },
            ],
            call: 'whistle' as const,
            clearAhead: upOver + 220,
            releaseAfter: upOver + 2,
          },
        ]
      : []),
    ...(withUp && withCrossover
      ? [
          {
            // An engine out of the yard, standing on the Down main beyond the
            // crossover, sets back over it on to the Up and away west.
            name: 'Down main to Up main',
            entrance: 13,
            levers: [
              { lever: 11, state: 'reverse' as const },
              { lever: 12, state: 'reverse' as const },
              { lever: 8, state: 'reverse' as const },
              { lever: 13, state: 'reverse' as const },
            ],
            call: 'whistle' as const,
            clearAhead: 450,
            releaseAfter: 120,
            // A goods waiting to set back into the yard may stand beyond this disc too: it's the yard's it whistles for.
            notVia: 'main:refuge',
          },
        ]
      : []),
    ...(withUp
      ? [
          {
            name: 'Up main through',
            entrance: 9,
            levers: [
              ...(withCrossover ? [{ lever: 12, state: 'normal' as const }] : []),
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
      // A pick-up goods's engine, having put its wagons in the yard, out on to the main only to set back on to its
      // train: the exit signal, not the starter, and the points back once she's clear of them.
      name: 'Yard to Down main, back to the train',
      entrance: 7,
      levers: [
        { lever: 5, state: 'reverse' },
        { lever: 6, state: 'reverse' },
        { lever: 7, state: 'reverse' },
      ],
      call: 'whistle',
      clearAhead: 0,
      releaseAfter: PICK_UP_CLEAR,
      via: 'main:pick-up',
    },
    ...(upOver !== undefined
      ? [
          {
            // An Up goods out of a refuge, setting back on to the Down main to cross back over on to the Up: the
            // exit signal only once the Down main's clear up to the starter, and the points back once it's clear.
            name: 'Yard to Down main, to cross over',
            entrance: 7,
            levers: [
              { lever: 5, state: 'reverse' as const },
              { lever: 6, state: 'reverse' as const },
              { lever: 7, state: 'reverse' as const },
            ],
            call: 'whistle' as const,
            clearAhead: toStarter - 10,
            releaseAfter: PICK_UP_CLEAR,
            via: 'main:cross',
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
      // Clear well beyond the starter; held till the train's past it.
      clearAhead: toStarter + 140,
      releaseAfter: Math.max(200, toStarter + 15),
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
      // Once in past the trap points (175–190 m on): a goods refuging stands with its engine 202 m in.
      releaseAfter: INTO_YARD_CLEAR,
    },
    {
      // A goods that's called on the main, made up again and stood at the starter: the starter only, clear beyond it.
      name: 'Down main from the starter',
      entrance: 3,
      levers: [{ lever: 5, state: 'normal' }, ...(withCrossover ? [{ lever: 11, state: 'normal' as const }] : []), { lever: 3, state: 'reverse' }],
      call: 'whistle',
      // Stood at it: not one on the main further back, whistling for the disc into the yard.
      whistleReach: STARTER_REACH,
      // Nor an Up goods, over the crossover to go into the yard, its tail near the starter.
      notVia: 'main:refuge',
      clearAhead: STARTER_CLEAR,
      releaseAfter: 100,
    },
    {
      name: 'Down main through',
      entrance: 2,
      levers: [
        { lever: 5, state: 'normal' },
        ...(withCrossover ? [{ lever: 11, state: 'normal' as const }] : []),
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

export function buildYardBox(railway: Railway, yard: SmallYard, name?: string, options: SignalmanOptions = {}): { box: SignalBox; signalman: Signalman } {
  const box = new SignalBox(railway, yardBoxSpec(yard, name));
  const crossover = yard.sites.up !== undefined && yard.sites.crossover !== undefined && yard.junction.crossover !== undefined;
  const exit = railway.track.poseAt(yard.sites.yardExit);
  const starter = railway.track.poseAt(yard.sites.downStarter);
  const toStarter = Math.hypot(starter.x - exit.x, starter.z - exit.z);
  return { box, signalman: new Signalman(box, yardBoxRoutes(yard.sites.up !== undefined, crossover, yard.sites.crossover?.up?.over, toStarter), options) };
}

/** The box for the stand-alone yard in the tests. */
export const buildBlackbrook = (railway: Railway, yard: SmallYard) => buildYardBox(railway, yard, 'Blackbrook Sidings');
