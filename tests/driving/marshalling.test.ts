import { expect, it } from 'vitest';
import { AutoFireman, BRAKE_VAN_20T, buildDockBox, buildJunctionBox, buildQuayBox, buildSmallYard, buildYardBox, Departure, engineAtFront, FOWLER_4F, MADE_UP_IN, MARSHALLING_YARD, OPEN_WAGON_12T, Railway, Reception, RECEPTION_ROADS, Timetable, yardPilots, type RailwayEvent, type SignallingEvent, type Vehicle } from '../../src/sim';
import { allYards, generateNetwork, marshallingRoads, workingDay, quayName } from '../../src/world';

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
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
    // (The docks's goods is about while it's on its way.)
    buildDockBox(railway, n.docks.junction, 'Docks', describe),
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

/**
 * A train made up by the pilot from the fan, and its engine, come off shed
 * into the engine siding, getting on to it: away east, the pilot leaves it
 * on the neck, a van at the back, and she runs tender first on to it and
 * draws it out to the exit signal; away over the crossover, he pushes it
 * on to a reception road, the van at the far end, and she draws it out on
 * to the neck and sets it back to the signal. Each road's cut comes whole,
 * with one van; nothing's run through, nor given up.
 */
it.each([false, true])('the pilot makes up a train from the fan, and its engine takes it out to the exit signal (over the crossover: %s)', (up) => {
  const yard = buildSmallYard({ size: MARSHALLING_YARD });
  const track = yard.track;
  const railway = new Railway(track);
  const pilot = yardPilots(railway, [yard]).get(yard.headshunt)!;
  const n = yard.roadSegments.length;
  // Two cuts on each road, at the far end, as they're left sorted; the vans on the last, their brakes down.
  for (let k = RECEPTION_ROADS; k < n - 1; k++) {
    const seg = yard.roadSegments[k]!;
    railway.placeRake({ seg, s: track.segment(seg).length - 100, dir: 1 }, Array.from({ length: 6 }, () => OPEN_WAGON_12T));
    railway.placeRake({ seg, s: track.segment(seg).length - 40, dir: 1 }, Array.from({ length: 4 }, () => OPEN_WAGON_12T));
  }
  const vans = yard.roadSegments[n - 1]!;
  railway.placeRake({ seg: vans, s: track.segment(vans).length - 70, dir: 1 }, Array.from({ length: 5 }, () => BRAKE_VAN_20T)).forEach((v) => (v.handBrakeOn = true));
  const siding = yard.engineSiding!.siding;
  const items = engineAtFront(FOWLER_4F, 'LMS 4400').map((c) => [c.spec, c.label] as [typeof c.spec, string]);
  const light = up ? railway.placeRake({ seg: siding, s: track.segment(siding).length - 5, dir: -1 }, items) : railway.placeRake({ seg: siding, s: 5, dir: 1 }, items);
  const engine = light.find((v) => v.engine)!;
  engine.autoFireman = new AutoFireman();
  engine.engine!.standIdle();
  const roads = up ? [3] : [8, 4];
  const order = up ? { roads, vans: n - 1, van: 'last' as const, stow: RECEPTION_ROADS - 1, length: 360 } : { roads, vans: n - 1, van: 'first' as const, length: 360 };
  const before = new Map(roads.map((k) => [k, railway.vehicles.filter((v) => v.position.seg === yard.roadSegments[k])]));
  const departure = new Departure(railway, light, pilot, order, up, yard.sites.yardExit);
  const events: RailwayEvent[] = [];
  let t = 0;
  for (; t < 2 * 3600 && !departure.done; t += DT) {
    departure.update(DT);
    pilot.update(DT);
    railway.step(DT);
    events.push(...railway.drainEvents());
  }
  expect(departure.done).toBe(true);
  expect([departure.failed, departure.snapped, pilot.snaps]).toEqual([false, false, 0]);
  expect(events.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken')).toEqual([]);
  // The whole train coupled up, engine first, a van alone at the back, its brakes off; everything off each road it was to come off.
  const train = departure.train;
  expect(train[0]).toBe(engine);
  expect(new Set(railway.coupledSet(engine))).toEqual(new Set(train));
  expect(train.at(-1)!.spec).toBe(BRAKE_VAN_20T);
  expect(train.filter((v) => v.spec === BRAKE_VAN_20T)).toHaveLength(1);
  expect(train.some((v) => v.handBrakeOn)).toBe(false);
  for (const [k, cut] of before) {
    for (const v of cut) expect(departure.roadOf.get(v)).toBe(k);
    expect(railway.vehicles.filter((v) => v.position.seg === yard.roadSegments[k])).toEqual([]);
  }
  // Away east, those for the last road fetched next to the engine.
  if (!up) expect(departure.roadOf.get(train[2]!)).toBe(roads.at(-1));
  // Standing just inside the exit signal, the engine or the van leading out.
  const exit = track.poseAt(yard.sites.yardExit);
  const lead = up ? train.at(-1)! : engine;
  const p = railway.bodyPose(lead);
  const short = -((p.x - exit.x) * Math.cos(exit.heading) + (p.z - exit.z) * Math.sin(exit.heading)) - lead.halfLength;
  expect(short).toBeGreaterThan(MADE_UP_IN - 2);
  expect(short).toBeLessThan(MADE_UP_IN + 2);
  // The pilot home, or on his way, the train out of his way.
  expect(['parked', 'returning', 'home']).toContain(pilot.phase);
  // A few minutes a road, not all day.
  expect(t).toBeLessThan((roads.length + 2) * 12 * 60 + 15 * 60);
}, 600000);

/**
 * The computer's goods made up in the marshalling yard, with everything
 * else about: the pilot makes it up from what's on the fan, its engine
 * comes off shed into the engine siding and gets on to it, and it's away
 * at its time, east (`DM…`) or over the crossover towards the city
 * (`UM…`), on to its next call. Nothing's run through, no signal's passed
 * at danger, and nothing's given up. Or it's given up as the engine sets off
 * for its train, and put straight at the exit signal: it's still away as well.
 * Or the clock's put on an hour meanwhile, and it's away as soon as it's ready.
 */
it.each([
  ['DM', ''],
  ['UM', ''],
  ['DM', ', though put straight,'],
  ['UM', ', though put straight,'],
  ['UM', ', though an hour late,'],
])('the computer %s goods is made up in the marshalling yard%s and leaves at its time (seed 1930)', (kind, givenUp) => {
  const n = generateNetwork(1930);
  const { trains } = workingDay(n);
  const goods = trains.find((t) => t.id.startsWith(kind))!;
  const yard = n.yards.find((y) => y.kind === 'marshalling')!;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
  const boxes = [...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)), ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)), ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe))];
  const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
  const pilot = pilots.get(yard.layout.headshunt)!;
  // Something on every road of the fan, and vans on the last.
  const roads = yard.layout.roadSegments;
  for (let k = RECEPTION_ROADS; k < roads.length - 1; k++) railway.placeRake({ seg: roads[k]!, s: n.track.segment(roads[k]!).length - 80, dir: 1 }, Array.from({ length: 8 }, () => OPEN_WAGON_12T));
  railway.placeRake({ seg: roads.at(-1)!, s: n.track.segment(roads.at(-1)!).length - 60, dir: 1 }, Array.from({ length: 4 }, () => BRAKE_VAN_20T)).forEach((v) => (v.handBrakeOn = true));
  const start = goods.enters.time - 60;
  const until = goods.calls[0]!.depart! + 40 * 60;
  const day = trains.filter((t) => t.enters.time >= start - 30 * 60 && t.enters.time <= until && !t.id.startsWith('UT'));
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day, pilots });
  const rail: RailwayEvent[] = [];
  const signalling: SignallingEvent[] = [];
  let away: number | undefined;
  let next: number | undefined;
  let made: Vehicle[] = [];
  let snapped = false;
  let whole = false;
  const late = givenUp.includes('late') ? 3600 : 0;
  for (let now = start; now < until + late && next === undefined; now += DT) {
    timetable.update(DT, now, null);
    const departure = timetable.running.find((x) => x.train.id === goods.id)?.departure;
    if (givenUp && !snapped && departure?.phase === 'off') {
      if (late) timetable.pass((now = goods.calls[0]!.depart! + late));
      departure.giveUp();
      snapped = departure.snapped;
    }
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    rail.push(...railway.drainEvents());
    for (const e of timetable.drainEvents()) {
      if (e.type === 'cancelled' || e.type === 'running-late' || e.train.train.id !== goods.id) continue;
      if (e.type === 'departed' && e.call.place === goods.calls[0]!.place) {
        [away, made] = [now, e.train.vehicles];
        whole = railway.coupledSet(made[0]!).includes(made.at(-1)!);
      }
      if (e.type === 'arrived' && e.call.place !== goods.calls[0]!.place) next = now;
    }
  }
  expect(snapped).toBe(givenUp !== '');
  expect(away).toBeDefined();
  expect(Math.abs(away! - goods.calls[0]!.depart! - late)).toBeLessThan((late ? 10 : 3) * 60);
  expect(next).toBeDefined();
  // A train of what was on the fan, the van at the back.
  expect(made.length).toBeGreaterThan(8);
  expect(made.at(-1)!.spec).toBe(BRAKE_VAN_20T);
  expect(whole).toBe(true);
  expect(pilot.snaps).toBe(0);
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
  expect(rail.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken')).toEqual([]);
}, 900000);
