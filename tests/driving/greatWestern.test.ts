import { expect, it } from 'vitest';
import { workTurn } from './turns';

/** A turn for each of the Great Western's engines, worked by the computer in the day's full traffic, all of it the Great Western's. */
it.each([
  ['a stopping train behind a Prairie', 'DS1405', /^GWR 51/],
  ['an express behind a Castle', 'DE1328', /Castle$/],
  ['the branch train behind a Hall', 'DB1440', /Hall$/],
  ['a goods behind a Mogul', 'DG1113', /^GWR 63/],
  ['the fish from the quay behind a Hall', 'DF1845', /Hall$/],
  ['the milk, in Siphons', 'DK1638', /^GWR 63/],
  ['the brickworks trip', 'MT06500', /^GWR 63/],
  ['the marshalling yard, with a pannier', 'marshalling-pilot', /^GWR 57/],
  ['the yard, with a pannier', 'pilot', /^GWR 57/],
])('%s (%s)', (_, id, engine) => {
  const r = workTurn(1930, 'coast', '1934-08-04', id, 'gwr');
  expect(r.trouble, r.log).toEqual([]);
  expect(r.finished, r.log).toBe(true);
  expect(r.done).toBe(r.of);
  expect(r.worst, r.log).toBeLessThan(8);
  expect(r.engine).toMatch(engine);
}, 2_400_000);
