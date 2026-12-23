import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, CrossoverHands, DutyRun, Railway, RunRound, Timetable, type RailwayEvent, type SignalBox, type Signalman, type TimetableEvent, type Vehicle } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, playerDuties, quayName } from '../../src/world';

const DT = 1 / 30;

describe('the turn the length of the region', () => {
  // (Seed 54 has no line across the country.)
  it.each([1930, 3, 4, 5, 42, 54])('goes out over the hills, and on across the country to the far end of the main (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const day = dayTimetable(n);
    const turns = playerDuties(n, day).filter((d) => d.id.startsWith('RX'));
    expect(turns).toHaveLength(n.crossCountry ? 1 : 0);
    if (!n.crossCountry) return;
    const [d] = turns;
    const x = n.crossCountry;
    const { calls } = d!.train!;
    const at = calls.findIndex((c) => c.work.some((w) => w.type === 'run-round'));
    const end = calls[at]!;
    expect(calls[0]!.name).toBe(n.terminus.name);
    expect(end.name).toBe(n.branches[0]!.name);
    // Out as a branch train; on from there as one across the country, by its stations and both its junctions, to the main's last.
    expect(d!.train!.route).toBe('branch');
    expect(end.work).toMatchObject([{ type: 'run-round', route: x.description }]);
    const on = calls.slice(at + 1).map((c) => c.name);
    expect(on).toEqual(expect.arrayContaining([x.junctions.branch, ...x.stations.map((s) => s.name), x.junctions.main]));
    expect(on).not.toContain(n.terminus.name);
    expect(on.at(-1)).toBe(n.places.filter((p) => p.kind === 'station' && !p.branch).sort((a, b) => b.chainage - a.chainage)[0]!.name);
    const times = calls.flatMap((c) => [c.arrive, c.depart, c.pass].filter((t): t is number => t !== undefined));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // Time to run round, with nothing else in where the coaches stand.
    expect(end.depart! - end.arrive!).toBeGreaterThanOrEqual(25 * 60);
    expect(end.depart! - end.arrive!).toBeLessThanOrEqual(75 * 60);
    expect(day.filter((t) => !d!.replaces!.includes(t.id) && t.calls.at(-1)!.place === end.place && t.calls.at(-1)!.arrive! > end.arrive! && t.calls.at(-1)!.arrive! <= end.depart!)).toEqual([]);
    // In place of two of the day's trains, the one out and the one on.
    expect(d!.replaces!.map((id) => day.find((t) => t.id === id)!.route)).toEqual(['branch', x.description]);
    // Named apart from the day's other turns.
    expect(playerDuties(n, day).filter((o) => o.id === d!.id)).toHaveLength(1);
  });

  // (A tank engine's, and a tender engine's, which goes on tender first.)
  it.each([1930, 5])('can be run end to end, to time, among the other trains (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const day = dayTimetable(n);
    const duty = playerDuties(n, day).find((d) => d.id.startsWith('RX'))!;
    const train = { ...duty.train!, crew: 'ai' as const };
    const away = train.calls.find((c) => c.work.some((w) => w.type === 'run-round'))!.depart!;
    const start = train.enters.time - 60;
    const end = train.calls.at(-1)!.arrive! + 10 * 60;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
    const boxes: Array<{ box: SignalBox; signalman: Signalman }> = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
      ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    ];
    // Those on the branch and across the country from before it starts, and the main's from before it gets there.
    const others = day.filter(
      (t) =>
        !duty.replaces!.includes(t.id) &&
        !t.formation.some((c) => c.label === duty.engine) &&
        t.kind !== 'goods' &&
        t.kind !== 'mineral' &&
        t.enters.time > (t.route ? start - 45 * 60 : away - 25 * 60) &&
        t.enters.time < end,
    );
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [train, ...others] });
    let run: DutyRun | null = null;
    let round: RunRound | null = null;
    let hands: CrossoverHands | null = null;
    let driest = 1;
    const trouble: string[] = [];
    const events: TimetableEvent[] = [];
    const been = new Set<string>();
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
        been.add(n.track.segment(engine.position.seg).name ?? '');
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
    expect(events.filter((e) => e.type === 'cancelled').map((e) => e.train)).toEqual([]);
    expect(round?.done, log).toBe(true);
    expect(round!.snapped, log).toBe(false);
    expect(run!.done, log).toEqual([true]);
    expect(run!.finished, log).toBe(true);
    for (const l of run!.ticket().lines) expect(l.late, `${l.place}\n${log}`).toBeLessThan(5);
    // Known to the signalmen by the way it was going, the player's own too.
    expect(run!.route).toBe(n.crossCountry!.description);
    expect([...been]).toEqual(expect.arrayContaining(['Branch Down', 'Branch Up', 'Down main']));
    // The same coaches to the end, and water enough even taking none on the way.
    const coaches = train.formation.filter((c) => !c.spec.traction && !c.label.startsWith('LMS tender')).map((c) => c.label);
    expect(run!.train.map((v) => v.label)).toEqual(expect.arrayContaining([...coaches, duty.engine]));
    expect(driest).toBeGreaterThan(0.15);
  }, 900_000);
});
