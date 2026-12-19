import { describe, expect, it } from 'vitest';
import { CLEAR_OF_TOES, columnInReach, DutyRun, InternalShift, internalPoints, LineShunter, LONG_MOVES, OPEN_WAGON_12T, Railway, type InternalRailwaySpec, type InternalRoad, type VehicleSpec } from '../../src/sim';
import { generateNetwork, internalEngine, internalRailwaySpecs, playerDuties, workingDay } from '../../src/world';

const DT = 1 / 30;

/** Works the turn as the card tells the player to: only the engine, the hand points, the couplings and the hand brakes are his. */
class Hand extends LineShunter {
  private at: InternalRoad;
  constructor(
    railway: Railway,
    readonly spec: InternalRailwaySpec,
    engine: VehicleSpec,
    label: string,
  ) {
    const home = spec.roads.find((r) => r.name === spec.engineRoad)!;
    super(railway, { from: spec.roads[0]!.group, to: spec.roads.at(-1)!.stand, home: home.stand, engine, label });
    this.at = home;
  }
  update(dt: number): void {
    this.work(dt);
  }
  private go(name: string): void {
    const [from, road] = [this.at, this.spec.roads.find((r) => r.name === name)!];
    this.at = road;
    const toe = Math.min(...[from, road].map((r) => this.x(this.outOf(r.group))));
    this.steps.push({ kind: 'run', left: () => this.east(this.set) - toe + CLEAR_OF_TOES, top: LONG_MOVES }, { kind: 'set', points: road.points });
  }
  private into(name: string): void {
    const road = this.spec.roads.find((r) => r.name === name)!;
    this.steps.push({ kind: 'run', left: () => this.east(this.set) - this.x(road.stand), top: LONG_MOVES });
  }
  plan(run: DutyRun): void {
    this.spec.rakes.slice(0, 2).forEach((r, i) => {
      if (i > 0 || r.home !== this.at.name) this.go(r.home);
      this.steps.push({ kind: 'couple' });
      this.go(r.to);
      this.into(r.to);
      this.steps.push({ kind: 'until', done: () => run.done[2 * i]! });
      this.go(r.home);
      this.into(r.home);
      this.steps.push({ kind: 'do', act: () => void this.railway.uncouple(this.engine, 'rear') });
    });
    this.go(this.spec.engineRoad);
    this.into(this.spec.engineRoad);
  }
}

