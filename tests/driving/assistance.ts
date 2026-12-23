import { AutoFireman, beyond, buildJunctionBox, buildQuayBox, buildYardBox, Driver, DutyRun, easing, engineAtFront, MPH, Railway, ShuntingHands, Timetable, type Duty, type RailwayEvent, type TimetabledTrain, type Vehicle } from '../../src/sim';
import { allYards, trainsFrom, type Network, quayName } from '../../src/world';

const DT = 1 / 30;
/** Pushing the failed train, m/s. */
const PUSHING = 6;

/**
 * The computer working the breakdown turn as the player would, among the
 * day's trains: out light by the signals, on to the failed train, and
 * pushing it into the platform. Gives what went wrong, and how long it took.
 */
export function workBreakdown(network: Network, day: TimetabledTrain[], duty: Duty, limit = 45 * 60) {
  const { track } = network;
  const railway = new Railway(track);
  const spec = duty.engines![0]!;
  const loco = railway.placeRake({ seg: network.yards[0]!.layout.headshunt, s: 20, dir: 1 }, engineAtFront(spec.spec, spec.label).map((c) => [c.spec, c.label])).at(-1)!;
  loco.autoFireman = new AutoFireman();
  // The hand points over for the way out.
  track.setPoints(network.yards[0]!.layout.ladder[0]!, 'reverse');
  const failed = railway.placeRake(duty.failed!.rear, duty.failed!.train.formation.map((c) => [c.spec, c.label]));
  failed.forEach((v, i) => {
    v.load = v.spec.capacity * duty.failed!.train.formation[i]!.load;
    v.handBrakeOn = true;
  });
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
  const boxes = [
    ...allYards(network).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...network.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(network.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
    ...network.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
  ];
  for (const b of boxes) b.signalman.assist = { engine: loco, failed: new Set(failed) };
  const start = duty.bookOn;
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: trainsFrom(day, start - 5 * 60).filter((t) => !duty.replaces!.includes(t.id) && t.enters.time < start + limit) });
  const run = new DutyRun(railway, duty, loco);
  const driver = new Driver(railway, railway.coupledSet(loco).sort((a) => (a === loco ? -1 : 1)), { lineSpeed: 40 * MPH, boxes: boxes.map((b) => b.box), stops: [], whistleAtSignals: true });
  const hands = new ShuntingHands(loco);
  const push = duty.tasks[1]!.check;
  if (push.type !== 'at') throw new Error('nowhere to push it to');
  const trouble: string[] = [];
  const said: string[] = [];
  let now = start;
  for (; now < start + limit && !run.finished; now += DT) {
    const gap = railway.neighbourAt(loco, 'front', 60) ?? null;
    if (!failed[0]!.handBrakeOn) {
      const front = failed.at(-1)!;
      const left = -beyond(track, push.at, track.move(front.position, front.halfLength).position);
      if (left > 1) hands.drive(easing(left, Math.min(PUSHING, Math.sqrt(0.3 * left))), DT);
      else hands.stand();
    } else if (gap && gap.b === failed[0]) {
      if (gap.gap < 0.25 && railway.couple(loco, 'front').ok) for (const v of failed) v.handBrakeOn = false;
      else hands.drive(easing(Math.max(0, gap.gap - 0.1), 2.5), DT);
    } else driver.update(DT);
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      for (const e of b.signalman.drainEvents()) {
        if (e.type === 'spad') trouble.push(`${e.vehicle.label} passed ${e.signal.name} at danger`);
        if (e.type === 'signalman' && /failed train/.test(e.text)) said.push(e.text);
      }
    }
    for (const e of railway.drainEvents() as RailwayEvent[]) {
      if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
      if (e.type === 'buffer-impact') run.impact(e.a, e.b, e.speed);
    }
    for (const e of timetable.drainEvents()) if (e.type === 'cancelled') trouble.push(`${e.train.id} cancelled`);
    run.update(now);
  }
  return { finished: run.finished, minutes: (now - start) / 60, trouble, said, done: [...run.done], roughShunts: run.roughShunts, driver: driver.status, at: loco.position };
}
