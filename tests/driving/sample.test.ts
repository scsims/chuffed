import { expect, it } from 'vitest';
import { type RegionKind } from '../../src/world';
import { workTurn } from './turns';

/**
 * A sample of the turns the start screen offers, worked by the computer in
 * the day's full traffic, with what's standing about: of each region, and of
 * the kinds that have gone wrong. (Many more were driven when this was made:
 * see step 26c in docs/roadmap.md.)
 */
const SAMPLE: Array<[string, RegionKind, number, string, string]> = [
  ['a goods out over the crossover to the branch', 'mill', 12, '1934-10-13', 'UL2020'],
  ['the same by the sea', 'coast', 1934, '1934-05-22', 'UL2204'],
  ['the same in the wakes weeks', 'wakes', 77, '1934-05-14', 'UL2026'],
  ['a goods out over the crossover to the docks', 'mill', 12, '1934-10-13', 'UQ0732'],
  ['a long goods made up for the Up', 'mill', 77, '1934-04-11', 'MT06520'],
  ['the evening fish', 'coast', 2024, '1934-04-11', 'DF1824'],
  ['the empty fish vans', 'wakes', 1930, '1934-05-22', 'UF0642'],
  ["the evening fish from a mill town's harbour", 'mill', 12, '1934-08-04', 'UF1949'],
  ['the marshalling yard pilot', 'mill', 7, '1934-04-11', 'marshalling-pilot'],
];

it.each(SAMPLE)('%s goes as its card says (%s, seed %i, %s, %s)', (_, region, seed, date, id) => {
  const r = workTurn(seed, region, date, id);
  expect(r.trouble, r.log).toEqual([]);
  expect(r.finished, r.log).toBe(true);
  expect(r.done).toBe(r.of);
  expect(r.worst, r.log).toBeLessThan(8);
}, 2_400_000);
