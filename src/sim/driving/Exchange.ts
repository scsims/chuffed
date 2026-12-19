import type { Railway } from '../rolling/Railway';
import type { Cargo, Vehicle, VehicleSpec } from '../rolling/Vehicle';
import type { Work } from '../timetable/types';
import type { PointsId, SegmentId, Track, TrackPosition } from '../track/Track';
import { beyond, easing, ShuntingHands } from './shunting';

/**
 * A mineral trip at a works's exchange sidings, swapping its wagons for the
 * ones waiting to go. Stood on Road 1 of the run-round loop, the engine
 * comes off and runs forward on to the works line, clear of the loop's far
 * points; back along Road 2 and out over the near points on to the single
 * line; and forward again over the points into Road 3, on to the wagons
 * there. Coupled up, the trip takes them away the way it came, engine first,
 * the engine running backwards. The wagons it brought stand in Road 1 for the
 * works.
 */

type ExchangeWork = Extract<Work, { type: 'exchange' }>;
type Phase = 'ahead' | 'back' | 'in' | 'done';

/** Clear of points before throwing them behind him, m. */
const CLEAR_OF_POINTS = 6;
/** Top speed for the longer moves, m/s (about 10 mph). */
const LONG_MOVE = 4.5;
/**
 * If it's not done in this long, s (it takes about ten minutes), something's
 * gone wrong: the engine goes straight on to its wagons rather than leave the
 * branch blocked.
 */
export const EXCHANGE_LIMIT = 25 * 60;

/** The engine end of a train: the engine and its tender. */
const engineEnd = (v: Vehicle) => v.engine || v.spec.kind === 'tender';

/** Where a set of points' toe is, facing out of it, away from the blades. */
export function outOfToe(track: Track, id: PointsId): TrackPosition {
  const toe = track.points(id).toe;
  return toe.end === 'A' ? { seg: toe.seg, s: 0, dir: 1 } : { seg: toe.seg, s: track.segment(toe.seg).length, dir: -1 };
}

export class Exchange {
  phase: Phase = 'ahead';
  /** Given up and moved straight to how it should end. */
  snapped = false;
  /** The engine and tender, front first (the way they arrived). */
  readonly loco: Vehicle[];
  /** What it brought, left on Road 1. */
  readonly left: Vehicle[];
  private readonly hands: ShuntingHands;
  private readonly east: TrackPosition;
  private readonly west: TrackPosition;
  private time = 0;

