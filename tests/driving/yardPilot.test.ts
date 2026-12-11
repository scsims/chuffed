import { expect, it } from 'vitest';
import { buildJunctionBox, buildYardBox, Railway, Timetable, yardPilots, type RailwayEvent, type SignallingEvent } from '../../src/sim';
import { generateNetwork, workingDay } from '../../src/world';

const DT = 1 / 30;

/**
 * A computer Down goods puts its wagons off at every yard itself, and each
 * yard's pilot puts them away on a road: the goods keeps time, nothing's run
 * through, no signal's passed at danger, and the pilots get back home.
 */
it('the computer goods puts off at every yard, and the pilots put the wagons away', () => {
  const n = generateNetwork(42);
  const { trains } = workingDay(n);
  const goods = trains.find((t) => t.id.startsWith('DG'))!;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
  const boxes = [
    ...n.yards.map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
  ];
  const yards = n.yards.slice(1);
  const pilots = yardPilots(railway, yards.map((y) => y.layout));
  const end = Math.max(...goods.calls.map((c) => c.arrive ?? c.pass ?? c.depart ?? 0)) + 10 * 60;
  const day = trains.filter((t) => t.id[0] === 'D' && t.enters.time >= goods.enters.time - 15 * 60 && t.enters.time <= end);
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day, pilots });
  const rail: RailwayEvent[] = [];
  const signalling: SignallingEvent[] = [];
  const departed = new Map<string, number>();
  for (let now = goods.enters.time - 15 * 60; now < end + 20 * 60; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    rail.push(...railway.drainEvents());
    for (const e of timetable.drainEvents()) if (e.type === 'departed' && e.train.train === goods) departed.set(e.call.name, e.late);
  }
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
  expect(rail.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken')).toEqual([]);
  // Away from every yard it called at (all but the last, where it ends) about on time.
  const calls = goods.calls.filter((c) => c.depart !== undefined && c.work.some((w) => w.type === 'detach'));
  expect(calls.length).toBeGreaterThan(1);
  for (const c of calls) expect(departed.get(c.name), c.name).toBeLessThan(90);
  // Each yard's wagons on its roads, none left in the headshunt, and its pilot home.
  for (const y of yards) {
    const labels = new Set(goods.formation.filter((c) => c.for === n.places.find((p) => p.name === `${y.name} Sidings`)?.id).map((c) => c.label));
    if (!labels.size) continue;
    const onRoads = railway.vehicles.filter((v) => labels.has(v.label) && y.layout.roadSegments.includes(v.position.seg));
    expect(onRoads.length, y.name).toBe(labels.size);
    expect(pilots.get(y.layout.headshunt)!.phase, y.name).toBe('home');
  }
}, 600000);
