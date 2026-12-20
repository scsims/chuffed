import { describe, expect, it } from 'vitest';
import { buildDockBox, buildYardBox, CLEAR_OF_TOES, columnInReach, DutyRun, LineShunter, LONG_MOVES, Railway, railwayTime, Timetable, yardPilots, type PointsId, type SegmentId, type SignallingEvent, type TimetabledTrain, type TrackPosition, type Vehicle } from '../../src/sim';
import { allYards, DockShipping, dockEngine, dockPoints, dockWaiting, DockWork, generateNetwork, mulberry32, playerDuties, standWarehouse, warehouseStock, workingDay, type WithDocks } from '../../src/world';

const DT = 1 / 30;

/** Works the shift as the card tells the player to, with only the engine, the hand points, the couplings and the hand brakes. */
class Hand extends LineShunter {
  constructor(
    railway: Railway,
    readonly n: WithDocks,
  ) {
    const { spec, label, home } = dockEngine(n);
    super(railway, { from: n.docks.working.fan, to: n.docks.working.roads[1]!.stand, home, engine: spec, label });
  }
  update(dt: number): void {
    this.work(dt);
  }
  /** Out clear of the first points, and the road set. */
  private out(...points: Array<[PointsId, 'normal' | 'reverse']>): void {
    const toe = this.x(this.outOf(this.n.docks.working.fan));
    this.steps.push({ kind: 'run', left: () => this.east(this.set) - toe + CLEAR_OF_TOES, top: LONG_MOVES }, { kind: 'set', points });
  }
  private back(to: TrackPosition): void {
    this.steps.push({ kind: 'run', left: () => this.east(this.set) - this.x(to), top: LONG_MOVES });
  }
  private leave(): void {
    this.steps.push({ kind: 'do', act: () => void this.railway.uncouple(this.engine, 'rear') });
  }
  plan(run: DutyRun): void {
    const { n } = this;
    const [p2, p3, p4] = dockPoints(n);
    const { quays, working } = n.docks;
    const warehouse: Array<[PointsId, 'normal' | 'reverse']> = [[p2, 'reverse'], [p4, 'reverse']];
    const south: Array<[PointsId, 'normal' | 'reverse']> = [[p2, 'normal'], [p3, 'reverse']];
    this.out(...warehouse);
    this.steps.push({ kind: 'couple' });
    this.out(...south);
    this.back(working.roads[1]!.stand);
    this.leave();
    this.out(...warehouse);
    this.steps.push({ kind: 'couple' });
    this.out([p2, 'reverse'], [p4, 'normal']);
    this.steps.push({ kind: 'couple' });
    this.leave();
    this.out(...south);
    this.steps.push({ kind: 'until', done: () => run.done[0]! }, { kind: 'couple' });
    this.out(...warehouse);
    this.back({ seg: quays.warehouse as SegmentId, s: 90, dir: 1 });
    this.leave();
    this.out([p2, 'normal'], [p3, 'normal']);
    const home = dockEngine(n).home;
    this.steps.push({ kind: 'run', left: () => this.east([this.engine]) + 1 - this.x(home), top: LONG_MOVES });
  }
}

