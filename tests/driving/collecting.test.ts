import { expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, COVERED_VAN, ELSEWHERE, OPEN_WAGON_12T, PutOff, Railway, Timetable, WagonStock, YardGoods, yardPilots, type RailwayEvent, type SignallingEvent, type Vehicle } from '../../src/sim';
import { allYards, generateNetwork, stockPlaces, workingDay, quayName } from '../../src/world';

const DT = 1 / 30;

/**
 * The goods that collects goes from yard to yard with what each has done
 * with: its engine goes in for the wagons the pilot has ready, brings them
 * out on to the train, and it's away to time. Off the line, they're the
 * rest of the railway's, to be worked back.
 */
it('a goods collects the finished wagons from every yard, and keeps time', () => {
  const n = generateNetwork(42);
  const goods = workingDay(n).trains.find((x) => x.id.startsWith('DC'))!;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
  const boxes = [
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
  ];
  const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
  const yards = n.yards.slice(1).filter((y) => y.kind !== 'marshalling');
  const ready: Vehicle[] = [];
  for (const y of yards) {
    const yardGoods = (pilots.get(y.layout.headshunt)!.goods = new YardGoods(railway, y.layout.roadSegments));
    const rake = railway.placeRake({ seg: y.layout.roadSegments[1]!, s: 60, dir: 1 }, [[OPEN_WAGON_12T, `${y.name} 1`], [COVERED_VAN, `LMS 5${y.layout.headshunt}`], [OPEN_WAGON_12T, `${y.name} 2`]]);
    for (const v of rake) yardGoods.done(v);
    ready.push(...rake);
  }
  const stock = new WagonStock(stockPlaces(n));
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [goods], pilots, stock });
  const rail: RailwayEvent[] = [];
  const signalling: SignallingEvent[] = [];
  const late: Record<string, number> = {};
  const snapped: string[] = [];
  const visits = new Set<PutOff>();
  let gone: Vehicle[] | null = null;
  let longest = 0;
  const end = Math.max(...goods.calls.map((c) => c.arrive ?? 0)) + 40 * 60;
  for (let now = goods.enters.time - 600; now < end && !gone; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    rail.push(...railway.drainEvents());
    const r = timetable.trains[0];
    if (r?.putOff) visits.add(r.putOff);
    if (r) longest = Math.max(longest, r.vehicles.reduce((s, v) => s + v.spec.lengthOverBuffers, 0));
    if (r?.refuge?.snapped) snapped.push(`${r.refuge.snapped} at ${now}`);
    for (const e of timetable.drainEvents()) {
      if (e.type === 'departed') late[e.call.name] = e.late;
      if (e.type === 'gone') gone = e.train.vehicles;
    }
  }
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
  expect(rail.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken')).toEqual([]);
  expect(snapped).toEqual([]);
  expect(visits.size).toBe(yards.length);
  for (const p of visits) expect(p.snapped).toBe(false);
  for (const y of yards) expect(pilots.get(y.layout.headshunt)!.snaps, y.name).toBe(0);
  // Away from each in good time; and no longer than it may be.
  for (const c of goods.calls) if (c.depart !== undefined) expect(late[c.name], c.name).toBeLessThan(120);
  const most = goods.calls.flatMap((c) => c.work).find((w) => w.type === 'collect')!;
  expect(longest).toBeLessThanOrEqual(most.type === 'collect' ? most.length : 0);
  // Every one of them, with the van still at the back.
  expect(gone).not.toBeNull();
  for (const v of ready) expect(gone, v.label).toContain(v);
  expect(gone!.at(-1)!.spec.kind).toBe('brake-van');
  expect(stock.at(ELSEWHERE).map((c) => c.label)).toEqual(expect.arrayContaining(ready.map((v) => v.label)));
}, 900_000);
