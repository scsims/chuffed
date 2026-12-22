import { expect, it } from 'vitest';
import { DutyRun, engineAtFront, Railway, YardPilot } from '../../src/sim';
import { generateNetwork, pilotShift, playerDuties, standYardWagons, withEngine, type RegionKind, type Shift } from '../../src/world';
import { YardShunter } from './yardShunter';

const DT = 1 / 30;

/** Work a yard pilot's whole turn by computer, with one of its engines, and see that every job's ticked off. */
function work(seed: number, region: RegionKind, shift: Shift, engine: string) {
  const n = generateNetwork(seed, region);
  const { layout } = n.yards[0]!;
  const duty = withEngine(playerDuties(n, []).find((d) => d.id === (shift === 'night' ? 'pilot-night' : 'pilot'))!, engine);
  const railway = new Railway(n.track);
  const { spec, label } = duty.engines![0]!;
  const loco = railway.placeRake({ seg: layout.headshunt, s: 20, dir: 1 }, engineAtFront(spec, label).map((c) => [c.spec, c.label])).at(-1)!;
  const { roads, jobs } = pilotShift(n, shift);
  roads.forEach((wagons, i) => standYardWagons(railway, layout.roadSegments[i]!, wagons));
  const run = new DutyRun(railway, duty, loco);
  const routeTo = (k: number) => YardPilot.prototype.routeTo.call({ yard: layout, railway } as unknown as YardPilot, k);
  const man = new YardShunter(railway, loco, layout, routeTo, jobs.flatMap((j) => j.moves));
  let t = 0;
  const trouble: string[] = [];
  for (; t < 3 * 3600 && !(man.finished && run.finished); t += DT) {
    man.update(DT);
    railway.step(DT);
    for (const e of railway.drainEvents()) {
      if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
      if (e.type === 'buffer-impact') run.impact(e.a, e.b, e.speed);
    }
    run.update(duty.bookOn + t);
  }
  return { done: run.done, minutes: t / 60, trouble, rough: run.roughShunts, moves: man.done, of: man.moves.length };
}

it.each([
  [1930, 'mill', 'day', 'jinty'],
  [42, 'mill', 'night', '4f'],
  [1934, 'coast', 'day', '4p'],
  [7, 'wakes', 'night', 'jinty'],
] as const)('the jobs made up for seed %i (%s, by %s) can all be done, with the %s', (seed, region, shift, engine) => {
  const { done, minutes, trouble, rough } = work(seed, region, shift, engine);
  expect(trouble).toEqual([]);
  expect(done.every(Boolean)).toBe(true);
  expect(rough).toBe(0);
  expect(minutes).toBeLessThan(120);
}, 600_000);
