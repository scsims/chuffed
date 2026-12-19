import { AutoFireman } from '../steam/AutoFireman';
import type { Railway } from '../rolling/Railway';
import type { Vehicle, VehicleEnd, VehicleSpec } from '../rolling/Vehicle';
import type { PointsId, Track, TrackPosition } from '../track/Track';
import { easing, ShuntingHands } from './shunting';

/**
 * A works's engine at its shunting: a list of steps worked through one by
 * one, runs measured along the works (eastward, whatever way it lies on the
 * map), points thrown by hand with the engine stood. She faces west, out of
 * the works, and has her wagons behind her to the east.
 */

export type ShuntingStep =
  | { kind: 'set'; points: Array<[PointsId, 'normal' | 'reverse']> }
  /** Run till `left()` (metres still to go, along the engine's front; negative: setting back) is done, to `within` so many metres. */
  | { kind: 'run'; left: () => number; top?: number; within?: number }
  /** Set back on to whatever's behind and couple to it. */
  | { kind: 'couple' }
  | { kind: 'do'; act: () => void }
  | { kind: 'wait'; seconds: number }
  | { kind: 'until'; done: () => boolean };

/** Clear of points before throwing them, m. */
export const CLEAR_OF_TOES = 6;
/** Speed for the longer moves, m/s (about 8 mph). */
export const LONG_MOVES = 3.5;

/** Where an engine stands at home, at a road's end (`home` just short of its buffers, facing them): facing out, her back to them. */
export function standingAtHome(track: Track, home: TrackPosition, engine: VehicleSpec): TrackPosition {
  return track.move({ ...home, dir: (-home.dir) as 1 | -1 }, engine.lengthOverBuffers / 2 + 1).position;
}

export abstract class LineShunter {
  readonly engine: Vehicle;
  protected readonly hands: ShuntingHands;
  protected steps: ShuntingStep[] = [];
  private stepTime = 0;
  private readonly origin: { x: number; z: number };
  private readonly axis: { x: number; z: number };

  constructor(
    readonly railway: Railway,
    /** Along the works from one toe eastward to a stand; and where the engine stands between jobs, a road's end, facing the buffers. */
    private readonly line: { from: PointsId; to: TrackPosition; home: TrackPosition; engine: VehicleSpec; label: string },
  ) {
    const track = railway.track;
    const toe = track.poseAt(this.outOf(line.from));
    const far = track.poseAt(line.to);
    const len = Math.hypot(far.x - toe.x, far.z - toe.z);
    this.origin = { x: toe.x, z: toe.z };
    this.axis = { x: (far.x - toe.x) / len, z: (far.z - toe.z) / len };
    this.engine = railway.addVehicle(line.engine, standingAtHome(track, line.home, line.engine), line.label);
    this.engine.autoFireman = new AutoFireman();
    this.hands = new ShuntingHands(this.engine);
    this.hands.stand();
  }

  /** Call each step. */
  abstract update(dt: number): void;

  /** Along the works, m: eastward from the toe it's measured from. */
  protected x(p: TrackPosition): number {
    const q = this.railway.track.poseAt(p);
    return (q.x - this.origin.x) * this.axis.x + (q.z - this.origin.z) * this.axis.z;
  }
  protected side(p: TrackPosition): number {
    const q = this.railway.track.poseAt(p);
    return Math.abs(-(q.x - this.origin.x) * this.axis.z + (q.z - this.origin.z) * this.axis.x);
  }
  protected east(vs: Vehicle[]): number {
    return Math.max(...vs.map((v) => this.x(v.position) + v.halfLength));
  }
  protected get set(): Vehicle[] {
    return this.railway.coupledSet(this.engine);
  }

  /** Facing out of some points' toe, away from the blades. */
  protected outOf(id: PointsId): TrackPosition {
    const track = this.railway.track;
    const toe = track.points(id).toe;
    return toe.end === 'A' ? { seg: toe.seg, s: 0, dir: 1 } : { seg: toe.seg, s: track.segment(toe.seg).length, dir: -1 };
  }

  /** A new list of steps: the first from the start. */
  protected restart(): void {
    this.stepTime = 0;
  }

  /** The engine put straight back where she stands between jobs. */
  protected putHome(): void {
    const { home } = this.line;
    const away = { ...home, dir: (-home.dir) as 1 | -1 };
    this.railway.teleport([this.engine], this.railway.track.move(away, 1 + this.engine.spec.lengthOverBuffers).position);
  }

  /** Coaled and watered, between jobs. */
  protected replenish(): void {
    const e = this.engine.engine!;
    e.tankWater = e.spec.tankCapacity;
    e.bunkerCoal = e.spec.bunkerCapacity;
  }

  /** How fast to go with `left` metres to go: slowing for it, and no faster than her brake can stop all she has with her, using half of it. */
  private approach(left: number, top?: number): number {
    const mass = this.set.reduce((sum, v) => sum + v.mass, 0);
    const brake = (0.5 * this.engine.spec.traction!.brakeForce) / mass;
    return Math.min(easing(left, top), Math.max(easing(0), Math.sqrt(2 * brake * left)));
  }

  protected work(dt: number): void {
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
        if (Math.abs(left) < (step.within ?? 0.4)) {
          this.hands.stand();
          if (this.hands.stopped) next();
          return;
        }
        this.hands.drive(Math.sign(left) * this.approach(Math.abs(left), step.top), dt);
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
        this.hands.drive(-this.approach(Math.max(0, gap - 0.1), LONG_MOVES), dt);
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
      case 'until':
        this.hands.stand();
        if (step.done()) next();
    }
  }
}
