import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, CrossoverHands, DutyRun, FOWLER_4P_TANK, Railway, RunRound, setCrossover, SwingBridge, Timetable, type RailwayEvent, type TimetableEvent, type Vehicle } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, playerDuties, quayName } from '../../src/world';

const DT = 1 / 30;

describe('the long turns', () => {
  // (On seed 35 the fish goes in the middle of what would be the evening's turn.)
  it.each([1930, 1, 4, 42, 7, 9, 35])('go out over the hills and home again, by day and of an evening (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const day = dayTimetable(n);
    const long = playerDuties(n, day).filter((d) => d.id.startsWith('L'));
    expect(long).toHaveLength(2);
    for (const d of long) {
      const { calls } = d.train!;
      const end = calls.find((c) => c.work.some((w) => w.type === 'run-round'))!;
      const branch = n.branches[0]!;
      expect(end.name).toBe(branch.name);
      // Home where it started; an hour and more on the way, and time at the far end to run round, but away before the next train's in.
      expect(calls.at(-1)!.place).toBe(calls[0]!.place);
      expect(calls.at(-1)!.arrive! - calls[0]!.depart!).toBeGreaterThan(75 * 60);
      expect(end.depart! - end.arrive!).toBeGreaterThanOrEqual(25 * 60);
      expect(end.depart! - end.arrive!).toBeLessThan(50 * 60);
      // In order of time, past every place on the way twice.
      const times = calls.flatMap((c) => [c.arrive, c.depart, c.pass].filter((t): t is number => t !== undefined));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(calls.filter((c) => c.name === branch.stations[0]!.name)).toHaveLength(2);
      // Nothing else away from the far end while the engine runs round.
      expect(day.filter((t) => !d.replaces!.includes(t.id) && t.calls[0]!.place === end.place && t.calls[0]!.depart! > end.arrive! && t.calls[0]!.depart! < end.depart!)).toEqual([]);
      // In place of two of the day's trains, at their times.
      expect(d.replaces).toHaveLength(2);
      expect(d.replaces!.every((id) => day.some((t) => t.id === id))).toBe(true);
      // A tank engine's, but on seed 35 of an evening: there's none then with the way clear.
      if (seed !== 35 || d === long[0]) expect(d.train!.formation.some((c) => c.spec === FOWLER_4P_TANK)).toBe(true);
    }
    expect(long[0]!.bookOn).toBeLessThan(13 * 3600);
    expect(long[1]!.bookOn).toBeGreaterThan(17 * 3600);
  });

  it.each([1930, 4, 42])('can be run end to end, to time, among the other branch trains (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const day = dayTimetable(n);
    const duty = playerDuties(n, day).find((d) => d.id.startsWith('L'))!;
    const train = { ...duty.train!, crew: 'ai' as const };
    const start = train.enters.time - 60;
    const end = train.calls.at(-1)!.arrive! + 10 * 60;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
    const boxes: Array<Pick<SwingBridge, 'box' | 'signalman'>> = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
      ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    ];
    const others = day.filter((t) => t.route === 'branch' && !duty.replaces!.includes(t.id) && t.enters.time > start - 45 * 60 && t.enters.time < end && !t.formation.some((c) => c.label === duty.engine));
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [train, ...others] });
    let run: DutyRun | null = null;
    let round: RunRound | null = null;
    let hands: CrossoverHands | null = null;
    let driest = 1;
    const trouble: string[] = [];
    const events: TimetableEvent[] = [];
    for (let now = start - 45 * 60; now < end && !run?.finished; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) {
        b.signalman.update(DT);
        for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
      }
      const mine = timetable.running.find((r) => r.train.id === train.id);
      const engine = mine?.vehicles.find((v) => v.engine);
      if (engine) {
        run ??= new DutyRun(railway, duty, engine);
        hands ??= new CrossoverHands(railway, n.branches[0]!.crossovers, engine);
        driest = Math.min(driest, engine.engine!.tankWater / engine.engine!.spec.tankCapacity);
        // (The run-round works them itself: the station's men only once it's away.)
        if (round?.done && !mine!.exchange) hands.update();
      }
      if (mine?.exchange instanceof RunRound) round = mine.exchange;
      run?.update(now);
      for (const e of railway.drainEvents() as RailwayEvent[]) {
        if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
        if (e.type === 'buffer-impact' && e.speed > 1.5) trouble.push('hard buffer impact');
      }
      events.push(...timetable.drainEvents());
    }
    const log = run?.calls.map((c) => `${c.call.name} ${c.arrived ?? ''} ${c.departed ?? ''} ${c.passed ?? ''}`).join('\n');
    expect(trouble, log).toEqual([]);
    expect(events.filter((e) => e.type === 'cancelled')).toEqual([]);
    expect(round?.done, log).toBe(true);
    expect(round!.snapped, log).toBe(false);
    expect(run!.done, log).toEqual([true]);
    expect(run!.finished, log).toBe(true);
    const ticket = run!.ticket();
    for (const l of ticket.lines) expect(l.late, `${l.place}\n${log}`).toBeLessThan(5);
    expect(ticket.finalLate!).toBeLessThan(5);
    // The same coaches home, the engine bunker first with them behind; the crossovers put back behind it.
    const coaches = train.formation.filter((c) => !c.spec.traction).map((c) => c.label);
    expect(run!.train.map((v) => v.label).sort()).toEqual([...coaches, duty.engine].sort());
    for (const x of Object.values(n.branches[0]!.crossovers)) for (const id of Object.values(x)) expect(n.track.points(id).setting).toBe('normal');
    // Water enough, even taking none on the way.
    expect(driest).toBeGreaterThan(0.2);
  }, 600_000);
});

