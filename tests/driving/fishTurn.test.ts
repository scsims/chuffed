import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, DutyRun, Railway, SwingBridge, Timetable, type RailwayEvent, type TimetableEvent, type Vehicle } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, playerDuties, quayName } from '../../src/world';

const DT = 1 / 30;

describe("a fishing harbour's turns", () => {
  it.each([1930, 4, 5, 7, 12])('are the empty vans out and the catch away, where there is one (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const fish = playerDuties(n, dayTimetable(n)).filter((d) => /^[DU]F/.test(d.id));
    expect(fish.map((d) => d.id.slice(0, 2))).toEqual(n.harbour ? ['DF', 'UF'] : []);
    if (!n.harbour) return;
    const [out, back] = [fish[0]!, fish[1]!];
    expect(out.summary).toContain('empty fish vans');
    expect(back.summary).toContain('catch');
    expect([!!out.night, !!back.night]).toEqual([false, true]);
    expect(out.train!.calls.at(-1)!.name).toBe(n.harbour.name);
    // From the quay itself, where there's a siding down to it.
    expect(back.train!.calls[0]!.name).toBe(n.fishQuays ? quayName(n.harbour.name) : n.harbour.name);
    for (const d of fish) expect(d.summary).toContain('8 ');
  });

  it('are standing at their first call from the start, however short the train', () => {
    const n = generateNetwork(12);
    for (const d of playerDuties(n, dayTimetable(n)).filter((x) => /^(DX|DF|UF)/.test(x.id))) {
      const railway = new Railway(n.track);
      const t = d.train!;
      const engine = railway.placeRake(t.enters.at, t.formation.map((c) => [c.spec, c.label])).find((v) => v.engine)!;
      const run = new DutyRun(railway, d, engine);
      run.update(d.bookOn);
      expect(run.calls[0]!.arrived, d.title).toBe(d.bookOn);
    }
  });

  it.each(['DF', 'UF'])('can be run end to end, to time, among the other trains (%s)', (kind) => {
    const n = generateNetwork(4);
    const day = dayTimetable(n);
    const duty = playerDuties(n, day).find((d) => d.id.startsWith(kind))!;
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
    const others = day.filter((t) => t.route === 'branch' && t.id !== train.id && t.enters.time > start - 45 * 60 && t.enters.time < end && !t.formation.some((c) => c.label === duty.engine));
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [train, ...others] });
    let run: DutyRun | null = null;
    const trouble: string[] = [];
    const events: TimetableEvent[] = [];
    for (let now = start - 45 * 60; now < end && !run?.finished; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) {
        b.signalman.update(DT);
        for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
      }
      const engine = timetable.running.find((r) => r.train.id === train.id)?.vehicles.find((v) => v.engine);
      if (engine) run ??= new DutyRun(railway, duty, engine);
      run?.update(now);
      for (const e of railway.drainEvents() as RailwayEvent[]) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
      events.push(...timetable.drainEvents());
    }
    const log = run?.calls.map((c) => `${c.call.name} ${c.arrived ?? ''} ${c.departed ?? ''} ${c.passed ?? ''}`).join('\n');
    expect(trouble, log).toEqual([]);
    expect(events.filter((e) => e.type === 'cancelled')).toEqual([]);
    expect(run?.finished, log).toBe(true);
    // Into its last platform to time, near enough.
    const last = run!.calls.at(-1)!;
    expect(last.arrived! - last.call.arrive!, log).toBeLessThan(3 * 60);
  }, 900_000);
});
