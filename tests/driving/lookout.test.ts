import { describe, expect, it } from 'vitest';
import { buildYardBox, JINTY, LMS_THIRD, Lookout, Railway } from '../../src/sim';
import { generateNetwork, roadOf } from '../../src/world';

function setUp() {
  const n = generateNetwork(1930);
  const railway = new Railway(n.track);
  const yard = n.yards[0]!;
  const { box } = buildYardBox(railway, yard.layout, `${yard.name} Sidings`);
  return { n, railway, yard, box, lookout: new Lookout(railway, [box]) };
}

describe('the lookout', () => {
  it('sees a distant at caution come into sight once, and again only when it goes back to caution', () => {
    const { n, railway, yard, box, lookout } = setUp();
    const distant = yard.layout.sites.downDistant;
    const far = railway.addVehicle(JINTY, n.track.move(distant, -700).position);
    far.controls!.reverser = 0.5;
    expect(lookout.watch(far)).toEqual([]);
    railway.removeVehicles([far]);

    const near = railway.addVehicle(JINTY, n.track.move(distant, -300).position);
    near.controls!.reverser = 0.5;
    const seen = lookout.watch(near);
    expect(seen.map((s) => s.text)).toEqual([`${yard.name} Sidings Down distant at caution`]);
    expect(lookout.watch(near)).toEqual([]);

    // Off for the whole section: nothing to see. Then on again: seen afresh.
    for (const l of [3, 2, 1]) expect(box.pull(l, 'reverse').ok).toBe(true);
    expect(lookout.watch(near)).toEqual([]);
    for (const l of [1, 2, 3]) expect(box.pull(l, 'normal').ok).toBe(true);
    expect(lookout.watch(near).length).toBe(1);
  });

  it('looks further ahead the faster the train runs', () => {
    const { lookout } = setUp();
    expect(lookout.range(0)).toBe(400);
    expect(lookout.range(20)).toBeCloseTo(800, 6);
  });

  it('looks behind when the engine is set to go backwards', () => {
    const { n, railway, yard, lookout } = setUp();
    // Facing west, 300 m east of... no: facing against the Down, with the distant 300 m behind it.
    const at = n.track.move(yard.layout.sites.downDistant, -300).position;
    const e = railway.addVehicle(JINTY, { ...at, dir: (-at.dir) as 1 | -1 });
    e.controls!.reverser = 0.5;
    expect(lookout.watch(e)).toEqual([]);
    e.controls!.reverser = -0.5;
    expect(lookout.watch(e).length).toBe(1);
  });

  it('sees the buffer stops, and wagons standing ahead, from the far end of what it is pushing', () => {
    const { n, railway, lookout } = setUp();
    const terminus = n.places.find((p) => p.kind === 'terminus')!;
    const mark = roadOf(terminus, 'Bay').at;
    // An engine propelling a coach along the bay road towards its buffers: the coach leads.
    const rake = railway.placeRake(n.track.move(mark, -150).position, [JINTY, LMS_THIRD]);
    expect(n.track.segment(rake[0]!.position.seg).name).toBe('Bay road');
    const engine = rake[0]!;
    engine.controls!.reverser = 0.5;
    expect(lookout.watch(engine).map((s) => s.text)).toEqual(['Buffer stops ahead']);
    // A wagon put down between them is seen instead.
    const wagon = railway.addVehicle(LMS_THIRD, n.track.move(mark, -60).position, 'LMS 12999');
    expect(lookout.watch(engine).map((s) => s.text)).toEqual(['LMS 12999 on the line ahead']);
    railway.removeVehicles([wagon]);
  });

  it('notices another train close by', () => {
    const { n, railway, yard, lookout } = setUp();
    const at = n.track.move(yard.layout.sites.downDistant, -900).position;
    const mine = railway.addVehicle(JINTY, at);
    const far = { name: 'Down goods', vehicles: [railway.addVehicle(JINTY, n.track.move(at, -1200).position)] };
    expect(lookout.watch(mine, [far])).toEqual([]);
    const near = { name: 'Up stopping train', vehicles: [railway.addVehicle(JINTY, n.track.move(at, -150).position)] };
    expect(lookout.watch(mine, [far, near]).map((s) => s.text)).toEqual(['Up stopping train close by']);
  });
});