describe("a turn on a works's own engine", () => {
  it.each([
    [1930, 'works-pit', 4],
    [42, 'works-ash', 4],
    [3, 'works-iron', 4],
    [3, 'works-ingots', 2],
  ])('can be worked through as the card says (seed %i, %s)', (seed, id, jobs) => {
    const n = generateNetwork(seed);
    const duty = playerDuties(n, workingDay(n).trains).find((d) => d.id === id)!;
    const m = n.minerals.find((x) => x.name === duty.works!.name)!;
    const spec = internalRailwaySpecs(m)[duty.works!.line]!;
    const railway = new Railway(n.track);
    const own = internalEngine(n, m, duty.works!.line);
    expect(own.label).toBe(duty.engine);
    const hand = new Hand(railway, spec, own.spec, own.label);
    const shift = new InternalShift(railway, spec, OPEN_WAGON_12T, hand.engine);
    const run = new DutyRun(railway, duty, hand.engine);
    // Nothing's done to begin with, though the engine's on its road and the wagons on theirs.
    expect(duty.tasks).toHaveLength(jobs + 1);
    expect(run.update(0)).toEqual([]);
    expect(run.done.some(Boolean)).toBe(false);
    // C or X, whichever the player presses with her up against the wagons behind, couples them.
    const beside = new Railway(n.track);
    const { vehicles: rake } = new InternalShift(beside, spec, OPEN_WAGON_12T, beside.addVehicle(own.spec, hand.engine.position, 'shed')).rakes[0]!;
    const engineAt = [rake[0]!, rake.at(-1)!].flatMap((w) =>
      ([1, -1] as const).map((way) => ({ w, way, at: n.track.move({ ...w.position, dir: (w.position.dir * way) as 1 | -1 }, w.halfLength + own.spec.lengthOverBuffers / 2 + 0.05).position })),
    );
    const clear = engineAt.filter(({ at }) => rake.every((w) => w.position.seg !== at.seg || Math.abs(w.position.s - at.s) > w.halfLength + own.spec.lengthOverBuffers / 2));
    expect(clear.length).toBeGreaterThan(0);
    // (Facing away from them, as she stands on every road here.)
    const her = beside.addVehicle(own.spec, clear[0]!.at, 'her');
    expect(beside.coupleEitherEnd(her, 'front')).toMatchObject({ ok: true, end: 'rear' });
    hand.plan(run);
    const trouble: string[] = [];
    let t = 0;
    for (; !run.finished && t < 2 * 3600 && !trouble.length; t += DT) {
      hand.update(DT);
      shift.update(DT);
      railway.step(DT);
      for (const e of railway.drainEvents()) {
        if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(`${e.type} at ${(t / 60).toFixed(1)} min`);
        if (e.type === 'buffer-impact') run.impact(e.a, e.b, e.speed);
      }
      run.update(duty.bookOn + t);
    }
    expect(trouble).toEqual([]);
    expect(run.finished).toBe(true);
    expect(run.ticket()).toMatchObject({ tasksDone: jobs + 1, tasksTotal: jobs + 1, roughShunts: 0 });
    expect(t / 60).toBeGreaterThan(8);
    expect(t / 60).toBeLessThan(75);
    // What's been put back is being filled, with its brake on; she's in her shed, away from the coal.
    const coal = hand.engine.engine!.bunkerCoal;
    for (let k = 0; k < 120 / DT; k++) {
      hand.update(DT);
      shift.update(DT);
      railway.step(DT);
    }
    const last = shift.rakes[jobs / 2 - 1]!;
    expect(last.vehicles[0]!.handBrakeOn).toBe(true);
    expect(last.vehicles.some((v) => v.load > 0)).toBe(true);
    expect(hand.engine.engine!.bunkerCoal).toBeLessThanOrEqual(coal);
    // Out by the staithe, she's coaled, with the water column in reach of her tanks too.
    const stand = spec.roads.find((r) => r.name === spec.engineRoad)!.stand;
    const w = m.internal ?? [m.steelworks!.iron, m.steelworks!.steel][duty.works!.line]!;
    const out = railway.addVehicle(own.spec, n.track.move({ ...stand, dir: (-stand.dir) as 1 | -1 }, w.stabling!.ready).position, 'out');
    const again = new InternalShift(new Railway(n.track), { ...spec, rakes: [] }, OPEN_WAGON_12T, out);
    out.engine!.bunkerCoal = 100;
    for (let k = 0; k < 60 / DT; k++) again.update(DT);
    expect(out.engine!.bunkerCoal).toBeGreaterThan(200);
    const p = railway.bodyPose(out);
    // (Her filler's on top of the saddle tank, at its front: 1.39 m ahead of her middle, as `engineFittings` draws it.)
    const filler = { x: p.x + 1.39 * Math.cos(p.heading), z: p.z + 1.39 * Math.sin(p.heading) };
    expect(columnInReach(n.waterColumns, [filler])).not.toBeNull();
  }, 900_000);

  it.each([1930, 3, 4, 7, 12, 30])('is offered for each large works, with a key for every set of points (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const duties = playerDuties(n, workingDay(n).trains);
    expect(new Set(duties.map((d) => d.id)).size).toBe(duties.length);
    const lines = n.minerals.flatMap((m) => internalRailwaySpecs(m).map((spec) => ({ m, spec })));
    const turns = duties.filter((d) => d.works && !d.night);
    expect(turns).toHaveLength(lines.length);
    expect(duties.filter((d) => d.works && d.night)).toHaveLength(n.minerals.filter((m) => m.kind === 'steelworks').length);
    turns.forEach((d, i) => {
      const { m, spec } = lines[i]!;
      expect(d.title.startsWith(m.name)).toBe(true);
      internalPoints(spec).forEach((id, k) => {
        expect(d.summary).toMatch(new RegExp(`${id} (normal|reversed), key ${k + 1}\\b`));
      });
    });
  });
});
