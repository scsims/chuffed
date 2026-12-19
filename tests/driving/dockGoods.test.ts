import { expect, it } from 'vitest';
import { BRAKE_VAN_20T, buildDockBox, buildYardBox, goodsTrain, Railway, railwayTime, Timetable, yardPilots, type SignallingEvent, type Vehicle, type VehicleSpec } from '../../src/sim';
import { allYards, DockWork, dockWaiting, generateNetwork, marshallingRoads, mulberry32, workingDay } from '../../src/world';

const DT = 1 / 30;

/**
 * A docks's goods through its whole round, with the line to itself: made up
 * in the marshalling yard from the road for the docks, set back in off the
 * Up main, its wagons left on the quay and the loaded ones taken away; and
 * then the cranes empty what it left, and load it again for the next.
 */
it.each([42, 30])('a goods takes its wagons down to the quays and brings the loaded ones away, and the cranes turn the others round (seed %i)', (seed) => {
  const n = generateNetwork(seed);
  const { trains } = workingDay(n);
  const goods = trains.find((t) => t.id.startsWith('UQ'))!;
  const [from, docks] = goods.calls;
  const railway = new Railway(n.track);
  // What the through goods have brought on for the docks, sorted on to their road; and vans on theirs.
  const yard = n.yards.find((y) => y.kind === 'marshalling')!.layout;
  const roads = marshallingRoads(n);
  const place = (road: number, rake: Array<[VehicleSpec, string]>) => {
    const seg = yard.roadSegments[road - 1]!;
    const laid = rake.reduce((m, [spec]) => m + spec.lengthOverBuffers + spec.couplingSlack, 0);
    return railway.placeRake({ seg, s: n.track.segment(seg).length - 4 - laid, dir: 1 }, rake);
  };
  const exports = goodsTrain(900, [{ place: docks!.place, count: 8, traffic: 'docks' }]).filter((c) => c.for);
  const brought = place(roads.place.get(docks!.place)!, exports.map((c) => [c.spec, c.label]));
  brought.forEach((v, i) => {
    v.load = v.spec.capacity * exports[i]!.load;
    v.cargo = exports[i]!.cargo ?? v.cargo;
  });
  place(roads.vans, [[BRAKE_VAN_20T, 'van 1'], [BRAKE_VAN_20T, 'van 2']]).forEach((v) => (v.handBrakeOn = true));

  let timetable: Timetable | null = null;
  const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
  const boxes = [...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)), buildDockBox(railway, n.docks.junction, 'Docks', describe)];
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [goods], pilots: yardPilots(railway, n.yards.slice(1).map((y) => y.layout)) });
  const work = new DockWork(railway, n.docks, mulberry32(seed), dockWaiting(n));
  const waiting = railway.vehicles.filter((v) => v.position.seg === n.docks.quays.north);
  expect(waiting.length).toBeGreaterThan(8);

  const trouble: string[] = [];
  const signalling: SignallingEvent[] = [];
  const at: Record<string, number> = {};
  let away: Vehicle[] = [];
  let snapped = false;
  const until = goods.calls.at(-1)!.arrive! + 30 * 60;
  for (let now = goods.enters.time - 60; now < until && !at['gone']; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    work.update(DT);
    for (const e of railway.drainEvents()) {
      const where = (v: Vehicle) => `${v.label} on ${n.track.segment(v.position.seg).name}`;
      if (e.type === 'points-run-through') trouble.push(`${railwayTime(now)} ${e.points} run through`);
      if (e.type === 'coupling-broken') trouble.push(`${railwayTime(now)} parted: ${where(e.a)}, ${where(e.b)}`);
    }
    const running = timetable.trains[0];
    if (running?.exchange && 'snapped' in running.exchange && running.exchange.snapped) snapped = true;
    for (const e of timetable.drainEvents()) {
      at[e.type === 'arrived' || e.type === 'departed' ? `${e.type} ${e.call.name}` : e.type] = now;
      if (e.type === 'departed' && e.call === docks) away = [...running!.vehicles];
    }
  }
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
  expect(trouble).toEqual([]);
  expect(snapped).toBe(false);
  // To time, there and away.
  expect(Math.abs(at[`departed ${from!.name}`]! - from!.depart!)).toBeLessThan(3 * 60);
  expect(Math.abs(at[`arrived ${docks!.name}`]! - docks!.arrive!)).toBeLessThan(4 * 60);
  expect(Math.abs(at[`departed ${docks!.name}`]! - docks!.depart!)).toBeLessThan(5 * 60);
  expect(at[`arrived ${goods.calls.at(-1)!.name}`]).toBeLessThan(goods.calls.at(-1)!.arrive! + 5 * 60);
  // The loaded wagons with it, its own left on the other quay road.
  for (const v of waiting) expect(away).toContain(v);
  expect(away.some((v) => brought.includes(v))).toBe(false);
  expect(brought.every((v) => v.position.seg === n.docks.quays.south)).toBe(true);

  // The cranes have them all emptied and loaded within the time before the next.
  let t = 0;
  for (; t < 3 * 3600 && !work.ready; t += DT) {
    work.update(DT);
    railway.step(DT);
  }
  expect(work.ready).toBe(true);
  for (const v of brought) {
    if (v.cargo === 'coal') expect(v.load).toBeLessThan(1);
    else expect(v.load).toBeGreaterThan(v.spec.capacity * 0.4);
  }
}, 900_000);
