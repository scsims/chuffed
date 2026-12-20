import { describe, expect, it } from 'vitest';
import { BOGIE_BOLSTER, buildSmallYard, COVERED_VAN, ELSEWHERE, OPEN_WAGON_12T, ORE_HOPPER, Railway, WagonStock, YardGoods, yardPilots, type Cargo, type ConsistItem, type TimetabledTrain, type Vehicle, type VehicleSpec } from '../../src/sim';
import { dockWaiting, generateNetwork, stockPlaces, workingDay } from '../../src/world';

const HOUR = 3600;

/** Vehicles as the stock sees them. */
const wagons = (spec: VehicleSpec, cargo: Cargo, load: number, labels: string[]): Vehicle[] => labels.map((label) => ({ spec, label, cargo, load: load * spec.capacity }) as unknown as Vehicle);
const length = (items: ConsistItem[]) => items.reduce((s, c) => s + c.spec.lengthOverBuffers, 0);
const labelsOf = (items: ConsistItem[]) => items.map((c) => c.label);

describe('the wagons out of sight', () => {
  const n = generateNetwork(3);
  const places = stockPlaces(n);
  const { trains } = workingDay(n);
  const steelworks = n.minerals.find((m) => m.kind === 'steelworks')!;
  const trip = (cargo: Cargo) => trains.find((t) => t.route === steelworks.description && t.formation.some((c) => c.for && c.cargo === cargo))!;
  const stock = () => new WagonStock(places);

  it('ore off the ships goes on to the steelworks in the same hoppers', () => {
    const s = stock();
    const landed = dockWaiting(n).filter((c) => c.spec === ORE_HOPPER);
    expect(landed.length).toBeGreaterThan(3);
    expect(new Set(landed.map((c) => c.cargo))).toEqual(new Set(['ore', 'stone']));
    for (const c of landed) s.put(places.depot, wagons(c.spec, c.cargo!, c.load, [c.label]), 5 * HOUR);
    const t = trip('ore');
    const made = s.makeUp(t, 8 * HOUR);
    expect(labelsOf(made)).toEqual(expect.arrayContaining(labelsOf(landed)));
    expect(made).toHaveLength(t.formation.length);
    expect(s.at(places.depot)).toHaveLength(0);
    // Each still with what it was landed with.
    for (const c of landed) expect(made.find((x) => x.label === c.label)).toMatchObject({ cargo: c.cargo, load: 1 });
  });

  it("its steel goes to a foundry on a yard's siding, or on to the rest of the railway and back to the docks", () => {
    const steel = () => wagons(BOGIE_BOLSTER, 'steel', 1, ['LMS 729100', 'LMS 729107']);
    // (Whichever seed has a foundry.)
    const m = [3, 42, 7, 5, 1924, 1930, 10, 30].map((seed) => generateNetwork(seed)).find((x) => x.yards.some((y) => y.works?.kind === 'foundry'))!;
    // (There may be more than one, and it may go to any of them.)
    const foundries = m.yards.filter((y) => y.works?.kind === 'foundry').map((y) => ({ for: m.places.find((p) => p.name === `${y.name} Sidings`)!.id, siding: `${y.works!.name} siding` }));
    const goods = workingDay(m).trains.find((t) => t.id.startsWith('DG') && t.formation.some((c) => c.trade === 'foundry'))!;
    const s = new WagonStock(stockPlaces(m));
    s.put(goods.enters.place!, steel(), 0);
    const made = s.makeUp(goods, HOUR);
    const bolster = made.find((c) => c.label === 'LMS 729100')!;
    expect(bolster).toMatchObject({ cargo: 'steel', load: 1 });
    expect(foundries).toContainEqual({ for: bolster.for, siding: bolster.siding });
    expect(length(made)).toBeLessThanOrEqual(length(goods.formation) + 3);
    // Those for each place still together, in the same order.
    const runs = (items: ConsistItem[]) => items.map((c) => c.for).filter((f, i, all) => f !== undefined && f !== all[i - 1]);
    expect(runs(made)).toEqual(runs(goods.formation));

    const onward = stock();
    // (Room on it for one bolster and the hopper: a bolster takes two wagons' room.)
    onward.put(places.depot, [steel()[0]!, ...wagons(ORE_HOPPER, 'ore', 0, ['Hopper 1'])], 0);
    const collecting = trains.find((t) => t.id.startsWith('DC'))!;
    expect(labelsOf(onward.makeUp(collecting, HOUR))).toEqual(expect.arrayContaining(['LMS 729100', 'Hopper 1']));
    onward.put(ELSEWHERE, [steel()[0]!, ...wagons(ORE_HOPPER, 'ore', 0, ['Hopper 1'])], HOUR);
    const through = trains.find((t) => t.id.startsWith('UT') && t.formation.some((c) => c.for === places.docks))!;
    const brought = onward.makeUp(through, 10 * HOUR).filter((c) => c.for === places.docks);
    expect(labelsOf(brought)).toEqual(expect.arrayContaining(['LMS 729100', 'Hopper 1']));
    // Sorted with the rest for the docks.
    const road = through.formation.find((c) => c.for === places.docks)!.sortTo;
    expect(brought.every((c) => c.sortTo === road)).toBe(true);
  });

  it("a pit's coal goes to the gasworks and the power station, and its empties home", () => {
    const pit = n.minerals.find((m) => m.kind === 'colliery')!;
    const own = pit.name.split(' ')[0]!;
    const coal = Array.from({ length: 6 }, (_, k) => `${own} ${900 + k}`);
    const s = stock();
    s.put(places.depot, wagons(OPEN_WAGON_12T, 'coal', 1, coal), 0);
    const power = trains.find((t) => t.route === n.minerals.find((m) => m.kind === 'powerStation')!.description)!;
    expect(labelsOf(s.makeUp(power, HOUR))).toEqual(expect.arrayContaining(coal));
    s.put(places.depot, wagons(OPEN_WAGON_12T, 'coal', 0, coal), HOUR);
    // Empty they're no use to the power station, nor to anybody but the pit.
    expect(labelsOf(s.makeUp(power, 2 * HOUR)).some((l) => coal.includes(l))).toBe(false);
    expect(labelsOf(s.makeUp(trains.find((t) => t.id.startsWith('DC'))!, 2 * HOUR)).some((l) => coal.includes(l))).toBe(false);
    expect(labelsOf(s.makeUp(trains.find((t) => t.route === pit.description)!, 2 * HOUR))).toEqual(expect.arrayContaining(coal));

    const gas = [42, 3, 7, 5, 1924].map((seed) => generateNetwork(seed)).find((x) => x.yards.some((y) => y.works?.kind === 'gasWorks'))!;
    const works = gas.yards.find((y) => y.works?.kind === 'gasWorks')!.works!;
    const goods = workingDay(gas).trains.find((t) => t.id.startsWith('DG') && t.formation.some((c) => c.siding === `${works.name} siding`))!;
    const g = new WagonStock(stockPlaces(gas));
    // (A mill burns coal too: enough for every works that wants it.)
    g.put(goods.enters.place!, wagons(OPEN_WAGON_12T, 'coal', 1, Array.from({ length: 12 }, (_, k) => `Pit ${k + 1}`)), 0);
    const delivered = g.makeUp(goods, HOUR).filter((c) => c.label.startsWith('Pit ') && c.siding === `${works.name} siding`);
    expect(delivered.length).toBeGreaterThan(0);
    for (const c of delivered) expect(c).toMatchObject({ cargo: 'coal', load: 1 });
  });

  it("isn't ready at once, and no two wagons have one number", () => {
    const s = stock();
    const t = trip('ore');
    const planned = labelsOf(t.formation.filter((c) => c.spec === ORE_HOPPER));
    s.put(places.depot, wagons(ORE_HOPPER, 'ore', 1, planned.slice(0, 2)), 0);
    expect(new Set(labelsOf(s.makeUp(t, 60))).size).toBe(t.formation.length);
    expect(labelsOf(s.makeUp(t, 60))).not.toContain(planned[0]);
    const made = labelsOf(s.makeUp(t, HOUR, (l) => l === planned[4]));
    expect(made).toContain(planned[0]);
    expect(made).not.toContain(planned[4]);
    expect(new Set(made).size).toBe(made.length);
  });

  it('is unloaded where it was for, and loaded again', () => {
    const s = stock();
    s.put(places.depot, [...wagons(COVERED_VAN, 'merchandise', 0.4, ['LMS 500001']), ...wagons(OPEN_WAGON_12T, 'coal', 0.9, ['Wardle Bros. 7'])], 0, () => true);
    expect(s.at(places.depot)).toMatchObject([{ label: 'LMS 500001', load: 0.6 }, { label: 'Wardle Bros. 7', load: 0 }]);
  });
});