describe('a shift on the docks engine', () => {
  it.each([42, 3])('can be worked through as the card says, in time for the goods, with the cranes emptying the coal (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const duty = playerDuties(n, workingDay(n).trains).find((d) => d.id === 'docks')!;
    const railway = new Railway(n.track);
    const hand = new Hand(railway, n);
    expect(hand.engine.label).toBe(duty.engine);
    const { coal, fish } = standWarehouse(railway, n.docks);
    const work = new DockWork(railway, n.docks, mulberry32(seed), dockWaiting(n));
    const { box, signalman } = buildDockBox(railway, n.docks.junction, 'Docks');
    void box;
    // The ships coming and going the while, and the one that's waiting for the coal.
    const { berth, at } = duty.sailing!;
    const steamer = n.docks.ships[berth]!;
    const shipping = new DockShipping(n.docks, n.bridges.filter((b) => b.opens).slice(0, 1), work, seed, duty.bookOn, { berth, at, ready: () => coal.every((v) => v.load === 0) });
    work.moored = () => shipping.moored;
    expect(duty.tasks[0]!.text).toContain(railwayTime(duty.tasks[0]!.by!));
    let coaled = Infinity;
    let sailed = Infinity;
    const run = new DutyRun(railway, duty, hand.engine);
    expect(run.update(0)).toEqual([]);
    expect(run.done.some(Boolean)).toBe(false);
    // Her filler's in reach of the column as she stands: on top of the saddle tank, 1.39 m ahead of her middle.
    const p = railway.bodyPose(hand.engine);
    expect(columnInReach(n.waterColumns, [{ x: p.x + 1.39 * Math.cos(p.heading), z: p.z + 1.39 * Math.sin(p.heading) }])).not.toBeNull();
    hand.plan(run);
    const trouble: string[] = [];
    let t = 0;
    for (; !run.finished && t < 2 * 3600 && !trouble.length; t += DT) {
      hand.update(DT);
      railway.step(DT);
      work.update(DT);
      shipping.update(DT, duty.bookOn + t, null);
      if (run.done[0]) coaled = Math.min(coaled, t);
      if (shipping.drainNews().some((x) => x.toUpperCase().includes(`THE ${steamer.name} IS CASTING OFF`))) sailed = Math.min(sailed, t);
      signalman.update(DT);
      for (const e of signalman.drainEvents()) if (e.type === 'spad') trouble.push('passed a signal at danger');
      for (const e of railway.drainEvents()) {
        if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(`${e.type} at ${(t / 60).toFixed(1)} min`);
        if (e.type === 'buffer-impact') run.impact(e.a, e.b, e.speed);
      }
      run.update(duty.bookOn + t);
    }
    expect(trouble).toEqual([]);
    expect(run.done).toEqual([true, true, true, true]);
    expect(run.ticket()).toMatchObject({ tasksDone: 4, roughShunts: 0 });
    expect(t / 60).toBeGreaterThan(20);
    // With time in hand for a player who's slower about it.
    expect(t / 60).toBeLessThan(80);
    expect(coal.every((v) => v.load === 0)).toBe(true);
    expect(duty.bookOn + coaled).toBeLessThan(duty.tasks[0]!.by!);
    // She's not gone before she's due to.
    for (; sailed === Infinity && t < 100 * 60; t += 0.25) {
      work.update(0.25);
      shipping.update(0.25, duty.bookOn + t, null);
      if (shipping.drainNews().some((x) => x.toUpperCase().includes(`THE ${steamer.name} IS CASTING OFF`))) sailed = t;
    }
    expect(duty.bookOn + sailed).toBeGreaterThanOrEqual(at);
    expect(duty.bookOn + sailed).toBeLessThan(at + 8 * 60);
    expect(railway.coupledSet(fish[0]!)).toHaveLength(fish.length + dockWaiting(n).length);
    // All as the goods wants it: the south quay empty, and nobody in its way.
    expect(railway.vehicles.filter((v) => v.position.seg === n.docks.quays.south)).toEqual([]);
    expect(n.docks.working.area).not.toContain(hand.engine.position.seg);
  }, 900_000);

  it.each([1930, 42, 3, 10, 12, 30, 1924, 7])('is offered by day with time before the next goods, and by night (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const duties = playerDuties(n, trains);
    expect(new Set(duties.map((d) => d.id)).size).toBe(duties.length);
    const day = duties.find((d) => d.id === 'docks')!;
    const night = duties.find((d) => d.id === 'docks-night')!;
    expect([day.night, night.night]).toEqual([undefined, true]);
    expect(day.bookOn).toBeGreaterThanOrEqual(6 * 3600);
    expect(day.bookOn).toBeLessThanOrEqual(17 * 3600);
    const there = trains.flatMap((t) => t.calls.filter((c) => c.work.some((w) => w.type === 'quays')));
    for (const c of there) expect(c.depart! <= day.bookOn || c.arrive! >= day.bookOn + 99 * 60).toBe(true);
    const next = there.map((c) => c.arrive!).filter((a) => a > day.bookOn && a < day.bookOn + 4 * 3600).sort((a, b) => a - b)[0];
    expect(day.summary).toContain(next === undefined ? 'no goods due' : `The goods is due at ${railwayTime(next)}`);
    dockPoints(n).forEach((id, k) => {
      expect(n.track.allPoints.some((p) => p.id === id)).toBe(true);
      expect(day.summary).toMatch(new RegExp(`${id} (normal|reversed), key ${k + 1}\\b`));
    });
    // And the goods, wherever there's one, once, with the wagons waiting to come away with it.
    const goods = duties.filter((d) => d.id.startsWith('UQ'));
    expect(goods).toHaveLength(there.length ? 1 : 0);
    for (const d of goods) {
      expect(d.tasks.map((t) => t.check.type)).toEqual(['stand', 'coupled']);
      expect(d.rearFrom).toEqual({ [d.tasks[0]!.call!]: dockWaiting(n)[0]!.label });
    }
    // No two wagons of the same name among what a turn's to move.
    const { coal, fish } = warehouseStock(n.docks);
    const names = [...coal, ...fish, ...dockWaiting(n).map((c) => c.label), ...goods.flatMap((d) => d.train!.formation.map((c) => c.label))];
    expect(new Set(names).size).toBe(names.length);
  }, 300_000);
});

