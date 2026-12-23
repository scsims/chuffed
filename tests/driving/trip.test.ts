import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, DutyRun, MineralSidings, Railway, Timetable, worksEngine, WorksPilot, type RailwayEvent, type TimetableEvent, type Vehicle } from '../../src/sim';
import { allYards, generateNetwork, mineralSidingsSpec, playerDuties, workingDay, worksPilotSpec, quayName } from '../../src/world';

const DT = 1 / 30;

describe('the mineral trips', () => {
  it.each([1930, 42, 7])('times two a day to each works, and three to a steelworks, out and back clear of the other trains (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains, diagrams } = workingDay(n);
    for (const m of n.minerals) {
      const trips = trains.filter((t) => t.kind === 'mineral' && t.route === m.description);
      expect(trips, m.name).toHaveLength(m.kind === 'steelworks' ? 3 : 2);
      for (const t of trips) {
        const at = t.calls.find((c) => c.work.some((w) => w.type === 'exchange'))!;
        expect(at.name).toBe(m.name);
        expect(at.depart! - at.arrive!).toBeGreaterThanOrEqual(20 * 60);
        // Worked by an engine of the day's diagrams, its wagons its own.
        expect(diagrams.some((d) => d.trains.includes(t.id))).toBe(true);
        expect(t.formation.filter((c) => c.for === at.place).length).toBeGreaterThan(5);
      }
      // One engine in steam: the next doesn't go up the branch before the last is off it.
      trips.slice(1).forEach((b, k) => {
        const a = trips[k]!;
        const off = a.calls.find((c) => c.place === a.calls.find((x) => x.work.length)!.place && c.depart !== undefined)!;
        expect(b.calls[0]!.depart!).toBeGreaterThan(off.depart!);
      });
    }
  });

  it.each([1930, 42, 7])('runs out to the works, swaps its wagons, and brings the others back into the goods depot (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    // The first works along the line whose trip is a player's turn, kept as the timetable's driver works it: the jobs
    // are the ones he does.
    const duties = playerDuties(n, trains);
    const m = n.minerals.find((x) => duties.some((d) => d.train?.route === x.description))!;
    const duty = duties.find((d) => d.train?.route === m.description) ?? null;
    // The trip that's a turn, if one is; else the works's first.
    const trip = trains.find((t) => t.id === duty?.train?.id) ?? trains.find((t) => t.kind === 'mineral' && t.route === m.description)!;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
    const boxes = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
      ...n.minerals.map((x) => buildJunctionBox(railway, x.layout, x.junction, { ...describe, branch: x.description })),
    ];
    const junction = boxes[boxes.length - n.minerals.length + n.minerals.indexOf(m)]!.signalman;
    const intoBranch = junction.routes.find((r) => r.staff === 'give')!;
    let run: DutyRun | null = null;
    let engine: Vehicle | null = null;
    let staffOut = false;
    let refused = false;
    const staffEvents: boolean[] = [];
    const spec = mineralSidingsSpec(n, m);
    const sidings = new MineralSidings(railway, spec);
    const waiting = new Set(spec.waiting.map((w) => w.label));
    const brought = new Set(trip.formation.filter((c) => c.for).map((c) => c.label));
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [trip], sidings: [sidings] });
    const events: TimetableEvent[] = [];
    const rail: RailwayEvent[] = [];
    const end = trip.calls.at(-1)!.arrive! + 20 * 60;
    let snapped = false;
    let backwards = false;
    /** How it got into the depot at the end: by itself, or put there. */
    let inDepot: string | null | undefined;
    for (let now = trip.enters.time - 60; now < end; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) b.signalman.update(DT);
      for (const e of junction.drainEvents()) if (e.type === 'staff') staffEvents.push(e.given);
      engine ??= railway.vehicles.find((v) => v.label === trip.formation.at(-1)!.label || (v.engine && trip.formation.some((c) => c.label === v.label))) ?? null;
      if (engine && duty?.train?.id === trip.id) run ??= new DutyRun(railway, duty, engine);
      run?.update(now);
      // While the trip's at the works, its engine has the staff, and no other train's let on to the branch.
      if (timetable.running[0]?.exchange && !staffOut) {
        staffOut = junction.staff?.with === engine;
        refused = !junction.request(intoBranch);
      }
      events.push(...timetable.drainEvents());
      rail.push(...railway.drainEvents());
      const r = timetable.running[0];
      if (r?.exchange?.snapped) snapped = true;
      if (r?.driver.backwards) backwards = true;

      const gone = events.find((e) => e.type === 'gone');
      if (gone?.type === 'gone') {
        if (gone.train.ended) inDepot = gone.train.refuge?.snapped ?? null;
        break;
      }
    }
    const log = events.map((e) => `${e.type} ${'call' in e ? e.call.name : ''} ${'late' in e ? Math.round(e.late) : ''}`).join('\n');
    expect(snapped, log).toBe(false);
    expect(backwards).toBe(true);
    // Over the crossover and into the depot's headshunt at the end, tender first, by itself.
    expect(inDepot, log).toBe(null);
    // At the works on time, away on time, and in to the depot not much behind.
    const at = (type: string, name: string) => events.find((e) => e.type === type && 'call' in e && e.call.name === name) as { late: number } | undefined;
    expect(at('arrived', m.name)?.late, log).toBeLessThan(5 * 60);
    expect(at('departed', m.name)?.late, log).toBeLessThan(60);
    expect(at('arrived', trip.calls.at(-1)!.name)?.late, log).toBeLessThan(10 * 60);
    expect(rail.filter((e) => e.type === 'coupling-broken'), log).toEqual([]);
    // It took the waiting wagons away (gone with it from the depot); what it brought stands on Road 1.
    expect(railway.vehicles.some((v) => waiting.has(v.label))).toBe(false);
    const road1 = n.track.segment(spec.road1).name;
    const left = railway.vehicles.filter((v) => brought.has(v.label));
    expect(left).toHaveLength(brought.size);
    expect(left.every((v) => n.track.segment(v.position.seg) === n.track.segment(spec.road1))).toBe(true);
    expect(road1).toBe('Road 1');
    // The staff out with it up the branch, and back from it coming off.
    expect(staffOut).toBe(true);
    expect(refused).toBe(true);
    expect(staffEvents).toEqual([true, false]);
    expect(junction.staff?.with).toBe(null);
    // Worked as the player's turn, every job's done and every call made.
    expect(run).not.toBe(null);
    expect(run!.done, log).toEqual(run!.duty.tasks.map(() => true));
    expect(run!.finished, JSON.stringify(run!.calls.map((c) => [c.call.name, c.arrived, c.departed, c.passed]))).toBe(true);
    // And once it's gone, the works's engine has them loaded and waiting in Road 3 for the next.
    const barclay = worksEngine(m.kind, m.name, 1);
    const pilot = new WorksPilot(railway, worksPilotSpec(n, m), sidings, barclay.spec, barclay.label);
    for (let t = 0; t < 60 * 60 && pilot.cycles === 0 && pilot.snaps === 0; t += DT) {
      pilot.update(DT);
      railway.step(DT);
    }
    expect(pilot.cycles).toBe(1);
    expect(pilot.snaps).toBe(0);
    expect(left.every((v) => v.position.seg === spec.road3Stand.seg)).toBe(true);
    expect(left.filter((v) => v.spec.kind !== 'brake-van').every((v) => Math.abs(v.load - v.spec.capacity * spec.load) < 1e-6)).toBe(true);
  }, 400_000);
});
