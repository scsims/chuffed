import { homePilot, type Duty, type GameTime, type TimetabledTrain } from '../sim';
import type { Network } from './network';
import { pilotEngines } from './pilotJobs';
import { mulberry32 } from './random';
import { roadOf } from './places';

/**
 * An engine failed on the road: a stopping train that's come to a stand
 * with a burst tube between the marshalling yard and the station beyond,
 * and the turn that goes with it, taking whatever engine the depot can find
 * out light down the main to push it on into the platform. The trains that
 * would have been behind it are held back in the city, and the signalman at
 * the yard lets nothing into the section but the engine that's come to help.
 */

/** The failed train's rear stands this far beyond the yard's starter, m: just within what the signalman wants clear. */
const BEYOND_STARTER = 200;
/** Its front's no nearer the platform's mark than this, m. */
const SHORT_OF_MARK = 100;
/** The depot's called out this long after it's failed, s. */
const CALLED_AFTER = 6 * 60;
/** What was coming behind it doesn't run, from so long before the call to so long after, s. */
const HELD = { before: 40 * 60, after: 80 * 60 };
/** Nothing of the depot's own in its headshunt so near the time of the call, s. */
const DEPOT_CLEAR = 12 * 60;
const HOURS = { from: 9 * 3600, to: 16 * 3600 };
/** Near enough the mark in the platform, m. */
const AT_MARK = 20;

export function breakdown(network: Network, day: TimetabledTrain[], depotTimes: GameTime[]): Duty | null {
  const { track } = network;
  const yard = network.yards.find((y) => y.kind === 'marshalling');
  const place = network.places.find((p) => p.name === `${yard?.name} Sidings`);
  const home = network.yards[0]!;
  if (!yard || !place) return null;
  const station = network.places.filter((p) => p.kind === 'station' && !p.branch && p.chainage > place.chainage).sort((a, b) => a.chainage - b.chainage)[0];
  if (!station) return null;
  const mark = roadOf(station, 'Down platform').at;
  const rear = track.move(yard.layout.sites.downStarter, BEYOND_STARTER).position;
  const from = track.poseAt(rear);
  const to = track.poseAt(mark);
  const room = Math.hypot(to.x - from.x, to.z - from.z) - SHORT_OF_MARK;
  /** When it goes by the yard, as near as matters. */
  const failedAt = (t: TimetabledTrain) => {
    const due = t.calls.find((c) => c.place === station.id);
    return due ? (due.arrive ?? due.pass)! - 60 : undefined;
  };
  const fit = day.filter((t) => {
    const at = failedAt(t);
    if (!/^DS/.test(t.id) || at === undefined || at < HOURS.from || at > HOURS.to) return false;
    const length = t.formation.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0);
    return length <= room && depotTimes.every((d) => Math.abs(d - (at + CALLED_AFTER)) >= DEPOT_CLEAR);
  });
  if (!fit.length) return null;
  const rng = mulberry32((network.seed ^ 0xfa11ed) >>> 0);
  const train = fit[Math.floor(rng() * fit.length)]!;
  const bookOn = failedAt(train)! + CALLED_AFTER;
  const engine = train.formation.find((c) => c.spec.traction)!;
  const coaches = train.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender');
  const last = train.formation[0]!;
  // Behind it on the Down main as far as the yard or beyond it: not the branch's, which leave it before there.
  const past = new Set(network.places.filter((p) => !p.branch && p.chainage >= place.chainage).map((p) => p.id));
  const replaces = day
    .filter((t) => t === train || (t.enters.time > bookOn - HELD.before && t.enters.time < bookOn + HELD.after && !t.id.startsWith('U') && t.calls.some((c) => past.has(c.place))))
    .map((t) => t.id);
  const engines = pilotEngines(homePilot(network.company), network.seed + 57, network.company);
  const name = train.name;
  return {
    id: 'breakdown',
    title: `Assistance to the ${name}`,
    summary:
      `The ${name} has failed on the Down main just past ${place.name}, ${engine.label} with a burst tube, and ${coaches.length} coaches of passengers behind her. ` +
      `You're on the headshunt at ${home.name} Sidings with the engine nearest to hand. Reverse hand points 0 for the way out, draw up to the exit signal and whistle there, and run out light down the main; the trains behind it are being held for you. ` +
      `The signalman at ${place.name} will let you in to the section behind it: go forward at caution, ready to stop, and couple on to the last coach. Then push the whole train on into the platform at ${station.name}, and stop with ${engine.label} at the far end.`,
    bookOn,
    engine: engines[1]!.label,
    engines: [engines[1]!, engines[2]!, engines[0]!],
    replaces,
    failed: { rear, train },
    tasks: [
      { text: `Out to the failed train, and couple on to its last coach`, check: { type: 'coupled', labels: [last.label] } },
      { text: `Push it into the platform at ${station.name}`, check: { type: 'at', label: engine.label, at: mark, within: AT_MARK } },
    ],
    destinations: Object.fromEntries(train.formation.map((c) => [c.label, station.name])),
  };
}

