import { AutoFireman } from '../steam/AutoFireman';
import type { Railway } from '../rolling/Railway';
import type { Vehicle, VehicleEnd, VehicleSpec } from '../rolling/Vehicle';
import type { PointsId, SegmentId, TrackPosition } from '../track/Track';
import type { MineralSidings } from './Exchange';
import { easing, ShuntingHands } from './shunting';

/**
 * The works's own engine, turning the exchange sidings round between trips.
 *
 * A trip leaves its wagons on Road 1, its van at the near (west) end, and
 * takes away what stands in Road 3, its van at the buffer end. The order
 * can't be turned round by pushing and pulling alone, so the engine, from
 * its stand at the end of works siding 2:
 *
 *  1. runs round the wagons by Road 2, out on to the single line, and back
 *     on to the van;
 *  2. draws the van out on to the single line and sets it back into Road 3,
 *     down to the buffers, and leaves it there with its brake on;
 *  3. comes out, back on to the wagons on Road 1, and pushes them up the
 *     works line into works siding 1, to be loaded (or emptied);
 *  4. draws them out on to the single line, sets them back into Road 3 on
 *     to the van and couples them to it;
 *  5. and goes home: out, along Road 1, and back into works siding 2.
 *
 * Nothing's done while another train's about the works. If a cycle isn't
 * done in time, it's finished at a stroke, as the sidings were before the
 * works had an engine.
 */

/** The works's track as its engine knows it. */
export interface WorksPilotSpec {
  /** The hand points: the loop's near end (west), Road 3's off Road 2, the loop's far end (east), and the works sidings'. */
  points: { west: PointsId; road3: PointsId; east: PointsId; fan: PointsId };
  road1: SegmentId;
  /** Just short of the buffers of Road 3 and of each works siding, facing them. */
  road3Stand: TrackPosition;
  siding1Stand: TrackPosition;
  siding2Stand: TrackPosition;
}

type Step =
  | { kind: 'set'; points: Array<[PointsId, 'normal' | 'reverse']> }
  /** Run till `left()` (metres still to go, along the engine's front; negative: setting back) is done. */
  | { kind: 'run'; left: () => number; top?: number }
  /** Set back on to whatever's behind and couple to it. */
  | { kind: 'couple' }
  | { kind: 'do'; act: () => void }
  | { kind: 'wait'; seconds: number };

/** Clear of points before throwing them, m. */
const CLEAR = 6;
/** Wagons on Road 1 must stand this long untouched, with nothing else about, before he starts, s. */
const SETTLE = 60;
/** Loading (or emptying) at the screens, the stage or the kilns, s. */
const LOADING = 8 * 60;
/** A whole cycle not done in this long, s, is finished at a stroke. */
export const WORKS_LIMIT = 50 * 60;
/** Speed for the longer moves, m/s (about 8 mph). */
const TOP = 3.5;
/** How far round the works he looks for other trains, m: along it, and either side. */
const ABOUT = { west: 260, side: 45 };

export class WorksPilot {
  readonly engine: Vehicle;
  /** At home, or working a cycle (the step it's at). */
  phase: 'home' | 'working' = 'home';
  /** Cycles finished at a stroke. */
  snaps = 0;
  /** Cycles done. */
  cycles = 0;
  private readonly hands: ShuntingHands;
  private steps: Step[] = [];
  private stepTime = 0;
  private cycleTime = 0;
  private settled = 0;
  private van: Vehicle | null = null;
  private wagons: Vehicle[] = [];
  private readonly origin: { x: number; z: number };
  private readonly axis: { x: number; z: number };

  constructor(
    readonly railway: Railway,
    readonly spec: WorksPilotSpec,
    readonly sidings: MineralSidings,
    engineSpec: VehicleSpec,
    label: string,
  ) {
    const track = railway.track;
    // Along the works, eastward from the loop's near-end toe.
    const toe = track.poseAt(outOf(railway, spec.points.west));
    const far = track.poseAt(spec.siding1Stand);
    const len = Math.hypot(far.x - toe.x, far.z - toe.z);
    this.origin = { x: toe.x, z: toe.z };
    this.axis = { x: (far.x - toe.x) / len, z: (far.z - toe.z) / len };
    // At the end of works siding 2, facing out (west).
    const stand = spec.siding2Stand;
    const at = track.move({ ...stand, dir: (-stand.dir) as 1 | -1 }, engineSpec.lengthOverBuffers / 2 + 1).position;
    this.engine = railway.addVehicle(engineSpec, at, label);
    this.engine.autoFireman = new AutoFireman();
    this.hands = new ShuntingHands(this.engine);
    this.hands.stand();
  }

