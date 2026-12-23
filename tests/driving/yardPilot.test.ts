import { expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, OPEN_WAGON_12T, PILOT_LIMIT, PUT_OFF_LIMIT, type PutOff, Railway, Timetable, yardPilots, type RailwayEvent, type SignallingEvent } from '../../src/sim';
import { allYards, generateNetwork, workingDay, quayName } from '../../src/world';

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
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
  ];
  const yards = n.yards.slice(1);
  const pilots = yardPilots(railway, yards.map((y) => y.layout));
  const end = Math.max(...goods.calls.map((c) => c.arrive ?? c.pass ?? c.depart ?? 0)) + 10 * 60;
  // (Not the next goods: the pilots would be at work again for that.)
  const day = trains.filter((t) => t.id[0] === 'D' && (t === goods || t.kind !== 'goods') && t.enters.time >= goods.enters.time - 15 * 60 && t.enters.time <= end);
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

/**
 * When it goes wrong, the line isn't held up: a goods whose put-off can't
 * be finished (here, a signalman who never gives it the road into the yard) has its wagons put
 * straight on a road and its engine straight back on its train, and goes.
 */
it('a put-off that gets stuck is finished at a stroke, and the goods goes on', () => {
  const n = generateNetwork(42);
  const { trains } = workingDay(n);
  const goods = trains.find((t) => t.id.startsWith('DG'))!;
  const first = goods.calls.find((c) => c.work.some((w) => w.type === 'detach'))!;
  const yard = n.yards.find((y) => `${y.name} Sidings` === first.name)!;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
  const boxes = allYards(n).map((y) => ({ y, ...buildYardBox(railway, y.layout, `${y.name} Sidings`, describe) }));
  const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [goods], pilots });
  const signalling: SignallingEvent[] = [];
  let putOff: PutOff | undefined;
  let departed: number | undefined;
  for (let now = goods.enters.time; now < first.depart! + 30 * 60 && departed === undefined; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    const r = timetable.running.find((x) => x.train === goods);
    putOff = r?.putOff ?? putOff;
    for (const b of boxes) {
      // The yard's signalman never gives the goods the road into the yard: he puts the disc's route back at once.
      if (b.y === yard && r?.putOff) b.box.giveUps.push(4);
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    for (const e of timetable.drainEvents()) if (e.type === 'departed' && e.train.train === goods && e.call.name === first.name) departed = now;
  }
  expect(departed).toBeDefined();
  const r = timetable.running.find((x) => x.train === goods)!;
  expect(putOff?.snapped).toBe(true);
  // Given up after its time, and away within a few minutes of that.
  expect(departed! - first.arrive!).toBeLessThan(PUT_OFF_LIMIT + 5 * 60);
  // Made up again behind its engine, and without the yard's wagons.
  const engine = r.vehicles.find((v) => v.engine)!;
  expect(railway.coupledSet(engine)).toContain(r.vehicles.at(-1)!);
  const labels = new Set(goods.formation.filter((c) => c.for === first.place).map((c) => c.label));
  expect(r.vehicles.some((v) => labels.has(v.label))).toBe(false);
  // The wagons on the yard's roads.
  const wagons = railway.vehicles.filter((v) => labels.has(v.label));
  expect(wagons.length).toBe(labels.size);
  for (const w of wagons) expect(yard.layout.roadSegments).toContain(w.position.seg);
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
}, 600000);

/** A pilot whose engine won't go is put straight home, with the wagons he had straight on a road. */
it('a pilot that gets stuck is put straight home, and the wagons on a road', () => {
  const n = generateNetwork(42);
  const railway = new Railway(n.track);
  const yard = n.yards[1]!.layout;
  const pilot = yardPilots(railway, [yard]).get(yard.headshunt)!;
  const wagons = railway.placeRake({ seg: yard.headshunt, s: 40, dir: 1 }, [OPEN_WAGON_12T, OPEN_WAGON_12T]);
  // She won't steam: whatever he does with the regulator, it stays shut.
  Object.defineProperty(pilot.engine.controls!, 'regulator', { get: () => 0, set: () => {} });
  for (let t = 0; t < PILOT_LIMIT + 120; t += DT) {
    pilot.update(DT);
    railway.step(DT);
  }
  expect(pilot.snaps).toBe(1);
  expect(pilot.phase).toBe('home');
  expect(pilot.engine.position.seg).toBe(yard.headshunt);
  for (const w of wagons) expect(yard.roadSegments).toContain(w.position.seg);
}, 120000);

/** Laid straight on a road, wagons stay coupled, whichever way they face and whatever order they're given in. */
it.each([1, -1] as const)('wagons put straight on a road stay coupled (facing %i)', (dir) => {
  const n = generateNetwork(42);
  const railway = new Railway(n.track);
  const yard = n.yards[1]!.layout;
  const pilot = yardPilots(railway, [yard]).get(yard.headshunt)!;
  const wagons = railway.placeRake({ seg: yard.headshunt, s: dir === 1 ? 30 : 70, dir }, Array.from({ length: 4 }, () => OPEN_WAGON_12T));
  for (const given of [wagons, [...wagons].reverse()]) {
    expect(pilot.stable(given)).toBe(true);
    for (let t = 0; t < 5; t += DT) railway.step(DT);
    expect(railway.drainEvents().filter((e) => e.type === 'coupling-broken')).toEqual([]);
    expect(railway.coupledSet(wagons[0]!).length).toBe(4);
    for (const w of wagons) expect(yard.roadSegments).toContain(w.position.seg);
  }
}, 120000);
