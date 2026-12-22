import { expect, it } from 'vitest';
import { Railway } from '../../src/sim';
import { dateFrom, dayTimetable, generateNetwork, playerDuties, standStock, type RegionKind } from '../../src/world';

const RAILWAYS: Array<[RegionKind, number]> = [['mill', 1930], ['mill', 42], ['coast', 7], ['coast', 1934], ['wakes', 11], ['wakes', 2024]];

it.each(RAILWAYS)("no engine stands about with the number of one that's working (%s %i)", (region, seed) => {
  const network = generateNetwork(seed, region);
  const date = dateFrom('1934-08-04')!;
  const day = dayTimetable(network, { date });
  const railway = new Railway(network.track);
  standStock(railway, network, { day, date });
  const engines = railway.vehicles.filter((v) => v.engine).map((v) => v.label);
  expect(engines.length).toBeGreaterThan(0);
  expect(new Set(engines).size).toBe(engines.length);
  const working = new Set(day.flatMap((t) => t.formation.filter((c) => c.spec.traction).map((c) => c.label)));
  expect(engines.filter((l) => working.has(l))).toEqual([]);
});

it.each(RAILWAYS)('no turn is offered twice, however few trains there are (%s %i)', (region, seed) => {
  const network = generateNetwork(seed, region);
  for (const date of ['1934-01-16', '1934-08-04', '1934-11-20']) {
    const ids = playerDuties(network, dayTimetable(network, { date: dateFrom(date)! })).map((d) => d.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), date).toEqual([]);
  }
});
