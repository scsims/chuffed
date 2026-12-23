import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildSmallYard, buildYardBox, COVERED_VAN, OPEN_WAGON_12T, PrivateSiding, Railway, Timetable, yardPilots, type RailwayEvent, type SignallingEvent, type Vehicle } from '../../src/sim';
import { allYards, generateNetwork, workingDay, quayName } from '../../src/world';

const DT = 1 / 30;

/** A town yard on its own, with its pilot and a works. */
function townYard(trade: 'mill' | 'gasWorks' = 'gasWorks') {
  const yard = buildSmallYard({ works: true });
  const railway = new Railway(yard.track);
  const pilot = yardPilots(railway, [yard]).get(yard.headshunt)!;
  const siding = new PrivateSiding(railway, yard.works!.siding, trade);
  pilot.siding = siding;
  const events: RailwayEvent[] = [];
  let now = 10 * 3600;
  const run = (seconds: number, done: () => boolean = () => false) => {
    const end = now + seconds;
    while (now < end && !done()) {
      now += DT;
      pilot.update(DT);
      siding.update(DT, now, () => false);
      railway.step(DT);
      events.push(...railway.drainEvents());
    }
    return done();
  };
  const clean = () => events.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken' || (e.type === 'buffer-impact' && e.speed > 1.5));
  const loaded = (seg: number, s: number, labels: string[], spec = OPEN_WAGON_12T) => {
    const rake = railway.placeRake({ seg, s, dir: 1 }, labels.map((l) => [spec, l]));
    for (const v of rake) v.load = 0.8 * v.spec.capacity;
    return rake;
  };
  return { yard, railway, pilot, siding, run, clean, loaded, at: (v: Vehicle) => v.position.seg };
}

describe("a town yard's private siding", () => {
  it('its wagons go straight into it off a goods, and the rest on to a road', () => {
    const { yard, pilot, siding, run, clean, loaded, at } = townYard();
    const cut = loaded(yard.headshunt, 35, ['a', 'b', 'c', 'works 1', 'works 2']);
    siding.send(cut.slice(3));
    expect(run(20 * 60, () => pilot.phase === 'home' && at(cut[0]!) !== yard.headshunt)).toBe(true);
    for (const v of cut.slice(3)) expect(at(v)).toBe(yard.works!.siding);
    for (const v of cut.slice(0, 3)) expect(yard.roadSegments).toContain(at(v));
    expect(clean()).toEqual([]);
    expect(pilot.snaps).toBe(0);
  }, 120_000);

  it('with a goods due they go on a road, and are fetched off it when there is time, whatever stands in front', () => {
    const { yard, pilot, siding, run, clean, loaded, at } = townYard();
    let free = false;
    pilot.freeFor = () => free;
    const cut = loaded(yard.headshunt, 35, ['a', 'b', 'works 1']);
    siding.send(cut.slice(2));
    expect(run(15 * 60, () => pilot.phase === 'home' && at(cut[0]!) !== yard.headshunt)).toBe(true);
    const road = at(cut[2]!);
    expect(yard.roadSegments).toContain(road);
    // Another lot in front of them.
    const front = loaded(road, 8, ['c', 'd']);
    run(60);
    expect(pilot.phase).toBe('home');
    free = true;
    expect(run(25 * 60, () => at(cut[2]!) === yard.works!.siding && pilot.phase === 'home')).toBe(true);
    for (const v of [...front, ...cut.slice(0, 2)]) expect(yard.roadSegments).toContain(at(v));
    expect(clean()).toEqual([]);
    expect(pilot.snaps).toBe(0);
  }, 120_000);

  it('the works empties what it is sent, loads what can go away loaded, and the pilot brings them out', () => {
    const { yard, pilot, siding, run, clean, loaded, at } = townYard('mill');
    const coal = loaded(yard.works!.siding, 40, ['Bank Mill 4'])[0]!;
    const van = loaded(yard.works!.siding, 60, ['LMS 508812'], COVERED_VAN)[0]!;
    siding.send([coal, van]);
    run(10 * 60);
    expect(coal.load).toBeLessThan(0.8 * coal.spec.capacity);
    expect(coal.load).toBeGreaterThan(0);
    expect(run(4 * 3600, () => pilot.phase === 'home' && yard.roadSegments.includes(at(coal)) && yard.roadSegments.includes(at(van)))).toBe(true);
    expect(coal.load).toBe(0);
    expect(van.load).toBeCloseTo(0.55 * van.spec.capacity);
    expect(clean()).toEqual([]);
    expect(pilot.snaps).toBe(0);
  }, 240_000);

  it('a mill works by day, and stops for its dinner; a gas works never stops', () => {
    for (const [trade, hour, works] of [['mill', 10, true], ['mill', 12.5, false], ['mill', 3, false], ['gasWorks', 3, true]] as const) {
      const { yard, siding, loaded } = townYard(trade);
      const [v] = loaded(yard.works!.siding, 40, ['x 1']);
      siding.send([v!]);
      const before = v!.load;
      for (let t = 0; t < 60; t++) siding.update(1, hour * 3600, () => false);
      expect(v!.load < before, `${trade} at ${hour}`).toBe(works);
    }
  });
});

/** Through a morning's goods: every works gets its wagons, and no goods is late away for it. */
it('through a morning the pilots serve the works between the goods', () => {
  const n = generateNetwork(3);
  const { trains } = workingDay(n);
  const from = 8.5 * 3600;
  const to = 13.5 * 3600;
  const day = trains.filter((t) => t.kind === 'goods' && t.id.startsWith('DG') && t.enters.time > from && t.enters.time < to - 2 * 3600);
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
  const boxes = [...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)), ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)), ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe))];
  const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
  const towns = n.yards.slice(1).filter((y) => y.works && y.layout.works);
  for (const y of towns) pilots.get(y.layout.headshunt)!.siding = new PrivateSiding(railway, y.layout.works!.siding, y.works!.kind);
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day, pilots });
  const rail: RailwayEvent[] = [];
  const signalling: SignallingEvent[] = [];
  const late: string[] = [];
  const served = new Map(towns.map((y) => [y.name, new Set<string>()]));
  let k = 0;
  for (let now = from; now < to; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    rail.push(...railway.drainEvents().filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken'));
    for (const e of timetable.drainEvents()) if (e.type === 'departed' && e.late > 150 && towns.some((y) => e.call.name.startsWith(`${y.name} Sidings`))) late.push(`${e.train.train.id} ${e.call.name} ${e.late.toFixed(0)}`);
    if (k++ % 300 === 0) for (const y of towns) for (const v of railway.vehicles) if (v.position.seg === y.layout.works!.siding && !railway.coupledSet(v).some((o) => o.engine)) served.get(y.name)!.add(v.label);
  }
  const wanted = towns.map((y) => [y.name, day.flatMap((t) => t.formation).filter((c) => c.siding === `${y.works!.name} siding`).length] as const);
  expect(wanted.some(([, count]) => count > 0)).toBe(true);
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
  expect(rail).toEqual([]);
  for (const [name, count] of wanted) expect(served.get(name)!.size, name).toBe(count);
  expect(late).toEqual([]);
  for (const y of towns) expect(pilots.get(y.layout.headshunt)!.snaps, y.name).toBe(0);
}, 900_000);
