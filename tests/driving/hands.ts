import { CLEAR_OF_TOES, LineShunter, LONG_MOVES, type DutyRun, type InternalRailwaySpec, type InternalRoad, type PointsId, type Railway, type SegmentId, type TrackPosition, type VehicleSpec } from '../../src/sim';
import { dockEngine, dockPoints, type WithDocks } from '../../src/world';

/** Works the turn as the card tells the player to: only the engine, the hand points, the couplings and the hand brakes are his. */
export class WorksHand extends LineShunter {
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

/** Works the shift as the card tells the player to, with only the engine, the hand points, the couplings and the hand brakes. */
export class DocksHand extends LineShunter {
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
