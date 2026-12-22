import { describe, expect, it } from 'vitest';
import { buildYardBox, JINTY, LMS_THIRD, Railway, RoadScout } from '../../src/sim';
import { tellDistance } from '../../src/ui/units';
import { generateNetwork } from '../../src/world';

function setUp() {
  const n = generateNetwork(1930);
  const railway = new Railway(n.track);
  const yard = n.yards[0]!;
  const { box } = buildYardBox(railway, yard.layout, `${yard.name} Sidings`);
  return { n, railway, yard, box, scout: new RoadScout(railway, [box]), distant: yard.layout.sites.downDistant };
}

describe('the road ahead', () => {
  it('tells how far the next signal is, and how it stands once in sight', () => {
    const { n, railway, yard, box, scout, distant } = setUp();
    const e = railway.addVehicle(JINTY, n.track.move(distant, -700).position);
    const far = scout.look(e, 400).signal!;
    expect(far).toMatchObject({ name: `${yard.name} Sidings Down distant`, distant: true, aspect: null });
    expect(far.distance).toBeCloseTo(700 - e.halfLength, 3);
    expect(scout.look(e, 800).signal!.aspect).toBe('caution');
    for (const l of [3, 2, 1]) expect(box.pull(l, 'reverse').ok).toBe(true);
    expect(scout.look(e, 800).signal!.aspect).toBe('clear');
  });

  it('looks from the front of what the engine is pushing, and past the signal once by it', () => {
    const { n, railway, scout, distant } = setUp();
    // The coach leads.
    const [engine, coach] = railway.placeRake(n.track.move(distant, -200).position, [JINTY, LMS_THIRD]);
    const alone = scout.look(engine!, 400).signal!.distance;
    engine!.controls!.reverser = -1;
    // The other way, that signal isn't for it.
    expect(scout.look(engine!, 400).signal?.name ?? '').not.toMatch(/Down distant/);
    expect(alone).toBeLessThan(200 - 2 * coach!.halfLength - engine!.halfLength);
    const past = railway.addVehicle(JINTY, n.track.move(distant, 30).position);
    expect(scout.look(past, 400).signal!.distant).toBe(false);
  });

  it('tells how far the stop is, or that it isn\u2019t on the road ahead', () => {
    const { n, railway, scout, distant } = setUp();
    const e = railway.addVehicle(JINTY, n.track.move(distant, -700).position);
    expect(scout.look(e, 400, distant).toStop).toBeCloseTo(700, 3);
    expect(scout.look(e, 400, n.track.move(distant, -900).position).toStop).toBeNull();
  });

  it('gives distances in miles and yards, or kilometres', () => {
    expect([2414, 805, 300, 4].map((d) => tellDistance(d, 'miles'))).toEqual(['1.5 miles', '0.5 miles', '330 yds', '0 yds']);
    expect([2414, 805, 300, 96].map((d) => tellDistance(d, 'km'))).toEqual(['2.4 km', '0.8 km', '0.3 km', '100 m']);
  });
});
