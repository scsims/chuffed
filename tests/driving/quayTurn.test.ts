import { describe, expect, it } from 'vitest';
import { buildQuayBox, Driver, DutyRun, placeTrain, Railway, ShuntingHands, easing, type Vehicle } from '../../src/sim';
import { dateFrom, dayTimetable, generateNetwork, playerDuties, quayName } from '../../src/world';

const DT = 1 / 30;

/** The evening's fish, off a port's quay: its vans collected from both roads there as the turn's card says, and away with them. */
describe('collecting the fish off a quay', () => {
  it.each([['coast', 1930], ['coast', 42], ['wakes', 3], ['mill', 4], ['mill', 1934]] as const)('can be done as the card has it, in the time (%s, seed %i)', (region, seed) => {
    const n = generateNetwork(seed, region);
    const duty = playerDuties(n, dayTimetable(n, { date: dateFrom('1934-08-04')! })).find((d) => d.stands)!;
    const call = duty.train!.calls[0]!;
    const q = n.fishQuays!.find((x) => quayName(x.town) === call.name)!;
    const railway = new Railway(n.track);
    const placed = placeTrain(railway, duty);
    const engine = placed.find((v) => v.engine)!;
    const tender = placed.at(-2)!;
    const run = new DutyRun(railway, duty, engine);
    const { box, signalman } = buildQuayBox(railway, q.junction, call.name);
    // Clear of the points to begin with.
    if (q.fan) expect(railway.pointsOccupied(q.fan)).toBe(false);
    expect(railway.coupledSet(engine)).toHaveLength(2);

    const trouble: string[] = [];
    let now = duty.bookOn;
    const step = () => {
      railway.step(DT);
      signalman.update(DT);
      for (const e of signalman.drainEvents()) if (e.type === 'spad') trouble.push(`${e.vehicle.label} passed ${e.signal.name}`);
      for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
      run.update(now);
      now += DT;
    };
    const hands = new ShuntingHands(engine);
    /** Back on to what stands on a road, and couple to it. */
    const collect = (rear: Vehicle) => {
      for (const limit = now + 600; now < limit; step()) {
        const gap = railway.neighbourAt(rear, 'rear', 400)?.gap ?? Infinity;
        if (gap < 0.3 && railway.couple(rear, 'rear').ok) break;
        hands.drive(-easing(Math.max(0, gap - 0.1), 2.5), DT);
      }
      while (!hands.stopped) (hands.stand(), step());
    };
    collect(tender);
    if (q.fan) {
      expect(run.openTasks).toHaveLength(1);
      // Forward till the points are clear, and a bit.
      const beyondFan = () => railway.coupledSet(engine).every((v) => q.line.includes(v.position.seg)) && !railway.pointsOccupied(q.fan!);
      for (const limit = now + 600; now < limit && !beyondFan(); step()) hands.drive(2.5, DT);
      for (const limit = now + 6; now < limit; step()) hands.drive(1.5, DT);
      while (!hands.stopped) (hands.stand(), step());
      expect(railway.throwPoints(q.fan!).ok).toBe(true);
      collect(placed[4]!);
    }
    expect(run.openTasks).toEqual([]);
    const train = railway.coupledSet(engine);
    expect(train).toHaveLength(placed.length);
    expect(now).toBeLessThan(call.depart! - 5 * 60);

    // And away: up to the exit signal, whistling there, and over on to the Down.
    now = call.depart!;
    const driver = new Driver(railway, [...placed].reverse(), { lineSpeed: duty.train!.lineSpeed, boxes: [box], stops: [], whistleAtSignals: true, slow: duty.train!.slow! });
    let fastest = 0;
    const slow = new Set(duty.train!.slow!.segments);
    const away = q.junction.offDown ? 'Branch Up' : 'Down main';
    for (const limit = now + 600; now < limit; step()) {
      driver.update(DT);
      if (slow.has(engine.position.seg)) fastest = Math.max(fastest, engine.velocity);
      if (n.track.segment(engine.position.seg).name === away) break;
    }
    expect(trouble).toEqual([]);
    expect(n.track.segment(engine.position.seg).name).toBe(away);
    expect(fastest).toBeLessThan(5.5);
    expect(run.roughShunts).toBe(0);
  }, 120_000);
});
