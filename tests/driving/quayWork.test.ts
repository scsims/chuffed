import { expect, it } from 'vitest';
import { AutoFireman, BRAKE_VAN_20T, buildDockBox, engineAtFront, FOWLER_4F, OPEN_WAGON_12T, QuayWork, Railway, type VehicleSpec } from '../../src/sim';
import { dockWaiting, generateNetwork } from '../../src/world';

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
