import type { Railway } from '../rolling/Railway';
import type { Vehicle, VehicleSpec } from '../rolling/Vehicle';
import type { PointsId, SegmentId, Track } from '../track/Track';
import { InternalRakes, type InternalRailwaySpec, type InternalRoad, type Rake } from './InternalPilot';

/**
 * A large works's own railway with the player on its engine: the works's men
 * go by where its rakes stand. One stood on the road it's for is emptied;
 * one put back on its own road and uncoupled has a brake pinned down and is
 * filled again. They stop while it's being moved. By the staithe outside
 * the engine's shed, she's coaled. (Her water she takes at the column.)
 */

/** A rake's stood this long before they start on it, s. */
const SETTLE = 5;
/** Coal off the staithe, kg/s. */
const COALING = 2;

/** All of a road's track, from its buffers back to its points. */
export function trackOf(track: Track, road: InternalRoad): SegmentId[] {
  const { stand } = road;
  const called = track.segment(stand.seg).name;
  const out: SegmentId[] = [];
  let its = true;
  track.walk(stand.seg, stand.s, (-stand.dir) as 1 | -1, 600, ({ seg }) => {
    its &&= track.segment(seg).name === called;
    if (its && !out.includes(seg)) out.push(seg);
  });
  return out;
}

export class InternalShift {
  readonly rakes: Rake[];
  private readonly stock: InternalRakes;
  private readonly stood: number[];
  private readonly track: Map<string, SegmentId[]>;

  constructor(
    readonly railway: Railway,
    readonly spec: InternalRailwaySpec,
    wagon: VehicleSpec,
    /** The player's engine, stood on the engine road. */
    readonly engine: Vehicle,
  ) {
    this.stock = new InternalRakes(railway, spec, wagon);
    this.rakes = this.stock.rakes;
    this.stood = this.rakes.map(() => 0);
    this.track = new Map(spec.roads.map((r) => [r.name, trackOf(railway.track, r)]));
    for (const [id, s] of this.road(spec.engineRoad).points) railway.track.setPoints(id, s);
  }

  private road(name: string) {
    return this.spec.roads.find((r) => r.name === name)!;
  }

  /** Everything of the works's own here: the engine and its wagons. */
  owns(v: Vehicle): boolean {
    return v === this.engine || this.rakes.some((r) => r.vehicles.includes(v));
  }

  update(dt: number): void {
    this.rakes.forEach((r, i) => {
      const on = (road: string) => r.vehicles.every((v) => this.track.get(road)!.includes(v.position.seg));
      const still = r.vehicles.every((v) => Math.abs(v.velocity) < 0.02);
      this.stood[i] = still ? this.stood[i]! + dt : 0;
      // A ladle that's over is always brought up again, whatever else goes on.
      if (r.tipping > 0) return this.stock.handle(r, dt);
      r.working = null;
      if (this.stood[i]! < SETTLE) return;
      if (on(r.spec.to) && r.vehicles.some((v) => v.load > 0)) r.working = 'emptying';
      else if (on(r.spec.home) && r.vehicles.some((v) => v.load < v.spec.capacity) && !this.railway.coupledSet(this.engine).some((v) => r.vehicles.includes(v))) {
        r.vehicles[0]!.handBrakeOn = true;
        r.working = 'filling';
      }
      this.stock.handle(r, dt);
    });
    const { engine } = this;
    const { coal } = this.spec;
    if (!coal || Math.abs(engine.velocity) >= 0.02) return;
    const p = this.railway.bodyPose(engine);
    if (Math.hypot(p.x - coal.x, p.z - coal.z) < coal.reach) {
      const e = engine.engine!;
      e.bunkerCoal = Math.min(e.spec.bunkerCapacity, e.bunkerCoal + COALING * dt);
    }
  }
}

/** The hand points of a works's own railway, in order along it. */
export function internalPoints(spec: InternalRailwaySpec): PointsId[] {
  const number = (id: PointsId) => Number(/\d+$/.exec(id)![0]);
  return [...new Set(spec.roads.flatMap((r) => r.points.map(([id]) => id)))].sort((a, b) => number(a) - number(b));
}
