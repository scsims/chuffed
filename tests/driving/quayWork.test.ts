import { expect, it } from 'vitest';
import { AutoFireman, BRAKE_VAN_20T, buildDockBox, engineAtFront, FOWLER_4F, OPEN_WAGON_12T, QUAYS_BLOCKED, QuayWork, Railway, type VehicleSpec } from '../../src/sim';
import { dockEngine, dockWaiting, generateNetwork } from '../../src/world';

const DT = 1 / 30;

/**
 * A goods stood on the Up main beyond the docks' connection, whichever quay
 * road the wagons are waiting on: set back by the disc down to the empty
 * one, its wagons left there, and the engine on to the others.
 */
it.each([0, 1])('a goods swaps its wagons for the ones on the other quay (waiting on quay road %i)', (full) => {
  const n = generateNetwork(1930);
  const railway = new Railway(n.track);
  const work = n.docks.working;
  const { box, signalman } = buildDockBox(railway, n.docks.junction, 'Docks');
  const stand = work.roads[full]!.stand;
  const waiting = railway.placeRake({ ...stand, dir: -stand.dir as 1 | -1 }, dockWaiting(n).map((c) => [c.spec, c.label]));
  waiting[0]!.handBrakeOn = true;
  const items: Array<[VehicleSpec, string]> = [
    [BRAKE_VAN_20T, 'van'],
    ...Array.from({ length: 9 }, (_, i): [VehicleSpec, string] => [OPEN_WAGON_12T, `wagon ${i}`]),
    ...engineAtFront(FOWLER_4F, 'LMS 4400').map((c): [VehicleSpec, string] => [c.spec, c.label]),
  ];
  // Its engine at the stopping place, the train back from there towards the connection.
  const stop = n.places.find((p) => p.kind === 'docks')!.roads[0]!.at;
  const laid = items.reduce((m, [spec]) => m + spec.lengthOverBuffers + spec.couplingSlack, 0);
  const tail = n.track.move({ ...stop, dir: -stop.dir as 1 | -1 }, laid).position;
  const train = railway.placeRake({ ...tail, dir: -tail.dir as 1 | -1 }, items).reverse();
  const engine = train.find((v) => v.engine)!;
  engine.autoFireman = new AutoFireman();
  engine.engine!.standIdle();
  const brought = train.slice(2);
  const quays = new QuayWork(railway, train, work, [box]);
  const trouble: string[] = [];
  let t = 0;
  for (; t < 40 * 60 && !quays.done; t += DT) {
    quays.update(DT);
    railway.step(DT);
    signalman.update(DT);
    for (const e of signalman.drainEvents()) if (e.type === 'spad') trouble.push('passed a signal at danger');
    for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
  }
  expect(trouble).toEqual([]);
  expect([quays.done, quays.snapped]).toEqual([true, false]);
  expect(t).toBeLessThan(18 * 60);
  // Engine first, then every wagon that was waiting, the van last, its brake off; and what it brought on the other road, its brake on.
  expect(quays.train.map((v) => v.label)).toEqual([...train.slice(0, 2), ...[...waiting].reverse()].map((v) => v.label));
  expect(quays.train.some((v) => v.handBrakeOn)).toBe(false);
  for (const v of brought) expect(v.position.seg).toBe(work.roads[1 - full]!.stand.seg);
  expect(brought.at(-1)!.handBrakeOn).toBe(true);
}, 300_000);

/** Kept on the main by an engine about the quays, or wagons on both of them: he doesn't go in on top of them, and is sent on with his own train. */
it.each(['an engine in the way', 'wagons on both quays', 'the engine gets out of the way'])('a goods with no room at the docks is sent on: %s', (why) => {
  const n = generateNetwork(1930);
  const railway = new Railway(n.track);
  const work = n.docks.working;
  const { box, signalman } = buildDockBox(railway, n.docks.junction, 'Docks');
  const own = dockEngine(n);
  const shunter = railway.addVehicle(own.spec, why === 'wagons on both quays' ? own.at : { seg: n.docks.quays.warehouse, s: 40, dir: 1 }, own.label);
  shunter.handBrakeOn = true;
  for (const [i, road] of work.roads.entries()) if (i === 0 || why === 'wagons on both quays') railway.placeRake({ ...road.stand, dir: -road.stand.dir as 1 | -1 }, [[BRAKE_VAN_20T, `van ${i}`], [OPEN_WAGON_12T, `wagon ${i}`]])[0]!.handBrakeOn = true;
  const stop = n.places.find((p) => p.kind === 'docks')!.roads[0]!.at;
  const items: Array<[VehicleSpec, string]> = [[BRAKE_VAN_20T, 'van'], [OPEN_WAGON_12T, 'his'], ...engineAtFront(FOWLER_4F, 'LMS 4400').map((c): [VehicleSpec, string] => [c.spec, c.label])];
  const laid = items.reduce((m, [spec]) => m + spec.lengthOverBuffers + spec.couplingSlack, 0);
  const tail = n.track.move({ ...stop, dir: -stop.dir as 1 | -1 }, laid).position;
  const train = railway.placeRake({ ...tail, dir: -tail.dir as 1 | -1 }, items).reverse();
  train.find((v) => v.engine)!.engine!.standIdle();
  const at = train.map((v) => v.position.s);
  const quays = new QuayWork(railway, train, work, [box]);
  let t = 0;
  for (; t < QUAYS_BLOCKED + 60 && !quays.done; t += DT) {
    if (why === 'the engine gets out of the way' && t > 60) railway.teleport([shunter], own.at);
    quays.update(DT);
    railway.step(DT);
    signalman.update(DT);
  }
  if (why === 'the engine gets out of the way') {
    expect(quays.turnedAway).toBe(false);
    expect(quays.phase).not.toBe('ask');
    return;
  }
  expect([quays.done, quays.turnedAway, quays.snapped]).toEqual([true, true, false]);
  expect(quays.train).toEqual(train);
  train.forEach((v, i) => expect(v.position.s).toBeCloseTo(at[i]!, 0));
}, 300_000);