  constructor(
    readonly railway: Railway,
    /** The train, front first, stood on Road 1 with the engine at the far end. */
    train: Vehicle[],
    readonly work: ExchangeWork,
  ) {
    const k = train.findIndex((v) => !engineEnd(v));
    this.loco = train.slice(0, k);
    this.left = train.slice(k);
    this.hands = new ShuntingHands(this.loco.find((v) => v.engine)!);
    const track = railway.track;
    this.east = outOfToe(track, work.points.east);
    this.west = outOfToe(track, work.points.west);
    railway.uncouple(this.loco.at(-1)!, 'rear');
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** The train it takes away, front first the way it runs (the engine's tender end first). */
  get train(): Vehicle[] {
    const set = this.railway.coupledSet(this.loco[0]!);
    // Westmost first: furthest out along the way out of the near points.
    return [...set].sort((a, b) => beyond(this.railway.track, this.west, b.position) - beyond(this.railway.track, this.west, a.position));
  }

  update(dt: number): void {
    this.time += dt;
    if (this.phase !== 'done' && this.time > EXCHANGE_LIMIT) {
      this.snap();
      return;
    }
    const track = this.railway.track;
    const { points } = this.work;
    switch (this.phase) {
      case 'ahead': {
        // Forward on to the works line till the tender's clear of the far points.
        track.setPoints(points.east, 'normal');
        const rear = this.loco.at(-1)!;
        const left = CLEAR_OF_POINTS - (beyond(track, this.east, rear.position) - rear.halfLength);
        if (left <= 0) this.stopThen('back');
        else this.hands.drive(easing(left), dt);
        return;
      }
      case 'back': {
        // Back along Road 2 and out on to the single line, clear of the near points.
        track.setPoints(points.east, 'reverse');
        track.setPoints(points.road3, 'normal');
        track.setPoints(points.west, 'reverse');
        const front = this.loco[0]!;
        const left = CLEAR_OF_POINTS - (beyond(track, this.west, front.position) - front.halfLength);
        if (left <= 0) this.stopThen('in');
        else this.hands.drive(-easing(left, LONG_MOVE), dt);
        return;
      }
      case 'in': {
        // Forward into Road 3, buffer up to the wagons and couple.
        track.setPoints(points.road3, 'reverse');
        const front = this.loco[0]!;
        const gap = this.railway.neighbourAt(front, 'front', 600)?.gap ?? Infinity;
        if (gap < 0.3 && this.railway.couple(front, 'front').ok) {
          this.hands.stand();
          this.phase = 'done';
          return;
        }
        this.hands.drive(easing(Math.max(0, gap - 0.1), LONG_MOVE), dt);
        return;
      }
      case 'done':
        this.hands.stand();
        return;
    }
  }

  /** Gives up working it: the engine straight on to the wagons in Road 3, the road set to take them away. */
  snap(): void {
    const r = this.railway;
    const { points } = this.work;
    r.track.setPoints(points.west, 'reverse');
    r.track.setPoints(points.road3, 'reverse');
    // The westmost of the wagons waiting in Road 3.
    const road3 = r.track.points(points.road3).reverse.seg;
    const waiting = r.vehicles.filter((v) => v.position.seg === road3 && !this.loco.includes(v));
    const first = waiting.sort((a, b) => beyond(r.track, this.west, b.position) - beyond(r.track, this.west, a.position))[0];
    if (first) {
      // The waiting wagons face the buffers: the engine laid facing them too, tender first, just short of the first.
      const end = r.track.move(first.position, -(first.halfLength + 0.3)).position;
      const rearOf = r.track.move(end, -r.layLength(this.loco)).position;
      r.teleport([...this.loco].reverse(), rearOf);
      r.couple(this.loco[0]!, 'front');
    }
    const c = this.hands.engine.controls!;
    c.regulator = 0;
    c.brake = 1;
    this.snapped = true;
    this.phase = 'done';
  }

  private stopThen(next: Phase): void {
    this.hands.stand();
    if (this.hands.stopped) this.phase = next;
  }
}

/** A works's exchange sidings, and what the trips to it take away. */
export interface MineralSidingsSpec {
  /** The trips' description, which they run under. */
  description: string;
  points: ExchangeWork['points'];
  /** The loop's Road 1, where trips leave their wagons. */
  road1: SegmentId;
  /** Just short of Road 3's buffers, facing them. */
  road3Stand: TrackPosition;
  /** The wagons waiting at the start of the day, along Road 3 from the loop end: the brake van last, by the buffers. */
  waiting: Array<{ spec: VehicleSpec; label: string; load?: number; cargo?: Cargo }>;
  /** How full what goes away is, as a fraction of what each wagon carries. */
  load: number;
  /** What the works's wagons carry. */
  cargo: Cargo;
  /** Each wagon that comes loaded goes empty, and each that comes empty goes loaded, with what it's for: at a steelworks. */
  swaps?: boolean;
}

/** How much a wagon a trip has brought is to have in it when it goes away, kg. */
export function turnedLoad(spec: MineralSidingsSpec, w: Vehicle): number {
  return w.spec.capacity * (spec.swaps ? (w.load > 0 ? 0 : 1) : spec.load);
}

/**
 * Between trips, the works's side of the exchange (until the works has its
 * own engine to do it): the wagons a trip left on Road 1 are loaded (or
 * emptied), and stand ready in Road 3 for the next, the brake van at the
 * buffer end, and the loop's hand points go back. Done at a stroke, where
 * nobody can see.
 */
export class MineralSidings {
  private readonly road1: SegmentId;
  private readonly road3: SegmentId;

  constructor(
    readonly railway: Railway,
    readonly spec: MineralSidingsSpec,
  ) {
    const track = railway.track;
    this.road1 = spec.road1;
    this.road3 = spec.road3Stand.seg;
    const length = spec.waiting.reduce((sum, w) => sum + w.spec.lengthOverBuffers + w.spec.couplingSlack / 2, 0);
    const rearOf = track.move(spec.road3Stand, -length).position;
    const placed = railway.placeRake(rearOf, spec.waiting.map((w) => [w.spec, w.label]));
    for (const [i, v] of placed.entries()) {
      const w = spec.waiting[i]!;
      v.load = v.spec.capacity * (w.load ?? spec.load);
      v.cargo = w.cargo ?? spec.cargo;
      if (v.spec.kind === 'brake-van') v.handBrakeOn = true;
    }
  }

  /** The vehicles standing on Road 1 or Road 3. */
  private on(road: 1 | 3): Vehicle[] {
    const seg = road === 1 ? this.road1 : this.road3;
    return this.railway.vehicles.filter((v) => v.position.seg === seg);
  }

  /**
   * Turn round what the last trip left, if nobody can see Road 1 or Road 3
   * (`unseen`): true if it did.
   */
  turnRound(unseen: (v: Vehicle) => boolean): boolean {
    const r = this.railway;
    const left = this.on(1);
    if (left.length === 0 || left.some((v) => v.engine || v.spec.kind === 'tender')) return false;
    const waiting = this.on(3);
    if (waiting.length > 0 || !left.every(unseen)) return false;
    // Free of each other, wagons first and the van last, loaded and laid in Road 3.
    for (const v of left) for (const end of ['front', 'rear'] as const) r.uncouple(v, end);
    const vans = left.filter((v) => v.spec.kind === 'brake-van');
    const order = [...left.filter((v) => !vans.includes(v)), ...vans];
    const rearOf = r.track.move(this.spec.road3Stand, -r.layLength(order)).position;
    r.teleport(order, { ...rearOf, dir: this.spec.road3Stand.dir });
    for (let i = 0; i < order.length - 1; i++) r.couple(order[i]!, 'front');
    for (const v of order) {
      if (!vans.includes(v)) {
        v.load = turnedLoad(this.spec, v);
        if (!this.spec.swaps) v.cargo = this.spec.cargo;
      } else v.handBrakeOn = true;
    }
    for (const p of Object.values(this.spec.points)) r.track.setPoints(p, 'normal');
    return true;
  }
}
