import { beforeAll, describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, CarriageWork, DutyRun, Railway, StationMan, Timetable, type Vehicle } from '../../src/sim';
import { allYards, dateFrom, dayTimetable, generateNetwork, playerDuties, type Network, type RegionKind, quayName } from '../../src/world';

const DT = 1 / 30;
const DATE = dateFrom('1934-08-04')!;

/** The excursion worked by the computer among the other trains, the hours by the sea let go by as the player's are. */
function drive(seed: number, region: RegionKind) {
  const n = generateNetwork(seed, region);
  const day = dayTimetable(n, { date: DATE });
  const duty = playerDuties(n, day).find((d) => d.id.startsWith('EX'))!;
  const train = { ...duty.train!, crew: 'ai' as const };
  const sea = train.calls.find((c) => c.work.some((w) => w.type === 'carriages'))!;
  const start = train.enters.time - 15 * 60;
  const end = train.calls.at(-1)!.arrive! + 10 * 60;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
  const station = new StationMan(railway, n.terminus.throat!, n.terminus.name);
  const boxes = [
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
    ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    station,
  ];
  // The passenger trains: what shares the station with it.
  const others = day.filter((t) => !duty.replaces!.includes(t.id) && !['goods', 'mineral', 'parcels'].includes(t.kind) && t.enters.time > start && t.enters.time < end);
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [train, ...others], station });
  const trouble: string[] = [];
  let run: DutyRun | null = null;
  let snapped = false;
  const late: string[] = [];
  let rested = false;
  for (let now = start; now < end && !run?.finished; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
    }
    const mine = timetable.running.find((r) => r.train.id === train.id);
    const engine = mine?.vehicles.find((v) => v.engine);
    if (engine) run ??= new DutyRun(railway, { ...duty, train }, engine);
    if (mine?.exchange instanceof CarriageWork) {
      snapped ||= mine.exchange.snapped;
      if (mine.exchange.phase === 'rest' && !rested) {
        rested = true;
        now = sea.depart! - 45 * 60;
        timetable.pass(now);
      }
    }
    run?.update(now);
    for (const e of railway.drainEvents()) {
      if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
      if (e.type === 'buffer-impact' && e.speed > 1.2) trouble.push(`${e.a.label} hit at ${e.speed.toFixed(1)}`);
    }
    for (const e of timetable.drainEvents()) {
      if (e.type === 'cancelled') trouble.push(`${e.train.name} cancelled`);
      if (e.type === 'arrived' || e.type === 'departed') {
        if (e.late > 8 * 60) late.push(`${e.train.name} ${Math.round(e.late / 60)} late at ${e.call.name}`);
      }
    }
  }
  return { trouble, snapped, late, ticket: run!.ticket(), finished: run!.finished };
}

describe('the wakes week excursion', () => {
  it.each([
    [3, 'coast'],
    [42, 'coast'],
    [1934, 'wakes'],
    [7, 'wakes'],
  ] as const)('is worked out and home by the computer, seed %i, %s', (seed, region) => {
    const { trouble, snapped, late, ticket, finished } = drive(seed, region);
    expect(trouble).toEqual([]);
    expect(snapped).toBe(false);
    expect(finished).toBe(true);
    expect(ticket.tasksDone).toBe(4);
    expect(ticket.finalLate).toBeLessThanOrEqual(1);
    // Nobody else held up by more than a few minutes.
    expect(late).toEqual([]);
  }, 600_000);
});

describe("the station's man", () => {
  let n: Network;
  beforeAll(() => {
    n = generateNetwork(1934, 'coast');
  }, 60_000);

  function station() {
    const throat = n.terminus.throat!;
    for (const p of n.track.allPoints) n.track.setPoints(p.id, 'normal');
    const railway = new Railway(n.track);
    const man = new StationMan(railway, throat, n.terminus.name);
    const formation = dayTimetable(n, { date: DATE }).find((t) => t.id.startsWith('UW'))!.formation;
    /** An engine and tender, laid from a place. */
    const engine = (seg: number, s: number, dir: 1 | -1 = 1) => {
      const spec = formation.filter((v) => v.spec.traction || v.spec.kind === 'tender');
      return railway.placeRake({ seg, s, dir }, spec.map((v) => v.spec)).find((v) => v.engine)!;
    };
    const look = () => man.update(1);
    const off = (name: string) => man.box.isOff(man.box.signals.find((s) => s.name === name)!);
    return { throat, railway, man, engine, look, off };
  }

  it('keeps the signals at danger while the points are over', () => {
    const { throat, man, engine, look, off } = station();
    man.user = engine(throat.roads.two, 5);
    look();
    expect(off('Up home')).toBe(true);
    expect(off('Down starter')).toBe(true);
    expect(man.work(throat.crossover.down).ok).toBe(true);
    // Both ends together.
    expect(n.track.points(throat.crossover.up).setting).toBe('reverse');
    expect(off('Up home')).toBe(false);
    expect(off('Down starter')).toBe(false);
    man.work(throat.crossover.up);
    look();
    expect(off('Up home')).toBe(true);
    expect(off('Down starter')).toBe(true);
  });

  it("won't turn the Down main from a train waiting to go, and puts it straight for one", () => {
    const { throat, man, engine, look } = station();
    man.user = engine(throat.roads.two, 5);
    man.work(throat.carriages.toe);
    expect(n.track.points(throat.carriages.toe).setting).toBe('reverse');
    engine(throat.platform.down, 20);
    look();
    expect(n.track.points(throat.carriages.toe).setting).toBe('normal');
    expect(man.drainNews()).toHaveLength(1);
    expect(man.work(throat.carriages.toe).ok).toBe(false);
  });

  it('puts everything straight once the player has gone', () => {
    const { throat, man, look } = station();
    man.busy = true;
    man.work(throat.carriages.fan, []);
    look();
    expect(n.track.points(throat.carriages.fan).setting).toBe('reverse');
    man.busy = false;
    look();
    expect(n.track.points(throat.carriages.fan).setting).toBe('normal');
  });

  it('lets the hours go by', () => {
    const { railway } = station();
    const day = dayTimetable(n, { date: DATE });
    const timetable = new Timetable(railway, { boxes: [], trains: day });
    const from = 12 * 3600;
    for (let now = from; now < from + 60; now += DT) timetable.update(DT, now, null);
    timetable.pass(16 * 3600);
    const gone = timetable.drainEvents().filter((e) => e.type === 'gone').length;
    expect(gone).toBeGreaterThan(0);
    // Anything still about is at work in a yard.
    for (const r of timetable.running) expect(r.putOff || r.collecting || r.exchange || r.reception || r.departure || r.refuge).toBeTruthy();
    // And what's due next comes on.
    for (let now = 16 * 3600; now < 16 * 3600 + 20 * 60; now += 1) timetable.update(1, now, null);
    expect(timetable.running.length).toBeGreaterThan(0);
  });
});
