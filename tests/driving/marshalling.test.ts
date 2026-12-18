import { expect, it } from 'vitest';
import { AutoFireman, buildJunctionBox, buildSmallYard, buildYardBox, MARSHALLING_YARD, Railway, Reception, RECEPTION_ROADS, Timetable, yardPilots, type RailwayEvent, type SignallingEvent, type Vehicle } from '../../src/sim';
import { generateNetwork, marshallingRoads, workingDay } from '../../src/world';

const DT = 1 / 30;

/**
 * A through goods in to the marshalling yard, stood engine first on its
 * exit as its refuge leaves it, the pilot out of the way on a road of the
 * fan: on to a reception road, the engine off to the engine siding; then
 * the pilot draws it out over the neck and sorts it, every wagon to the
 * road for its yard and the van to the vans' road, and goes home.
 */
it('a through goods is put on a reception road, and the pilot sorts it into the fan', () => {
  const n = generateNetwork(1930);
  const whole = workingDay(n).trains.find((t) => t.id.startsWith('UT'))!;
  // The van, the first sixteen wagons behind the engine, and the engine: enough for every road, in half the time.
  const wagonsOf = whole.formation.filter((c) => c.for);
  const through = { ...whole, formation: [whole.formation[0]!, ...wagonsOf.slice(-16), ...whole.formation.filter((c) => c !== whole.formation[0] && !c.for)] };
  const yard = buildSmallYard({ size: MARSHALLING_YARD });
  const railway = new Railway(yard.track);
  const pilot = yardPilots(railway, [yard]).get(yard.headshunt)!;
  // Starting stock on the fan, as the game has: something on every road but the reception roads.
  for (let k = RECEPTION_ROADS; k < yard.roadSegments.length; k++) {
    const seg = yard.roadSegments[k]!;
    railway.placeRake({ seg, s: yard.track.segment(seg).length - 70, dir: 1 }, Array.from({ length: 8 }, () => through.formation[1]!.spec));
  }
  // Out of the neck for it.
  pilot.sendOut();
  for (let t = 0; t < 10 * 60 && pilot.phase !== 'parked'; t += DT) {
    pilot.update(DT);
    railway.step(DT);
  }
  expect(pilot.phase).toBe('parked');
  const holder = {};
  expect(pilot.claim(holder, false)).toBe(true);
  // The train stood on the exit, engine first, the van just inside the exit signal, as a refuge leaves it.
  yard.track.setPoints(yard.ladder[0]!, 'reverse');
  const exit = yard.sites.yardExit;
  const rearOf = yard.track.move({ ...exit, dir: (-exit.dir) as 1 | -1 }, 12).position;
  const placed = railway.placeRake(rearOf, through.formation.map((c) => [c.spec, c.label]));
  placed.forEach((v, i) => (v.load = v.spec.capacity * through.formation[i]!.load));
  const train = [...placed].reverse();
  const engine = train.find((v) => v.engine)!;
  engine.autoFireman = new AutoFireman();
  engine.engine!.standIdle();
  const reception = new Reception(railway, train, pilot);
  const events: RailwayEvent[] = [];
  let t = 0;
  for (; t < 40 * 60 && !reception.done; t += DT) {
    reception.update(DT);
    pilot.update(DT);
    railway.step(DT);
    events.push(...railway.drainEvents());
  }
  expect(reception.done).toBe(true);
  expect(reception.snapped).toBe(false);
  // On a reception road, the van's brake down; the engine and tender in the engine siding.
  const wagons = train.filter((v) => !v.engine && v.spec.kind !== 'tender');
  expect(reception.left).toEqual(wagons);
  for (const v of wagons) expect(yard.roadSegments.slice(0, RECEPTION_ROADS)).toContain(v.position.seg);
  expect(train.at(-1)!.handBrakeOn).toBe(true);
  for (const v of train.filter((v) => !wagons.includes(v))) expect(v.position.seg).toBe(yard.engineSiding!.siding);

  // The pilot's to sort it.
  const roads = new Map(through.formation.filter((c) => c.sortTo !== undefined).map((c) => [c.label, c.sortTo!]));
  pilot.receive(wagons, (v) => roads.get(v.label));
  pilot.release(holder);
  for (t = 0; t < 3 * 3600 && (pilot.toSort > 0 || pilot.phase !== 'home'); t += DT) {
    pilot.update(DT);
    railway.step(DT);
    events.push(...railway.drainEvents());
  }
  expect(pilot.toSort).toBe(0);
  expect(pilot.phase).toBe('home');
  expect(pilot.snaps).toBe(0);
  const road = (v: Vehicle) => yard.roadSegments.indexOf(v.position.seg) + 1;
  for (const v of wagons) expect([v.label, road(v)]).toEqual([v.label, roads.get(v.label)]);
  const { vans } = marshallingRoads(n);
  expect(road(train.at(-1)!)).toBe(vans);
  expect(events.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken')).toEqual([]);
  // Sorting a train of thirty-odd wagons takes the best part of an hour, not all day.
  expect(t).toBeLessThan(2 * 3600);
}, 600000);

/**
 * The computer's through goods, on the railway with everything else about:
 * in from the east, over the crossover and into the marshalling yard, its
 * train left on a reception road for the pilot, its engine off to the
 * engine siding (and on shed, unseen). Nothing's run through, and no
 * signal's passed at danger.
 */
it.each([1930, 42])('the computer through goods comes in, and leaves its train for the pilot (seed %i)', (seed) => {
  const n = generateNetwork(seed);
  const { trains } = workingDay(n);
  const through = trains.find((t) => t.id.startsWith('UT'))!;
  const last = through.calls.at(-1)!;
  expect(last.work).toMatchObject([{ type: 'refuge', receive: true }]);
  const yard = n.yards.find((y) => y.kind === 'marshalling')!;
  expect(last.name).toBe(`${yard.name} Sidings (into the yard)`);
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
  const boxes = [
    ...n.yards.map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
  ];
  const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
  const pilot = pilots.get(yard.layout.headshunt)!;
  const until = last.arrive! + 60 * 60;
  const day = trains.filter((t) => t.enters.time >= through.enters.time - 15 * 60 && t.enters.time <= until);
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day, pilots });
  const rail: RailwayEvent[] = [];
  const signalling: SignallingEvent[] = [];
  let arrived: number | undefined;
  for (let now = through.enters.time - 15 * 60; now < until && !(arrived !== undefined && pilot.toSort > 0); now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    rail.push(...railway.drainEvents());
    for (const e of timetable.drainEvents()) if (e.type === 'arrived' && e.train.train === through && e.call.name === last.name) arrived = now;
  }
  expect(arrived).toBeDefined();
  expect(Math.abs(arrived! - last.arrive!)).toBeLessThan(5 * 60);
  expect(pilot.toSort).toBe(1);
  const labels = new Set(through.formation.filter((c) => c.sortTo !== undefined).map((c) => c.label));
  const left = railway.vehicles.filter((v) => labels.has(v.label));
  expect(left.length).toBe(labels.size);
  for (const v of left) expect(yard.layout.roadSegments.slice(0, RECEPTION_ROADS)).toContain(v.position.seg);
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
  expect(rail.filter((e) => e.type === 'points-run-through').map((e) => (e as { points: string }).points)).toEqual([]);
}, 600000);
