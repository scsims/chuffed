import { describe, expect, it } from 'vitest';
import { BRAKE_VAN_20T, MineralSidings, OPEN_WAGON_12T, Railway, worksEngine, WorksPilot } from '../../src/sim';
import { generateNetwork, mineralSidingsSpec, worksPilotSpec } from '../../src/world';

const DT = 1 / 30;

describe("the works's engine", () => {
  it.each([[1930, 0], [1930, 1], [42, 0], [7, 1]])('turns the exchange sidings round: what a trip left on Road 1 loaded and in Road 3, van at the buffers (seed %i, works %i)', (seed, k) => {
    const n = generateNetwork(seed);
    const railway = new Railway(n.track);
    const m = n.minerals[k]!;
    const sidings = new MineralSidings(railway, mineralSidingsSpec(n, m));
    const spec = worksPilotSpec(n, m);
    // The trip's been: what stood in Road 3 has gone, and what it brought stands on Road 1, its van at the near end.
    railway.removeVehicles(railway.vehicles.filter((v) => v.position.seg === spec.road3Stand.seg));
    const works = n.places.find((p) => p.kind === 'works' && p.branch === m.name)!;
    const stand = works.roads.find((r) => r.name === 'Road 1')!.at;
    const left: Array<[typeof OPEN_WAGON_12T, string]> = [[BRAKE_VAN_20T, 'LMS 732000'], ...Array.from({ length: mineralSidingsSpec(n, m).waiting.length - 1 }, (_, i): [typeof OPEN_WAGON_12T, string] => [OPEN_WAGON_12T, `Empty ${i}`])];
    const length = left.reduce((s, [v]) => s + v.lengthOverBuffers + v.couplingSlack / 2, 0);
    const rake = railway.placeRake(n.track.move(stand, -length - 2).position, left);
    rake[0]!.handBrakeOn = true;
    const engine = worksEngine(m.kind, m.name, 1);
    const pilot = new WorksPilot(railway, spec, sidings, engine.spec, engine.label);
    let t = 0;
    let broken = 0;
    while (pilot.cycles === 0 && pilot.snaps === 0 && t < 70 * 60) {
      pilot.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents()) if (['points-run-through', 'coupling-broken'].includes((e as { type: string }).type)) broken++;
      t += DT;
    }
    expect(pilot.snaps).toBe(0);
    expect(pilot.cycles).toBe(1);
    expect(broken).toBe(0);
    // All of it in Road 3, coupled, loaded, the van at the buffer end with its brake on; Road 1 clear; he's home.
    const road3 = railway.vehicles.filter((v) => v.position.seg === spec.road3Stand.seg);
    expect(road3).toHaveLength(rake.length);
    expect(railway.coupledSet(road3[0]!)).toHaveLength(rake.length);
    // Furthest along Road 3 towards its buffers.
    const nearest = road3.reduce((a, b) => (b.position.s * spec.road3Stand.dir > a.position.s * spec.road3Stand.dir ? b : a));
    expect(nearest.spec.kind).toBe('brake-van');
    expect(nearest.handBrakeOn).toBe(true);
    expect(road3.filter((v) => v.spec.kind !== 'brake-van').every((v) => Math.abs(v.load - v.spec.capacity * sidings.spec.load) < 1e-6)).toBe(true);
    expect(railway.vehicles.filter((v) => v.position.seg === spec.road1)).toEqual([]);
    expect(pilot.engine.position.seg).toBe(spec.siding2Stand.seg);
    expect(t).toBeLessThan(45 * 60);
  }, 300_000);
});
