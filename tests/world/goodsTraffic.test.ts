import { describe, expect, it } from 'vitest';
import { generateNetwork, workingDay } from '../../src/world';

/**
 * Each goods carries what its ends would send and take: nothing goes to or
 * from the terminus, a passenger station; out of the city's goods depot go
 * merchandise, containers, and coal for the towns' merchants in their own
 * wagons; back come merchandise, the merchants' empties, stone, timber and
 * the rest; and the mineral trips carry what their works sends or burns.
 */
describe('the goods traffic', () => {
  it.each([1930, 42, 7])('suits where each goods runs from and to (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const terminus = n.places.find((p) => p.kind === 'terminus' && !p.branch)!;
    const wagons = (line: string) => trains.filter((t) => t.kind === 'goods' && t.id[0] === line).flatMap((t) => t.formation.filter((c) => c.for));
    const [out, back] = [wagons('D'), wagons('U')];
    for (const t of trains.filter((x) => x.kind === 'goods' || x.kind === 'mineral')) {
      expect(t.calls.some((c) => c.place === terminus.id)).toBe(false);
      expect(t.formation.some((c) => c.for === terminus.id)).toBe(false);
    }
    // Out: nothing empty but a cattle wagon going back to the farms; coal in the owners' wagons, loaded.
    expect(out.filter((c) => c.load === 0).every((c) => c.spec.kind === 'cattle-wagon')).toBe(true);
    const coalOut = out.filter((c) => c.cargo === 'coal');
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
    // The trips carry what their works sends, or burns.
    const kinds = { colliery: 'coal', powerStation: 'coal', quarry: 'stone', brickworks: 'bricks' } as const;
    for (const t of trains.filter((x) => x.kind === 'mineral')) {
      const m = n.minerals.find((x) => x.description === t.route)!;
      expect(t.formation.filter((c) => c.for).every((c) => c.cargo === kinds[m.kind])).toBe(true);
    }
  });
});