describe("a yard's own traffic", () => {
  it('is unloaded by day a few at a time, and the pilot has what is finished ready for the goods that collects', () => {
    const yard = buildSmallYard({ works: true });
    const railway = new Railway(yard.track);
    const pilot = yardPilots(railway, [yard]).get(yard.headshunt)!;
    const goods = (pilot.goods = new YardGoods(railway, yard.roadSegments));
    const rake = (road: number, s: number, items: Array<[VehicleSpec, string, number]>) => {
      const placed = railway.placeRake({ seg: yard.roadSegments[road]!, s, dir: 1 }, items.map(([spec, label]) => [spec, label]));
      placed.forEach((v, i) => (v.load = items[i]![2] * v.spec.capacity));
      return placed;
    };
    const old = rake(1, 60, [[OPEN_WAGON_12T, 'Wardle Bros. 1', 0], [OPEN_WAGON_12T, 'Wardle Bros. 2', 0], [OPEN_WAGON_12T, 'Wardle Bros. 3', 0]]);
    const [coal, van] = rake(2, 60, [[OPEN_WAGON_12T, 'Wardle Bros. 4', 0.9], [COVERED_VAN, 'LMS 500001', 0.5]]);
    // Nothing's done at night.
    for (let t = 0; t < 600; t += 2) goods.update(2, 3 * HOUR + t);
    expect(coal!.load).toBeCloseTo(0.9 * coal!.spec.capacity);
    expect(goods.finished(old[0]!)).toBe(true);
    expect(goods.finished(coal!)).toBe(false);

    let now = 10 * HOUR;
    const dt = 1 / 30;
    const run = (seconds: number, done: () => boolean) => {
      for (const end = now + seconds; now < end && !done(); now += dt) {
        pilot.update(dt);
        goods.update(dt, now);
        railway.step(dt);
      }
      return done();
    };
    expect(pilot.bring('DC1', 70)).toBe(true);
    expect(pilot.offered('DC1')).toBe('coming');
    expect(run(8 * 60, () => pilot.offered('DC1') === 'ready')).toBe(true);
    for (const v of old) expect(v.position.seg).toBe(yard.headshunt);
    expect(pilot.snaps).toBe(0);
    // Another wants the yard: he puts them away again.
    expect(pilot.claim({}, true)).toBe(true);
    expect(pilot.offered('DC1')).toBe(null);
    run(3 * HOUR, () => goods.finished(coal!) && goods.finished(van!));
    expect(coal!.load).toBe(0);
    expect(van!.load).toBeCloseTo(0.6 * van!.spec.capacity);
  }, 240_000);
});
