import { describe, expect, it } from 'vitest';
import { BRAKE_VAN_20T, MineralSidings, OPEN_WAGON_12T, Railway, worksEngine, WorksPilot } from '../../src/sim';
import { generateNetwork, mineralSidingsSpec, worksPilotSpec } from '../../src/world';

const DT = 1 / 30;

describe("a power station's tippler", () => {
  it.each([4, 1930])('empties its coal a wagon at a time, each uncoupled, over and back, and all coupled up again (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const m = n.minerals.find((x) => x.kind === 'powerStation')!;
    const railway = new Railway(n.track);
    const sidings = new MineralSidings(railway, mineralSidingsSpec(n, m));
    const spec = worksPilotSpec(n, m);
    railway.removeVehicles(railway.vehicles.filter((v) => v.position.seg === spec.road3Stand.seg));
    const road1 = n.places.find((p) => p.kind === 'works' && p.branch === m.name)!.roads.find((r) => r.name === 'Road 1')!.at;
    const left: Array<[typeof OPEN_WAGON_12T, string]> = [[BRAKE_VAN_20T, 'LMS 732000'], ...Array.from({ length: 16 }, (_, i): [typeof OPEN_WAGON_12T, string] => [OPEN_WAGON_12T, `Coal ${i}`])];
    const length = left.reduce((s, [v]) => s + v.lengthOverBuffers + v.couplingSlack / 2, 0);
    const rake = railway.placeRake(n.track.move(road1, -length - 2).position, left);
    rake[0]!.handBrakeOn = true;
    const wagons = rake.slice(1);
    for (const v of wagons) v.load = v.spec.capacity;
    const engine = worksEngine(m.kind, m.name, 1);
    const pilot = new WorksPilot(railway, spec, sidings, engine.spec, engine.label);
    const at = n.track.poseAt(spec.tippler!);
    const order: string[] = [];
    const trouble: string[] = [];
    let t = 0;
    for (; pilot.cycles === 0 && t < 70 * 60; t += DT) {
      pilot.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken' || (e.type === 'buffer-impact' && e.speed > 1.5)) trouble.push(e.type);
      for (const v of wagons) {
        if (v.tilt === 0 || order.at(-1) === v.label) continue;
        order.push(v.label);
        // Alone, in the middle of the tippler, and still.
        expect(railway.coupledSet(v)).toEqual([v]);
        const p = railway.bodyPose(v);
        expect(Math.hypot(p.x - at.x, p.z - at.z), v.label).toBeLessThan(0.3);
        expect(Math.abs(v.velocity)).toBeLessThan(0.05);
        expect(pilot.tipplerAngle).toBe(v.tilt);
      }
      // Full till it's tipped.
      for (const v of wagons) if (!order.includes(v.label) && v.load !== v.spec.capacity) trouble.push(`${v.label} emptied unseen`);
    }
    expect(trouble).toEqual([]);
    expect(pilot.snaps).toBe(0);
    expect(new Set(order).size).toBe(16);
    expect(order).toHaveLength(16);
    expect(wagons.every((v) => v.load === 0 && v.tilt === 0 && v.position.seg === spec.road3Stand.seg)).toBe(true);
    expect(railway.coupledSet(wagons[0]!)).toHaveLength(17);
    expect(t / 60).toBeLessThan(50);
  }, 300_000);
});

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
