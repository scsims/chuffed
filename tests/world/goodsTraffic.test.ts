import { describe, expect, it } from 'vitest';
import { generateNetwork, workingDay } from '../../src/world';

/**
 * Each goods carries what its ends would send and take: nothing goes to or
 * from the terminus, a passenger station; out of the city's goods depot go
 * merchandise, containers, and coal for the towns' merchants in their own
 * wagons; back come merchandise, the merchants' empties, stone, timber and
 * the rest; and the mineral trips carry what their works sends or burns.
 */
describe('the goods yards', () => {
  it.each([1930, 42, 7, 5])('are of kinds that suit their towns (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const town = (y: (typeof n.yards)[number]) => {
      const toe = n.places.find((p) => p.name === `${y.name} Sidings`)!.chainage;
      return n.towns.find((t) => toe >= t.c0 && toe <= (t.c1 || Infinity));
    };
    // The city's depot first; a market town's yard a country yard; a mill or steel town's first, a town yard for its
    // works; in the city or a through town, a coal yard and a town yard.
    expect(n.yards[0]!.kind).toBe('depot');
    for (const y of n.yards.slice(1)) expect(y.kind === 'country').toBe(town(y)?.kind === 'market');
    expect(new Set(n.yards.map((y) => y.kind)).has('coal')).toBe(true);
    // A town yard serves a works on its private siding, a road of the yard's place.
    for (const y of n.yards) {
      expect(y.works !== undefined).toBe(y.kind === 'town');
      if (y.works) expect(n.places.find((p) => p.name === `${y.name} Sidings`)!.roads.some((r) => r.name === `${y.works!.name} siding`)).toBe(true);
    }
  });
});

describe('the goods traffic', () => {
  it.each([1930, 42, 7])('suits where each goods runs from and to (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const terminus = n.places.find((p) => p.kind === 'terminus' && !p.branch)!;
    // Out to the yards: the Down goods's, and the through goods's in from the rest of the railway; back, the Up goods's to the depot.
    const wagons = (of: (id: string) => boolean) => trains.filter((t) => t.kind === 'goods' && of(t.id)).flatMap((t) => t.formation.filter((c) => c.for));
    const [out, back] = [wagons((id) => id[0] === 'D' || id.startsWith('UT')), wagons((id) => id.startsWith('UG'))];
    for (const t of trains.filter((x) => x.kind === 'goods' || x.kind === 'mineral')) {
      expect(t.calls.some((c) => c.place === terminus.id)).toBe(false);
      expect(t.formation.some((c) => c.for === terminus.id)).toBe(false);
    }
    // Out: nothing empty but a cattle wagon going back to the farms; coal in the owners' wagons, loaded.
    expect(out.filter((c) => c.load === 0).every((c) => c.spec.kind === 'cattle-wagon')).toBe(true);
    // (Not a foundry's coke, which comes in the company's wagons.)
    const foundries = new Set(n.yards.filter((y) => y.works?.kind === 'foundry').map((y) => n.places.find((p) => p.name === `${y.name} Sidings`)!.id));
    const coalOut = out.filter((c) => c.cargo === 'coal' && !foundries.has(c.for!));
    expect(coalOut.length).toBeGreaterThan(0);
    expect(coalOut.every((c) => c.load > 0 && !c.label.startsWith('LMS'))).toBe(true);
    // Back: the merchants' empties, and loads of more than one kind.
    expect(back.filter((c) => c.cargo === 'coal').every((c) => c.load === 0 && !c.label.startsWith('LMS'))).toBe(true);
    expect(new Set(back.filter((c) => c.load > 0 && c.cargo).map((c) => c.cargo)).size).toBeGreaterThanOrEqual(3);
    // Both ways: merchandise in vans and under sheets.
    for (const w of [out, back]) {
      expect(w.some((c) => c.spec.kind === 'covered-van')).toBe(true);
      expect(w.some((c) => c.cargo === 'merchandise')).toBe(true);
    }
    // Each yard gets what its kind takes: a coal yard, mostly the merchants' coal; a country yard, empty cattle
    // wagons for the market and none of the steel; a town yard, a bit of everything.
    const ofKind = (kind: string) => out.filter((c) => n.yards.find((y) => y.kind === kind && n.places.find((p) => p.id === c.for)?.name === `${y.name} Sidings`));
    const coal = ofKind('coal');
    const country = ofKind('country');
    expect(coal.length + country.length).toBeGreaterThan(0);
    if (coal.length) expect(coal.filter((c) => c.cargo === 'coal').length / coal.length).toBeGreaterThan(0.5);
    if (country.length) {
      expect(country.some((c) => c.spec.kind === 'cattle-wagon' || c.spec.kind === 'covered-van')).toBe(true);
      expect(country.some((c) => c.label.startsWith('LMS 72'))).toBe(false); // no steel on a bolster
    }
    // A town yard's works gets wagons of its own, marked for its siding.
    for (const y of n.yards.filter((x) => x.works)) {
      const forWorks = out.filter((c) => c.siding === `${y.works!.name} siding`);
      expect(forWorks.length).toBeGreaterThan(0);
      if (y.works!.kind === 'gasWorks') expect(forWorks.every((c) => c.cargo === 'coal' && c.label.startsWith(y.works!.name))).toBe(true);
    }
    // The trips carry what their works sends, or burns.
    const kinds = { colliery: 'coal', powerStation: 'coal', quarry: 'stone', brickworks: 'bricks' } as const;
    for (const t of trains.filter((x) => x.kind === 'mineral')) {
      const m = n.minerals.find((x) => x.description === t.route)!;
      const cargos = [...new Set(t.formation.filter((c) => c.for).map((c) => c.cargo))].sort();
      if (m.kind === 'steelworks') expect([['ore', 'stone'], ['steel'], ['coal']]).toContainEqual(cargos);
      else expect(cargos).toEqual([kinds[m.kind]]);
    }
  });
});

it.each([1930, 42, 77])('makes up no goods for the Up too long to stand between the crossover and the Down starter (seed %i)', (seed) => {
  const { trains } = workingDay(generateNetwork(seed));
  const lengths = trains.flatMap((t) => {
    const w = t.calls[0]!.work.find((x) => x.type === 'refuge');
    if (w?.type !== 'refuge' || !w.makeUp || !w.over) return [];
    const engine = t.formation.filter((c) => c.spec.traction || c.spec.kind === 'tender').reduce((l, c) => l + c.spec.lengthOverBuffers, 0);
    return [w.makeUp.length + engine];
  });
  expect(lengths.length).toBeGreaterThan(0);
  expect(Math.max(...lengths)).toBeLessThan(200);
});
