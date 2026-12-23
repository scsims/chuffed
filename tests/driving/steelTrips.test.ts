import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, InternalPilot, MineralSidings, OPEN_WAGON_12T, Railway, Timetable, worksEngine, WorksPilot, type Cargo, type TimetableEvent, type Vehicle } from '../../src/sim';
import { allYards, generateNetwork, internalRailwaySpecs, mineralSidingsSpec, workingDay, worksPilotSpec, quayName } from '../../src/world';

const DT = 1 / 30;

describe("a steelworks's main line traffic", () => {
  it.each([
    [3, 'ore', 'Ore road 1'],
    [3, 'steel', 'Rail road'],
    [30, 'coal', 'Works siding 1'],
  ] as Array<[number, Cargo, string]>)("is turned round where it's for, clear of the works's other engines (seed %i, %s, %s)", (seed, what, road) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const m = n.minerals.find((x) => x.kind === 'steelworks')!;
    const trip = trains.find((t) => t.route === m.description && t.formation.some((c) => c.for && c.cargo === what))!;
    const railway = new Railway(n.track);
    const sidings = new MineralSidings(railway, mineralSidingsSpec(n, m, trains, trip.enters.time));
    const spec = worksPilotSpec(n, m);
    // The trip's been: its wagons on Road 1, the van at the near end, and Road 3 clear.
    railway.removeVehicles(railway.vehicles.filter((v) => v.position.seg === spec.road3Stand.seg));
    const items = trip.formation.filter((c) => c.for || c.spec.kind === 'brake-van');
    const at = n.places.find((p) => p.kind === 'works' && p.branch === m.name)!.roads.find((r) => r.name === 'Road 1')!.at;
    const length = items.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0);
    const rake = railway.placeRake(n.track.move(at, -length - 2).position, items.map((c) => [c.spec, c.label]));
    rake.forEach((v, i) => {
      v.load = v.spec.capacity * items[i]!.load;
      v.cargo = items[i]!.cargo ?? v.cargo;
    });
    rake[0]!.handBrakeOn = true;
    const wagons = rake.slice(1);
    const came = wagons.map((v) => [v.load, v.cargo] as const);
    const main = worksEngine(m.kind, m.name, 1);
    const works = new WorksPilot(railway, spec, sidings, main.spec, main.label);
    const pilots = internalRailwaySpecs(m).map((s, k) => {
      const own = worksEngine(m.kind, m.name, 4 + 3 * k);
      return new InternalPilot(railway, s, OPEN_WAGON_12T, own.spec, own.label);
    });
    works.ignore = (v) => pilots.some((p) => p.owns(v));
    const trouble: string[] = [];
    /** The roads they were on as they were loaded or emptied. */
    const roads = new Set<string>();
    let t = 0;
    for (; works.cycles === 0 && t < 70 * 60 && !trouble.length; t += DT) {
      const before = wagons.map((v) => v.load);
      works.update(DT);
      wagons.forEach((v, i) => {
        if (v.load !== before[i]) roads.add(n.track.segment(v.position.seg).name!);
      });
      for (const p of pilots) p.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken' || (e.type === 'buffer-impact' && e.speed > 1.5)) trouble.push(`${e.type} at ${(t / 60).toFixed(1)} min`);
    }
    expect(trouble).toEqual([]);
    expect([works.cycles, works.snaps, ...pilots.map((p) => p.snaps)]).toEqual([1, 0, 0, 0]);
    expect([...roads]).toEqual([road]);
    // Ready for the next trip well before it's due.
    expect(t / 60).toBeLessThan(45);
    wagons.forEach((v, i) => {
      expect(v.load, v.label).toBeCloseTo(came[i]![0] > 0 ? 0 : v.spec.capacity);
      expect(v.cargo).toBe(came[i]![1]);
      expect(v.position.seg).toBe(spec.road3Stand.seg);
    });
    expect(railway.coupledSet(wagons[0]!)).toHaveLength(rake.length);
    // Every set of points at the works back as it was.
    for (const b of spec.berths!) for (const [id] of b.points) expect(n.track.points(id).setting, id).toBe('normal');
  }, 900_000);

  it('goes by the timetable: coal out to it, and its steel away (seed 3)', () => {
    const n = generateNetwork(3);
    const { trains } = workingDay(n);
    const m = n.minerals.find((x) => x.kind === 'steelworks')!;
    const trip = trains.find((t) => t.route === m.description && t.formation.some((c) => c.for && c.cargo === 'coal'))!;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
    const boxes = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
      ...n.minerals.map((x) => buildJunctionBox(railway, x.layout, x.junction, { ...describe, branch: x.description })),
    ];
    const sidings = new MineralSidings(railway, mineralSidingsSpec(n, m, trains, trip.enters.time));
    const steel = railway.vehicles.filter((v) => v.cargo === 'steel');
    expect(steel).toHaveLength(6);
    expect(steel.every((v) => v.load === v.spec.capacity)).toBe(true);
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [trip], sidings: [sidings] });
    const events: TimetableEvent[] = [];
    let broken = 0;
    let snapped = false;
    let taken: Vehicle[] = [];
    let refuge: string | null | undefined;
    const end = trip.calls.at(-1)!.arrive! + 20 * 60;
    for (let now = trip.enters.time - 60; now < end; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) b.signalman.update(DT);
      for (const e of railway.drainEvents()) if (e.type === 'coupling-broken' || e.type === 'points-run-through') broken++;
      events.push(...timetable.drainEvents());
      const x = timetable.running[0]?.exchange;
      if (x?.snapped) snapped = true;
      if (x?.done && !taken.length) taken = x.train;
      const gone = events.find((e) => e.type === 'gone');
      if (gone?.type === 'gone') {
        if (gone.train.ended) refuge = gone.train.refuge?.snapped ?? null;
        break;
      }
    }
    expect([snapped, broken]).toEqual([false, 0]);
    expect(steel.every((v) => taken.includes(v))).toBe(true);
    // Back into the depot by itself, and not much behind time.
    expect(refuge).toBe(null);
    const last = trip.calls.at(-1)!.name;
    expect((events.find((e) => e.type === 'arrived' && e.call.name === last) as { late: number }).late).toBeLessThan(10 * 60);
    expect(railway.vehicles.filter((v) => v.cargo === 'coal' && v.load > 0)).toHaveLength(14);
  }, 900_000);
});