describe("a terminus's crossovers", () => {
  it('move both ends at once, never under a train, and are put back for another train or once the player has gone', () => {
    const n = generateNetwork(1930, 'coast');
    const { crossovers, terminus } = n.branches[0]!;
    const { track } = n;
    const at = track.poseAt(terminus.stops.down);
    const away = (y: { frame: { x: number; z: number } }) => Math.hypot(y.frame.x - at.x, y.frame.z - at.z);
    const railway = new Railway(track);
    const set = (x: { arrival: string; departure: string }) => [track.points(x.arrival).setting, track.points(x.departure).setting];
    const engine = railway.addVehicle(FOWLER_4P_TANK, terminus.stops.down, 'LMS 2300');
    const hands = new CrossoverHands(railway, crossovers, engine);
    expect(hands.inReach).toBe(true);
    expect(hands.work(crossovers.throat.arrival).ok).toBe(true);
    expect(hands.work(crossovers.release.arrival).ok).toBe(true);
    hands.update();
    expect([...set(crossovers.throat), ...set(crossovers.release)]).toEqual(['reverse', 'reverse', 'reverse', 'reverse']);
    // Another train's in: straight again, and kept so.
    const other = railway.addVehicle(FOWLER_4P_TANK, terminus.stops.up, 'LMS 2301');
    hands.update();
    expect([...set(crossovers.throat), ...set(crossovers.release)]).toEqual(['normal', 'normal', 'normal', 'normal']);
    expect(hands.work(crossovers.throat.arrival).ok).toBe(false);
    railway.removeVehicles([other]);
    // With something on one end, neither moves.
    const on = railway.addVehicle(FOWLER_4P_TANK, { seg: track.points(crossovers.throat.departure).normal.seg, s: 5, dir: 1 }, 'LMS 2302');
    expect(setCrossover(railway, crossovers.throat, 'reverse')).toBe(false);
    expect(set(crossovers.throat)).toEqual(['normal', 'normal']);
    railway.removeVehicles([on]);
    // An engine standing in the goods yard near by is no matter.
    const yard = allYards(n).map((y) => y.layout).sort((a, b) => away(a) - away(b))[0]!;
    expect(away(yard)).toBeLessThan(1200);
    railway.addVehicle(FOWLER_4P_TANK, { seg: yard.roadSegments[1]!, s: 30, dir: 1 }, 'LMS 2303');
    railway.addVehicle(FOWLER_4P_TANK, { seg: yard.roadSegments[1]!, s: track.segment(yard.roadSegments[1]!).length - 30, dir: 1 }, 'LMS 2304');
    expect(hands.work(crossovers.throat.arrival).ok).toBe(true);
    hands.update();
    expect(set(crossovers.throat)).toEqual(['reverse', 'reverse']);
    hands.work(crossovers.throat.arrival);
    // The player gone home: put back behind.
    hands.work(crossovers.throat.arrival);
    railway.teleport([engine], n.starts.down);
    hands.update();
    expect(set(crossovers.throat)).toEqual(['normal', 'normal']);
  });
});