describe('the goods to the docks', () => {
  it.each([42, 1930])("is a turn that's ticked off as it's worked, there and away again (seed %i)", (seed) => {
    const n = generateNetwork(seed);
    const duty = playerDuties(n, workingDay(n).trains).find((d) => d.id.startsWith('UQ'))!;
    // Worked by the computer's men, made up already as it is for the player.
    const t = duty.train!;
    const train: TimetabledTrain = { ...t, crew: 'ai', calls: t.calls.map((c, i) => (i === 0 ? { ...c, work: c.work.map((w) => (w.type === 'refuge' ? { ...w, makeUp: undefined } : w)) as typeof c.work } : c)) };
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describeTrain = { describe: (v: Vehicle) => timetable?.routeOf(v) };
    const boxes = [...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describeTrain)), buildDockBox(railway, n.docks.junction, 'Docks', describeTrain)];
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [train], pilots: yardPilots(railway, n.yards.slice(1).map((y) => y.layout)) });
    const work = new DockWork(railway, n.docks, mulberry32(seed), dockWaiting(n));
    standWarehouse(railway, n.docks);
    const own = dockEngine(n);
    railway.addVehicle(own.spec, own.at, own.label).handBrakeOn = true;
    let run: DutyRun | null = null;
    const news: string[] = [];
    const trouble: string[] = [];
    const signalling: SignallingEvent[] = [];
    for (let now = duty.bookOn - 60; now < t.calls.at(-1)!.arrive! + 20 * 60 && !run?.finished; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) {
        b.signalman.update(DT);
        signalling.push(...b.signalman.drainEvents());
      }
      work.update(DT);
      for (const e of railway.drainEvents()) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(`${railwayTime(now)} ${e.type}`);
      const engine = timetable.trains[0]?.vehicles.find((v) => v.engine);
      if (!run && engine) run = new DutyRun(railway, duty, engine);
      if (run) news.push(...run.update(now));
    }
    expect(trouble).toEqual([]);
    expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
    expect(run!.done).toEqual([true, true]);
    expect(run!.finished).toBe(true);
    // Not away from the docks until it has the wagons it came for.
    const away = news.findIndex((x) => x.startsWith(`Left ${n.docks.name}`));
    expect(away).toBeGreaterThan(news.findIndex((x) => x.includes('North quay')));
    expect(run!.ticket().finalLate).toBeLessThan(6);
  }, 900_000);
});
