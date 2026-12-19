import { describe, expect, it } from 'vitest';
import { InternalPilot, MineralSidings, OPEN_WAGON_12T, Railway, worksEngine, WorksPilot } from '../../src/sim';
import { generateNetwork, internalRailwaySpec, internalRailwaySpecs, mineralSidingsSpec, worksPilotSpec } from '../../src/world';

const DT = 1 / 30;

describe("a large works's own railway", () => {
  it.each([
    ...[1930, 2, 7, 10, 27, 37].map((seed) => [seed, 'colliery'] as const),
    ...[1, 4, 12, 17, 38, 42].map((seed) => [seed, 'powerStation'] as const),
  ])('stands clear of its buildings, the other lines and the hill (seed %i, %s)', (seed, kind) => {
    const n = generateNetwork(seed);
    const m = n.minerals.find((x) => x.internal && x.kind === kind)!;
    const E = m.works;
    const [c, s] = [Math.cos(E.heading), Math.sin(E.heading)];
    /** In the works's frame. */
    const local = (p: { x: number; z: number }) => ({ x: (p.x - E.x) * c + (p.z - E.z) * s, z: -(p.x - E.x) * s + (p.z - E.z) * c });
    // All of its track, from its points off the works line out.
    const own = /^(Colliery line|Washery coal|Washery dirt|Tip|Pit road [12]|Engine road|Ash line|Ash road [12]|Ash tip)$|P1[0-4] (normal|reverse)$/;
    const far = (p: { x: number; z: number }) => Math.hypot(p.x - E.x, p.z - E.z) > 1200;
    const track = n.track.segments
      .filter((seg) => own.test(seg.name ?? '') && !far(seg.geometry.start))
      .flatMap((seg) => Array.from({ length: Math.ceil(seg.length / 2) }, (_, k) => n.track.poseAt({ seg: seg.id, s: Math.min(seg.length, k * 2), dir: 1 })));
    expect(track.length).toBeGreaterThan(300);
    // Every road lies square with the works, out to its buffers.
    for (const r of m.internal!.roads) expect(Math.abs(Math.sin(n.track.poseAt(r.stand).heading - E.heading)), r.name).toBeLessThan(1e-6);
    for (const p of track) {
      const q = local(p);
      expect(n.terrain.heightAt(p.x, p.z), `ground at ${q.x.toFixed(0)}, ${q.z.toFixed(0)}`).toBeLessThan(0.2);
      for (const o of n.centreline) expect(Math.hypot(o.x - p.x, o.z - p.z) > 60).toBe(true);
      // Legs either side of what stands astride a road, and whatever stands beside it.
      for (const b of n.industry.structures) {
        const at = local(b);
        if (Math.abs(at.x - q.x) > 60 || Math.abs(at.z - q.z) > 60 || b.kind === 'conveyor') continue;
        if (b.kind === 'screens' || b.kind === 'washery' || b.kind === 'hopper' || b.kind === 'tippler') {
          if (Math.abs(q.x - at.x) < b.length! / 2 + 1) expect(Math.abs(Math.abs(q.z - at.z) - b.radius), `${b.kind}'s legs at ${q.x.toFixed(0)}, ${q.z.toFixed(1)}`).toBeGreaterThan(2);
        } else if (b.kind === 'locoShed' || b.kind === 'coalStaithe' || b.kind === 'waterTank') continue; // (See stabling.test.ts.)
        else if (b.kind !== 'stockpile' || b.length === undefined) expect(Math.hypot(q.x - at.x, q.z - at.z), b.kind).toBeGreaterThan(b.radius + 1.5);
      }
      for (const b of n.buildings) {
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        if (Math.hypot(dx, dz) > 60) continue;
        const along = Math.abs(dx * Math.cos(b.angle) + dz * Math.sin(b.angle)) - b.length / 2;
        const across = Math.abs(-dx * Math.sin(b.angle) + dz * Math.cos(b.angle)) - b.depth / 2;
        expect(Math.max(along, across), b.kind).toBeGreaterThan(2);
      }
    }
  });

  it.each([
    [1930, 12],
    [10, 3],
    [37, 3],
  ])('carries coal to the washery and dirt to the tip, never stuck (seed %i, %i hours)', (seed, hours) => {
    const n = generateNetwork(seed);
    const m = n.minerals.find((x) => x.internal && x.kind === 'colliery')!;
    const railway = new Railway(n.track);
    const spec = internalRailwaySpec(m);
    const main = worksEngine(m.kind, m.name, 1);
    const own = worksEngine(m.kind, m.name, 4);
    // The exchange sidings' engine is about too; but not for the whole day, which is long enough to run without her.
    const works = hours > 3 ? null : new WorksPilot(railway, worksPilotSpec(n, m), new MineralSidings(railway, mineralSidingsSpec(n, m)), main.spec, main.label);
    const pilot = new InternalPilot(railway, spec, OPEN_WAGON_12T, own.spec, own.label);
    if (works) works.ignore = (v) => pilot.owns(v);
    const trouble: string[] = [];
    let lowest = 1;
    /** The rakes that have been emptied. */
    const emptied = new Set<number>();
    for (let t = 0; t < hours * 3600 && !trouble.length; t += DT) {
      pilot.update(DT);
      works?.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents() as Array<{ type: string; speed?: number }>) {
        if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(`${e.type} at ${(t / 3600).toFixed(2)} h`);
        if (e.type === 'buffer-impact' && (e.speed ?? 0) > 1.5) trouble.push(`hard impact at ${(t / 3600).toFixed(2)} h`);
      }
      lowest = Math.min(lowest, pilot.engine.engine!.tankWater / pilot.engine.engine!.spec.tankCapacity);
      pilot.rakes.forEach((r, i) => {
        if (r.vehicles.every((v) => v.load === 0)) emptied.add(i);
      });
    }
    expect(trouble).toEqual([]);
    expect(pilot.snaps).toBe(0);
    for (const k of pilot.trips) expect(k).toBeGreaterThanOrEqual(Math.floor(hours * 0.65));
    expect(emptied.size).toBe(spec.rakes.length);
    expect(lowest).toBeGreaterThan(0.2);
    // Every wagon still with its rake.
    for (const r of pilot.rakes) expect(r.vehicles.map((v) => v.label).sort()).toEqual([...r.spec.labels].sort());
    expect(new Set(pilot.rakes.flatMap((r) => r.vehicles)).size).toBe(spec.rakes.reduce((s, r) => s + r.labels.length, 0));
  }, 1_800_000);

  it.each([4, 42])("carries a power station's ash to the tip, never stuck, while its other engine tips the coal (seed %i)", (seed) => {
    const n = generateNetwork(seed);
    const m = n.minerals.find((x) => x.internal && x.kind === 'powerStation')!;
    const railway = new Railway(n.track);
    const own = worksEngine(m.kind, m.name, 4);
    const main = worksEngine(m.kind, m.name, 1);
    const works = new WorksPilot(railway, worksPilotSpec(n, m), new MineralSidings(railway, mineralSidingsSpec(n, m)), main.spec, main.label);
    // A trip's been: coal on Road 1, and Road 3 clear.
    const road1 = n.places.find((p) => p.kind === 'works' && p.branch === m.name)!.roads.find((r) => r.name === 'Road 1')!.at;
    const coal = railway.vehicles.filter((v) => v.position.seg === worksPilotSpec(n, m).road3Stand.seg).reverse();
    railway.removeVehicles(coal);
    const rake = railway.placeRake(n.track.move(road1, -railway.layLength(coal) - 2).position, coal.map((v) => [v.spec, v.label]));
    for (const v of rake) v.load = v.spec.capacity;
    rake[0]!.handBrakeOn = true;
    const pilot = new InternalPilot(railway, internalRailwaySpec(m), OPEN_WAGON_12T, own.spec, own.label);
    works.ignore = (v) => pilot.owns(v);
    const trouble: string[] = [];
    let tipped = 0;
    for (let t = 0; t < 3 * 3600 && !trouble.length; t += DT) {
      pilot.update(DT);
      works.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken' || (e.type === 'buffer-impact' && e.speed > 1.5)) trouble.push(`${e.type} at ${(t / 3600).toFixed(2)} h`);
      tipped = Math.max(tipped, railway.vehicles.filter((v) => v.tilt > 0).length);
    }
    expect(trouble).toEqual([]);
    expect([pilot.snaps, works.snaps, works.cycles]).toEqual([0, 0, 1]);
    for (const k of pilot.trips) expect(k).toBeGreaterThanOrEqual(1);
    expect(tipped).toBe(1);
    expect(railway.vehicles.every((v) => v.tilt === 0)).toBe(true);
    // Never off with the other's wagons.
    for (const r of pilot.rakes) expect(r.vehicles.map((v) => v.label).sort()).toEqual([...r.spec.labels].sort());
  }, 900_000);

  it.each([3, 30])("carries a steelworks's iron, slag and ingots, its three engines never in each other's way (seed %i)", (seed) => {
    const n = generateNetwork(seed);
    const m = n.minerals.find((x) => x.kind === 'steelworks')!;
    const railway = new Railway(n.track);
    const main = worksEngine(m.kind, m.name, 1);
    const works = new WorksPilot(railway, worksPilotSpec(n, m), new MineralSidings(railway, mineralSidingsSpec(n, m)), main.spec, main.label);
    const pilots = internalRailwaySpecs(m).map((spec, k) => {
      const own = worksEngine(m.kind, m.name, 4 + 3 * k);
      return new InternalPilot(railway, spec, OPEN_WAGON_12T, own.spec, own.label);
    });
    expect(pilots).toHaveLength(2);
    works.ignore = (v) => pilots.some((p) => p.owns(v));
    const rakes = pilots.flatMap((p) => p.rakes);
    expect(rakes.map((r) => r.spec.cargo)).toEqual(['iron', 'slag', 'ingots']);
    const E = m.works;
    const shop = n.industry.structures.find((s) => s.kind === 'meltingShop' && Math.hypot(s.x - E.x, s.z - E.z) < 1500)!;
    const trouble: string[] = [];
    const tipped = new Set<string>();
    let atOnce = 0;
    let longest = 0;
    const since = pilots.map(() => 0);
    /** Where the ladles of iron were when they were being emptied: within the melting shop. */
    let outside = 0;
    for (let t = 0; t < 4 * 3600 && !trouble.length; t += DT) {
      for (const p of pilots) p.update(DT);
      works.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken' || (e.type === 'buffer-impact' && e.speed > 1.5)) trouble.push(`${e.type} at ${(t / 3600).toFixed(2)} h`);
      pilots.forEach((p, k) => {
        since[k] = p.phase === 'working' ? since[k]! + DT : 0;
        longest = Math.max(longest, since[k]!);
      });
      const over = railway.vehicles.filter((v) => v.tilt > 0);
      atOnce = Math.max(atOnce, over.length);
      for (const v of over) tipped.add(v.label);
      if (rakes[0]!.working === 'emptying') {
        for (const v of rakes[0]!.vehicles) {
          const p = n.track.poseAt(v.position);
          if (Math.abs((p.x - shop.x) * Math.cos(shop.angle) + (p.z - shop.z) * Math.sin(shop.angle)) > shop.length! / 2) outside++;
        }
      }
    }
    expect(trouble).toEqual([]);
    expect([...pilots.map((p) => p.snaps), works.snaps]).toEqual([0, 0, 0]);
    for (const p of pilots) for (const k of p.trips) expect(k).toBeGreaterThanOrEqual(2);
    // Well inside the time they're allowed.
    expect(longest).toBeLessThan(35 * 60);
    expect(outside).toBe(0);
    // The slag ladles tipped, one at a time, and nothing else.
    expect([...tipped].sort()).toEqual([...rakes[1]!.spec.labels].sort());
    expect(atOnce).toBe(1);
    for (const r of rakes) expect(r.vehicles.map((v) => v.label).sort()).toEqual([...r.spec.labels].sort());
  }, 1_800_000);

  it('goes on after a trip gone wrong, finished at a stroke', () => {
    const n = generateNetwork(1930);
    const m = n.minerals.find((x) => x.internal && x.kind === 'colliery')!;
    const railway = new Railway(n.track);
    const own = worksEngine(m.kind, m.name, 4);
    const pilot = new InternalPilot(railway, internalRailwaySpec(m), OPEN_WAGON_12T, own.spec, own.label);
    const trouble: string[] = [];
    const run = (until: () => boolean, most: number) => {
      for (let t = 0; t < most && !until(); t += DT) {
        pilot.update(DT);
        railway.step(DT);
        for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
      }
      expect(until()).toBe(true);
    };
    // With his first rake at the washery, being emptied.
    run(() => pilot.rakes[0]!.working === 'emptying', 2400);
    pilot.snap();
    expect(railway.coupledSet(pilot.engine)).toEqual([pilot.engine]);
    expect(railway.coupledSet(pilot.rakes[0]!.vehicles[0]!).length).toBe(pilot.rakes[0]!.vehicles.length);
    run(() => pilot.trips[1]! === 1, 3600);
    run(() => pilot.trips[2]! === 1, 3600);
    run(() => pilot.trips[0]! === 1, 3600);
    expect(trouble).toEqual([]);
    expect(pilot.snaps).toBe(1);
  }, 900_000);
});