  /** Along the works, m: eastward from the loop's near-end toe. */
  private x(p: TrackPosition): number {
    const q = this.railway.track.poseAt(p);
    return (q.x - this.origin.x) * this.axis.x + (q.z - this.origin.z) * this.axis.z;
  }
  private side(p: TrackPosition): number {
    const q = this.railway.track.poseAt(p);
    return Math.abs(-(q.x - this.origin.x) * this.axis.z + (q.z - this.origin.z) * this.axis.x);
  }
  private east(vs: Vehicle[]): number {
    return Math.max(...vs.map((v) => this.x(v.position) + v.halfLength));
  }
  private west(vs: Vehicle[]): number {
    return Math.min(...vs.map((v) => this.x(v.position) - v.halfLength));
  }
  private get set(): Vehicle[] {
    return this.railway.coupledSet(this.engine);
  }

  /** Call each step. */
  update(dt: number): void {
    if (this.phase === 'home') {
      this.hands.stand();
      if (this.ready(dt)) this.begin();
      return;
    }
    this.cycleTime += dt;
    if (this.cycleTime > WORKS_LIMIT) {
      this.snap();
      return;
    }
    this.work(dt);
  }

  /** Wagons on Road 1 and none in Road 3, settled, with no other engine about the works. */
  private ready(dt: number): boolean {
    const r = this.railway;
    // What stands on Road 1, and anything coupled to it hanging over its ends.
    const on1 = r.vehicles.find((v) => v.position.seg === this.spec.road1);
    const road1 = on1 ? r.coupledSet(on1) : [];
    const road3 = r.vehicles.filter((v) => v.position.seg === this.spec.road3Stand.seg);
    const about = r.vehicles.filter((v) => v !== this.engine && !road1.includes(v) && this.x(v.position) > -ABOUT.west && this.side(v.position) < ABOUT.side);
    const ok = road1.length > 0 && !road1.some((v) => v.engine || v.spec.kind === 'tender') && road3.length === 0 && about.length === 0 && road1.every((v) => Math.abs(v.velocity) < 0.01);
    this.settled = ok ? this.settled + dt : 0;
    return this.settled > SETTLE;
  }

  private begin(): void {
    const r = this.railway;
    const rake = r.coupledSet(r.vehicles.find((v) => v.position.seg === this.spec.road1)!);
    const vans = rake.filter((v) => v.spec.kind === 'brake-van');
    // The van's at the near end; any wagons not on Road 1 with the rest are left be.
    this.van = vans.sort((a, b) => this.x(a.position) - this.x(b.position))[0] ?? null;
    this.wagons = rake.filter((v) => v !== this.van);
    const { west, road3, east, fan } = this.spec.points;
    const out = () => this.east(this.set) - (-CLEAR);
    const eng = () => [this.engine, ...this.set.filter((v) => v.spec.kind === 'tender')];
    this.steps = [
      // Round the wagons, by Road 2 and out on to the single line.
      { kind: 'set', points: [[fan, 'reverse'], [east, 'reverse'], [road3, 'normal'], [west, 'reverse']] },
      { kind: 'run', left: () => this.east(eng()) + CLEAR, top: TOP },
      { kind: 'set', points: [[west, 'normal']] },
      ...(this.van
        ? ([
            // On to the van, and away with it alone.
            { kind: 'couple' },
            { kind: 'do', act: () => this.detachVan() },
            { kind: 'run', left: () => out() },
            // Back into Road 3 with it, down to the buffers, and leave it there.
            { kind: 'set', points: [[west, 'reverse'], [road3, 'reverse']] },
            { kind: 'run', left: () => -(this.x(this.spec.road3Stand) - this.east(this.set)), top: TOP },
            { kind: 'do', act: () => this.leave(this.van!) },
            { kind: 'run', left: () => out(), top: TOP },
            { kind: 'set', points: [[west, 'normal']] },
          ] satisfies Step[])
        : []),
      // On to the wagons, and up into works siding 1 with them.
      { kind: 'couple' },
      { kind: 'set', points: [[east, 'normal'], [fan, 'normal']] },
      { kind: 'run', left: () => -(this.x(this.spec.siding1Stand) - this.east(this.set)), top: TOP },
      { kind: 'wait', seconds: LOADING },
      { kind: 'do', act: () => this.load() },
      // Out on to the single line with them, and back into Road 3 on to the van.
      { kind: 'run', left: () => out(), top: TOP },
      { kind: 'set', points: [[west, 'reverse'], [road3, 'reverse']] },
      ...(this.van
        ? ([
            { kind: 'run', left: () => -(this.x(this.spec.road3Stand) - this.east(this.set) - this.van!.spec.lengthOverBuffers - 4), top: TOP },
            { kind: 'couple' },
          ] satisfies Step[])
        : ([{ kind: 'run', left: () => -(this.x(this.spec.road3Stand) - this.east(this.set)), top: TOP }] satisfies Step[])),
      { kind: 'do', act: () => this.leave(this.wagons[0]!) },
      // Home: out, along Road 1, and back into works siding 2.
      { kind: 'run', left: () => out(), top: TOP },
      { kind: 'set', points: [[west, 'normal'], [east, 'normal'], [fan, 'reverse']] },
      { kind: 'run', left: () => -(this.x(this.spec.siding2Stand) - 1 - this.east(this.set)), top: TOP },
      { kind: 'do', act: () => this.home() },
    ];
    this.phase = 'working';
    this.stepTime = 0;
    this.cycleTime = 0;
  }

  private work(dt: number): void {
    const step = this.steps[0];
    if (!step) return;
    this.stepTime += dt;
    const next = () => {
      this.steps.shift();
      this.stepTime = 0;
    };
    const track = this.railway.track;
    switch (step.kind) {
      case 'set':
        this.hands.stand();
        if (!this.hands.stopped) return;
        for (const [id, s] of step.points) track.setPoints(id, s);
        next();
        return;
      case 'run': {
        const left = step.left();
        if (Math.abs(left) < 0.4) {
          this.hands.stand();
          if (this.hands.stopped) next();
          return;
        }
        this.hands.drive(Math.sign(left) * easing(Math.abs(left), step.top), dt);
        return;
      }
      case 'couple': {
        // Setting back (east): the last vehicle of his train that way, and whatever stands beyond it.
        const set = this.set;
        const last = set.reduce((a, b) => (this.x(b.position) > this.x(a.position) ? b : a));
        let end: VehicleEnd | null = null;
        let gap = Infinity;
        for (const e of ['front', 'rear'] as VehicleEnd[]) {
          const n = this.railway.neighbourAt(last, e, 400);
          if (n?.b && !set.includes(n.b) && n.gap < gap) [end, gap] = [e, n.gap];
        }
        if (end && gap < 0.3 && this.railway.couple(last, end).ok) {
          this.hands.stand();
          for (const v of this.set) v.handBrakeOn = false;
          next();
          return;
        }
        this.hands.drive(-easing(Math.max(0, gap - 0.1), TOP), dt);
        return;
      }
      case 'do':
        this.hands.stand();
        if (!this.hands.stopped) return;
        step.act();
        next();
        return;
      case 'wait':
        this.hands.stand();
        if (this.stepTime >= step.seconds) next();
        return;
    }
  }

  /** The van off the wagons: the engine keeps it. */
  private detachVan(): void {
    const van = this.van!;
    for (const end of ['front', 'rear'] as VehicleEnd[]) {
      const n = this.railway.couplingAt(van, end);
      if (n && this.wagons.some((w) => w === n.a || w === n.b)) this.railway.uncouple(van, end);
    }
  }

  /** Uncouple from what he's brought, leaving it with a brake on. */
  private leave(v: Vehicle): void {
    this.railway.uncouple(this.engine, 'rear');
    const set = this.railway.coupledSet(v);
    const van = set.find((x) => x.spec.kind === 'brake-van');
    (van ?? v).handBrakeOn = true;
  }

  private load(): void {
    for (const w of this.wagons) {
      w.load = w.spec.capacity * this.sidings.spec.load;
      w.cargo = this.sidings.spec.cargo;
    }
  }

  private home(): void {
    for (const p of Object.values(this.spec.points)) this.railway.track.setPoints(p, 'normal');
    this.phase = 'home';
    this.steps = [];
    this.van = null;
    this.wagons = [];
    this.cycles++;
  }

  /**
   * Gone wrong: the wagons and van are put straight in Road 3, loaded, the
   * van at the buffer end, as the sidings were turned round before; and he's
   * put back at home.
   */
  snap(): void {
    const r = this.railway;
    for (const v of [this.engine, ...this.wagons, ...(this.van ? [this.van] : [])]) for (const end of ['front', 'rear'] as VehicleEnd[]) r.uncouple(v, end);
    const order = [...this.wagons, ...(this.van ? [this.van] : [])];
    if (order.length) {
      const stand = this.spec.road3Stand;
      r.teleport(order, r.track.move(stand, -r.layLength(order)).position);
      for (let i = 0; i < order.length - 1; i++) r.couple(order[i]!, 'front');
      this.load();
      if (this.van) this.van.handBrakeOn = true;
    }
    const stand = this.spec.siding2Stand;
    const away = { ...stand, dir: (-stand.dir) as 1 | -1 };
    r.teleport([this.engine], r.track.move(away, 1 + this.engine.spec.lengthOverBuffers).position);
    this.snaps++;
    this.home();
  }
}

/** Facing out of some points' toe, away from the blades. */
function outOf(railway: Railway, id: PointsId): TrackPosition {
  const toe = railway.track.points(id).toe;
  return toe.end === 'A' ? { seg: toe.seg, s: 0, dir: 1 } : { seg: toe.seg, s: railway.track.segment(toe.seg).length, dir: -1 };
}
