import { GRAVITY } from '../units';
import type { Pose } from '../track/geometry';
import type { Direction, PointsId, PointsSetting, SegmentId, Track, TrackPosition } from '../track/Track';
import { Vehicle, type VehicleEnd, type VehicleSpec } from './Vehicle';
import type { SteamEvent } from '../steam/SteamLocomotive';
import { adhesion, crankEffortFactor, KINETIC_FRACTION, type RailCondition } from './adhesion';

/** Sand used while the sanders are on, kg/s. */
const SAND_FLOW = 0.5;
/** Time constants of the vacuum brake along a short train: quick to apply, slower to blow off, s. */
const VACUUM = { apply: 1.5, release: 4 };

/**
 * Longitudinal dynamics of everything on the track.
 *
 * Every vehicle is a single mass moving along the track in one dimension.
 * Vehicles interact only with their immediate neighbours, found by looking
 * along the track from each end, through buffers (which push) and, where
 * coupled, couplings (which pull once their slack is taken up). Because
 * neighbours are found along the track rather than by train membership,
 * separate cuts of wagons buffer up and couple exactly like coupled ones.
 *
 * Integration is semi-implicit Euler at a fixed internal step, small enough
 * for the stiff buffer and coupling springs.
 */

export const SUBSTEP = 1 / 240; // s

/** Buffers: a soft spring over the stroke, then solid. */
const BUFFER = { stroke: 0.1, stiffness: 1.0e6, solidStiffness: 2.0e7, damping: 5.0e4 };
/** Three-link and screw couplings once taut. */
const COUPLING = { stiffness: 5.0e6, damping: 5.0e4, breakingForce: 450_000 };
/** A fixed buffer stop at the end of the line. */
const BUFFER_STOP = { stiffness: 2.0e6, damping: 1.0e5 };

/** Below this speed a vehicle counts as stationary for brakes and friction. */
const STOP_SPEED = 1e-3; // m/s
/** Closing speed above which buffering up or a snatch is reported. */
const IMPACT_REPORT_SPEED = 0.3; // m/s
/** How far apart buffer faces may be for a shunter to drop a coupling on. */
const COUPLING_REACH = 0.05; // m beyond the coupling's slack

export interface Coupling {
  a: Vehicle;
  aEnd: VehicleEnd;
  b: Vehicle;
  bEnd: VehicleEnd;
  slack: number;
}

/**
 * Two neighbouring vehicles (or a vehicle and a buffer stop), as seen from
 * vehicle a looking out of its aEnd.
 */
export interface Link {
  a: Vehicle;
  aEnd: VehicleEnd;
  /** null for a buffer stop. */
  b: Vehicle | null;
  bEnd: VehicleEnd | null;
  /** Distance between buffer faces; negative when the buffers are compressed. */
  gap: number;
  /** Rate the gap is opening, m/s. */
  gapRate: number;
  coupling: Coupling | null;
  /** Compressive force, N; negative when a coupling is in tension. */
  force: number;
}

/**
 * A vehicle as it was last worked out. Nearly every wagon on the railway
 * stands still with nothing moving near it: what's on either side of it and
 * the forces on it are just as they were, so they're not worked out again
 * till it's disturbed.
 */
interface Kept {
  v: Vehicle;
  index: number;
  /** Where it was put by the railway itself; anywhere else, and somebody's moved it. */
  position: TrackPosition;
  velocity: number;
  /** Moved, the last step. */
  moved: boolean;
  front: Found | null;
  rear: Found | null;
  /** Something's moving near it. */
  stirred: boolean;
  /** Stood still last step, with the brakes and the load as they are here. */
  settled: boolean;
  handBrakeOn: boolean;
  trainBrake: number;
  load: number;
  rail: RailCondition;
  /** Nothing to work out for it this step. */
  rest: boolean;
  force: number;
  /** When the wind on it was last looked at, and what there was along it, towards its front, and across it, m/s. */
  feltAt: number;
  along: number;
  across: number;
}

/** The wind's drag on an engine and on what it draws, N per (m/s)²; a side wind's by the flanges, for each metre of length; and how often it's looked at, s. */
const WIND = { engine: 3.5, vehicle: 1, flanges: 0.11, every: 1 };

/** A link, with the two it's between, and whether it's just been looked at afresh. */
interface Found {
  link: Link;
  a: Kept;
  b: Kept | null;
  fresh: boolean;
}

const NONE: Coupling[] = [];
const NOBODY: readonly Vehicle[] = [];

/** A vehicle's end as a number, below `KEYS`, so two can be put together in one. */
const endKey = (v: Vehicle, end: VehicleEnd): number => v.id * 2 + (end === 'front' ? 1 : 0);
const KEYS = 2 ** 26;

export type RailwayEvent =
  | { type: 'buffer-impact'; a: Vehicle; b: Vehicle | null; speed: number }
  | { type: 'coupling-snatch'; a: Vehicle; b: Vehicle; speed: number }
  | { type: 'coupling-broken'; a: Vehicle; b: Vehicle }
  | { type: 'points-run-through'; points: PointsId; vehicle: Vehicle }
  | { type: 'engine'; vehicle: Vehicle; event: SteamEvent }
  | { type: 'wheelslip'; vehicle: Vehicle; slipping: boolean }
  | { type: 'skid'; vehicle: Vehicle; skidding: boolean };

export type ThrowResult = { ok: true; setting: PointsSetting } | { ok: false; reason: string };

/** Sign of travel along the segment's s axis for a look out of the given end. */
const endSign = (end: VehicleEnd): Direction => (end === 'front' ? 1 : -1);

export class Railway {
  readonly vehicles: Vehicle[] = [];
  readonly couplings: Coupling[] = [];
  /** State of the rail everywhere, but where the leaves lie. */
  railCondition: RailCondition = 'dry';
  /** Where fallen leaves lie on the rails, in autumn. */
  leavesOn: ((at: TrackPosition) => boolean) | null = null;
  /** The wind felt at a place, m/s, x east and z south; none, and it's still air. */
  windAt: ((x: number, y: number, z: number) => { x: number; z: number }) | null = null;
  /** Neighbour links from the last step, for display and debugging. */
  links: Link[] = [];
  private pendingEvents: RailwayEvent[] = [];
  private accumulator = 0;
  private time = 0;
  private bySegment = new Map<SegmentId, Vehicle[]>();
  /** One's run on to another segment since they were listed. */
  private crossed = false;
  /** The segment each vehicle's listed under, in `bySegment`. */
  private listed: SegmentId[] = [];
  private maxHalfLength = 0;
  private kept: Kept[] = [];
  private keptOf = new Map<Vehicle, Kept>();
  private found: Found[] = [];
  /** Couplings made and unmade, and as they were when last looked up. */
  private couplingChanges = 0;
  private couplingsOf = new Map<Vehicle, Coupling[]>();
  private looked = { couplings: -1, count: -1, points: -1, links: -1 };
  /** Stretches of line with something moving near, by segment: good while `stirring` matches. */
  private stirring = 0;
  private readonly stirredAt: number[] = [];
  private readonly stirredFrom: number[] = [];
  private readonly stirredTo: number[] = [];
  /** Previous gaps by link key, to detect the moment of impact. */
  private previousGaps = new Map<number, number>();

  constructor(readonly track: Track) {}

  get elapsed(): number {
    return this.time;
  }

  // ---- Stock -------------------------------------------------------------

  addVehicle(spec: VehicleSpec, position: TrackPosition, label?: string): Vehicle {
    const v = new Vehicle(spec, position, label);
    this.vehicles.push(v);
    this.maxHalfLength = Math.max(this.maxHalfLength, v.halfLength);
    this.index();
    return v;
  }

  /**
   * Place a rake of vehicles nose to tail, starting with its first vehicle's
   * rear buffers at `rearOf` and extending in the direction `rearOf` faces.
   * Vehicles all face the same way; adjacent ones are coupled if asked,
   * standing with half their slack taken up.
   */
  placeRake(rearOf: TrackPosition, specs: Array<VehicleSpec | [VehicleSpec, string]>, couple = true): Vehicle[] {
    const placed: Vehicle[] = [];
    let cursor = rearOf;
    for (const item of specs) {
      const [spec, label] = Array.isArray(item) ? item : [item, undefined];
      const prev = placed[placed.length - 1];
      const spacing = prev ? Math.max(prev.spec.couplingSlack, spec.couplingSlack) / 2 : 0;
      const centre = this.track.move(cursor, spacing + spec.lengthOverBuffers / 2);
      if (centre.blocked) throw new Error('Rake runs off the end of the line');
      const v = this.addVehicle(spec, centre.position, label);
      if (prev && couple) this.addCoupling(prev, 'front', v, 'rear');
      placed.push(v);
      cursor = this.track.move(centre.position, spec.lengthOverBuffers / 2).position;
    }
    return placed;
  }

  /**
   * Move vehicles straight to a place, as `placeRake` lays new ones: rear
   * first from `rearOf`, each facing the way it's laid, stood still. Their
   * couplings stay as they are. A last resort, when working them there has
   * gone wrong: nobody should see it.
   */
  teleport(rearFirst: Vehicle[], rearOf: TrackPosition): void {
    let cursor = rearOf;
    let prev: Vehicle | undefined;
    for (const v of rearFirst) {
      const spacing = prev ? Math.max(prev.spec.couplingSlack, v.spec.couplingSlack) / 2 : 0;
      const centre = this.track.move(cursor, spacing + v.halfLength);
      if (centre.blocked) throw new Error('Vehicles run off the end of the line');
      v.position = { ...centre.position };
      v.velocity = 0;
      v.teleports++;
      if (prev) this.joinFacing(prev, v);
      prev = v;
      cursor = this.track.move(centre.position, v.halfLength).position;
    }
    this.forgetGaps(rearFirst);
    this.index();
  }

  /** Two coupled and now laid facing the same way, the first behind: still coupled, by the ends that have come together. */
  private joinFacing(behind: Vehicle, ahead: Vehicle): void {
    const i = this.couplings.findIndex((c) => (c.a === behind && c.b === ahead) || (c.a === ahead && c.b === behind));
    const c = this.couplings[i];
    if (!c || (c.aEnd === (c.a === behind ? 'front' : 'rear') && c.bEnd === (c.b === behind ? 'front' : 'rear'))) return;
    this.couplings[i] = { a: behind, aEnd: 'front', b: ahead, bEnd: 'rear', slack: c.slack };
    this.couplingChanges++;
  }

  /** The length vehicles take laid end to end by `teleport`, m. */
  layLength(vehicles: Vehicle[]): number {
    return vehicles.reduce((sum, v, i) => sum + 2 * v.halfLength + (i ? Math.max(vehicles[i - 1]!.spec.couplingSlack, v.spec.couplingSlack) / 2 : 0), 0);
  }

  /** Whether the line from `rearOf`, the way it faces, is free of vehicles (but `ignoring`) for `length` m, and doesn't end first. */
  clearFor(rearOf: TrackPosition, length: number, ignoring: Set<Vehicle> = new Set()): boolean {
    let clear = true;
    const walked = this.track.walk(rearOf.seg, rearOf.s, rearOf.dir, length, (span) => {
      const lo = Math.min(span.from, span.to);
      const hi = Math.max(span.from, span.to);
      for (const v of this.vehicles) {
        if (ignoring.has(v) || v.position.seg !== span.seg) continue;
        if (v.position.s + v.halfLength >= lo && v.position.s - v.halfLength <= hi) clear = false;
      }
      return !clear;
    });
    return clear && walked.endOfLine === null;
  }

  /** Take vehicles off the railway, uncoupling them from anything they're coupled to. */
  removeVehicles(gone: Vehicle[]): void {
    const set = new Set(gone);
    for (let i = this.vehicles.length - 1; i >= 0; i--) if (set.has(this.vehicles[i]!)) this.vehicles.splice(i, 1);
    this.couplingChanges++;
    for (let i = this.couplings.length - 1; i >= 0; i--) {
      const c = this.couplings[i]!;
      if (set.has(c.a) || set.has(c.b)) this.couplings.splice(i, 1);
    }
    this.forgetGaps(gone);
    this.maxHalfLength = Math.max(0, ...this.vehicles.map((v) => v.halfLength));
    this.index();
  }

  // ---- Couplings ---------------------------------------------------------

  couplingAt(v: Vehicle, end: VehicleEnd): Coupling | undefined {
    return this.couplingsAt(v).find((c) => (c.a === v && c.aEnd === end) || (c.b === v && c.bEnd === end));
  }

  /** A vehicle's couplings, in the order they were made. */
  private couplingsAt(v: Vehicle): Coupling[] {
    if (this.looked.couplings !== this.couplingChanges || this.looked.count !== this.couplings.length) {
      this.looked.couplings = this.couplingChanges;
      this.looked.count = this.couplings.length;
      this.couplingsOf = new Map();
      for (const c of this.couplings) {
        for (const x of [c.a, c.b]) {
          const list = this.couplingsOf.get(x);
          if (list) list.push(c);
          else this.couplingsOf.set(x, [c]);
        }
      }
    }
    return this.couplingsOf.get(v) ?? NONE;
  }

  /**
   * The nearest vehicle or buffer stop beyond a vehicle's end, looking up
   * to `lookAhead` metres beyond its buffers.
   */
  neighbourAt(v: Vehicle, end: VehicleEnd, lookAhead = 100): Link | undefined {
    this.indexIfMoved();
    return this.findLink(v, end, v.halfLength + lookAhead + this.maxHalfLength) ?? undefined;
  }

  /**
   * The next vehicle along the track from one, coupled to it or not, the
   * points as they lie: `ahead` the way `way`'s front faces, or behind. Null
   * if there's none within `lookAhead` metres.
   */
  nextAlong(v: Vehicle, way: Vehicle, ahead: boolean, lookAhead = 1500): Vehicle | null {
    const same = Math.cos(this.bodyPose(v).heading - this.bodyPose(way).heading) >= 0;
    return this.neighbourAt(v, same === ahead ? 'front' : 'rear', lookAhead)?.b ?? null;
  }

  /**
   * Couple a vehicle to whatever stands beyond the given end, as a shunter
   * with a pole would: only if the buffers are close enough to reach.
   */
  couple(v: Vehicle, end: VehicleEnd): { ok: true; coupling: Coupling } | { ok: false; reason: string } {
    if (this.couplingAt(v, end)) return { ok: false, reason: 'Already coupled' };
    const link = this.neighbourAt(v, end);
    if (!link?.b || !link.bEnd) return { ok: false, reason: 'Nothing there to couple to' };
    const slack = Math.max(v.spec.couplingSlack, link.b.spec.couplingSlack);
    if (link.gap > slack + COUPLING_REACH) {
      return { ok: false, reason: `Too far apart (${link.gap.toFixed(2)} m)` };
    }
    return { ok: true, coupling: this.addCoupling(v, end, link.b, link.bEnd) };
  }

  /**
   * Couple a vehicle at the end asked for or, if there's nothing within
   * reach there, at the other: whichever has something up against it.
   * If neither has, the reason is for the end that's nearest to it.
   */
  coupleEitherEnd(v: Vehicle, end: VehicleEnd): { ok: true; coupling: Coupling; end: VehicleEnd } | { ok: false; reason: string } {
    const other: VehicleEnd = end === 'front' ? 'rear' : 'front';
    const first = this.couple(v, end);
    if (first.ok) return { ...first, end };
    const coupled = this.couplingAt(v, other) !== undefined;
    if (!coupled) {
      const second = this.couple(v, other);
      if (second.ok) return { ...second, end: other };
    }
    const gaps = ([end, other] as const).flatMap((e) => {
      const link = this.couplingAt(v, e) ? undefined : this.neighbourAt(v, e);
      return link?.b ? [{ e, gap: link.gap }] : [];
    });
    const nearest = gaps.sort((a, b) => a.gap - b.gap)[0];
    const also = coupled ? `; its ${other} is coupled already` : '';
    if (!nearest) return { ok: false, reason: `nothing at the ${end} of ${v.label} to couple to${also}` };
    return { ok: false, reason: `${nearest.gap.toFixed(1)} m too far from the next vehicle at the ${nearest.e} of ${v.label}${also}` };
  }

  uncouple(v: Vehicle, end: VehicleEnd): boolean {
    const c = this.couplingAt(v, end);
    if (!c) return false;
    this.unmake(c);
    return true;
  }

  private addCoupling(a: Vehicle, aEnd: VehicleEnd, b: Vehicle, bEnd: VehicleEnd): Coupling {
    const c: Coupling = { a, aEnd, b, bEnd, slack: Math.max(a.spec.couplingSlack, b.spec.couplingSlack) };
    this.couplings.push(c);
    this.couplingChanges++;
    return c;
  }

  private unmake(c: Coupling): void {
    this.couplings.splice(this.couplings.indexOf(c), 1);
    this.couplingChanges++;
  }

  /** All vehicles connected to this one by couplings, in no particular order. */
  coupledSet(v: Vehicle): Vehicle[] {
    const seen = new Set<Vehicle>([v]);
    const queue = [v];
    while (queue.length) {
      const x = queue.pop()!;
      for (const c of this.couplingsAt(x)) {
        const other = c.a === x ? c.b : c.a;
        if (!seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
    return [...seen];
  }

  // ---- Points ------------------------------------------------------------

  /** Points are locked while any vehicle stands on either leg. */
  pointsOccupied(id: PointsId): boolean {
    const p = this.track.points(id);
    const legs = new Set([p.normal.seg, p.reverse.seg]);
    return this.vehicles.some((v) => this.occupiedSegments(v).some((s) => legs.has(s)));
  }

  throwPoints(id: PointsId): ThrowResult {
    if (this.pointsOccupied(id)) return { ok: false, reason: `${id} is occupied` };
    return { ok: true, setting: this.track.togglePoints(id) };
  }

  /** Segments any part of the vehicle stands on, buffer to buffer. */
  occupiedSegments(v: Vehicle): SegmentId[] {
    const segs = new Set<SegmentId>();
    for (const end of ['front', 'rear'] as const) {
      const travel = (v.position.dir * endSign(end)) as Direction;
      this.track.walk(v.position.seg, v.position.s, travel, v.halfLength, (span) => {
        segs.add(span.seg);
      });
    }
    return [...segs];
  }

  // ---- Geometry for rendering --------------------------------------------

  axlePositions(v: Vehicle): TrackPosition[] {
    return v.spec.axleOffsets.map((o) => this.track.move(v.position, o).position);
  }

  /**
   * Pose of the body: centred and aligned on the chord through the outer
   * axles, as a rigid vehicle sits on a curve.
   */
  bodyPose(v: Vehicle): Pose {
    const offsets = v.spec.axleOffsets;
    const axles = this.axlePositions(v);
    const first = this.track.poseAt(axles[0]!);
    const last = this.track.poseAt(axles[axles.length - 1]!);
    const heading = Math.atan2(first.z - last.z, first.x - last.x);
    const mid = (offsets[0]! + offsets[offsets.length - 1]!) / 2;
    return {
      x: (first.x + last.x) / 2 - Math.cos(heading) * mid,
      y: (first.y + last.y) / 2,
      z: (first.z + last.z) / 2 - Math.sin(heading) * mid,
      heading,
    };
  }

  // ---- Simulation --------------------------------------------------------

  /** Advance by dt seconds of real time, in fixed substeps. */
  step(dt: number): void {
    this.updateTrainBrakes(dt);
    this.accumulator += dt;
    while (this.accumulator >= SUBSTEP) {
      this.substep(SUBSTEP);
      this.accumulator -= SUBSTEP;
    }
  }

  /**
   * The automatic vacuum brake. Coupled fitted vehicles share a train pipe;
   * an engine's ejector holds the vacuum and its driver's brake valve lets
   * air in to apply the brakes all along the pipe. A fitted run with no
   * engine has its brakes released, as a shunter leaves them.
   */
  private updateTrainBrakes(dt: number): void {
    const fitted = (v: Vehicle) => v.engine !== null || v.spec.vacuumBrakeForce !== undefined;
    const seen = new Set<Vehicle>();
    for (const v of this.vehicles) {
      if (seen.has(v) || !fitted(v)) continue;
      const run = [v];
      seen.add(v);
      for (let i = 0; i < run.length; i++) {
        const x = run[i]!;
        for (const c of this.couplingsAt(x)) {
          const other = c.a === x ? c.b : c.a;
          if (!seen.has(other) && fitted(other)) {
            seen.add(other);
            run.push(other);
          }
        }
      }
      const demand = run.reduce((d, x) => Math.max(d, x.controls?.brake ?? 0), 0);
      for (const x of run) {
        const tau = demand > x.trainBrake ? VACUUM.apply : VACUUM.release;
        x.trainBrake += (demand - x.trainBrake) * Math.min(1, dt / tau);
      }
    }
  }

  /** Events since the last call, oldest first. */
  drainEvents(): RailwayEvent[] {
    const e = this.pendingEvents;
    this.pendingEvents = [];
    return e;
  }

  private substep(h: number): void {
    this.time += h;
    this.lookAround();

    // Forces along each vehicle's own facing direction.
    for (const k of this.kept) {
      const { v } = k;
      k.rest = k.settled && !k.stirred && !v.engine && v.handBrakeOn === k.handBrakeOn && v.trainBrake === k.trainBrake && v.load === k.load && this.railCondition === k.rail;
      if (!k.rest) k.force = this.tractionForce(v, h) + this.gradeForce(v) + this.windForce(k);
    }

    for (const f of this.found) {
      const { link } = f;
      if (f.fresh) link.force = this.linkForce(link);
      f.a.force += -endSign(link.aEnd) * link.force;
      // b is pushed out of its bEnd, i.e. away from a.
      if (f.b && link.bEnd) f.b.force -= endSign(link.bEnd) * link.force;
      if (f.fresh) this.reportImpacts(link);
      f.fresh = false;
    }

    for (const k of this.kept) {
      if (k.rest) continue;
      const { v } = k;
      this.integrate(v, k.force, h);
      k.moved = v.position !== k.position;
      k.position = v.position;
      k.settled = !k.moved && v.velocity === 0;
      k.handBrakeOn = v.handBrakeOn;
      k.trainBrake = v.trainBrake;
      k.load = v.load;
      k.rail = this.railCondition;
    }
  }

  /**
   * What's on either side of every vehicle: looked at afresh only for those
   * with something moving near them, unless points have been thrown,
   * couplings made or parted, or vehicles put somewhere since.
   */
  private lookAround(): void {
    const { vehicles, looked, track } = this;
    let all = looked.links !== this.couplingChanges || looked.points !== track.changes || this.kept.length !== vehicles.length;
    let moving = false;
    for (let i = 0; i < vehicles.length && !all; i++) {
      const k = this.kept[i]!;
      const v = vehicles[i]!;
      if (k.v !== v || k.position !== v.position) all = true;
      k.stirred = k.moved || v.velocity !== 0 || v.velocity !== k.velocity;
      if (k.stirred) moving = true;
    }
    if (!all && !moving) return;

    if (all) {
      looked.links = this.couplingChanges;
      looked.points = track.changes;
      this.kept = vehicles.map((v, index) => ({
        v,
        index,
        position: v.position,
        velocity: v.velocity,
        moved: false,
        front: null,
        rear: null,
        stirred: true,
        settled: false,
        handBrakeOn: v.handBrakeOn,
        trainBrake: v.trainBrake,
        load: v.load,
        rail: this.railCondition,
        rest: false,
        force: 0,
        feltAt: -Infinity,
        along: 0,
        across: 0,
      }));
      this.index();
    } else {
      this.indexIfMoved();
      // As far as any of them could see a moving one, and what it may have moved since they looked.
      const range = 2 * this.maxHalfLength + 3;
      this.stirring++;
      for (const k of this.kept) if (k.stirred) track.around(k.v.position.seg, k.v.position.s, range, this.stir);
      for (const k of this.kept) {
        const { seg, s } = k.v.position;
        if (this.stirredAt[seg] === this.stirring && s >= this.stirredFrom[seg]! && s <= this.stirredTo[seg]!) k.stirred = true;
      }
    }

    const of = all ? new Map(this.kept.map((k) => [k.v, k])) : this.keptOf;
    this.keptOf = of;
    const look = (k: Kept, end: VehicleEnd): Found | null => {
      const link = this.findLink(k.v, end);
      return link && { link, a: k, b: link.b && of.get(link.b)!, fresh: true };
    };
    for (const k of this.kept) {
      k.velocity = k.v.velocity;
      k.moved = false;
      if (!k.stirred) continue;
      k.front = look(k, 'front');
      k.rear = look(k, 'rear');
    }
    // Each once, as seen by the first of the two.
    this.found = [];
    for (const k of this.kept) {
      for (const f of [k.front, k.rear]) {
        if (!f) continue;
        const { b, link } = f;
        const back = b && b.index < k.index ? b[link.bEnd!] : null;
        if (back && back.b === k && back.link.bEnd === link.aEnd) continue;
        this.found.push(f);
      }
    }
    this.links = this.found.map((f) => f.link);

    // A coupling whose vehicles are no longer neighbours has parted.
    const joined = new Set(this.links.map((l) => l.coupling));
    for (const c of [...this.couplings]) {
      if (joined.has(c)) continue;
      this.unmake(c);
      this.pendingEvents.push({ type: 'coupling-broken', a: c.a, b: c.b });
    }
  }

  private readonly stir = (seg: SegmentId, lo: number, hi: number): void => {
    if (this.stirredAt[seg] === this.stirring) {
      if (lo < this.stirredFrom[seg]!) this.stirredFrom[seg] = lo;
      if (hi > this.stirredTo[seg]!) this.stirredTo[seg] = hi;
      return;
    }
    this.stirredAt[seg] = this.stirring;
    this.stirredFrom[seg] = lo;
    this.stirredTo[seg] = hi;
  };

  /**
   * Run the engine's fire, boiler and cylinders, then the contact between
   * driving wheels and rail. Returns the force the rail actually gives the
   * engine, which is less than the cylinders' effort while slipping.
   */
  private tractionForce(v: Vehicle, h: number): number {
    const engine = v.engine;
    const c = v.controls;
    if (!engine || !c) return 0;
    v.autoFireman?.step(engine, h, c.regulator);
    v.autoCocks?.step(engine, h, v.wheelSpeed);
    // The cylinders use steam at the rate the wheels turn, slipping or not.
    engine.step(h, v.slipping ? v.wheelSpeed : v.velocity, c.regulator, c.reverser, c.whistle);
    for (const event of engine.drainEvents()) this.pendingEvents.push({ type: 'engine', vehicle: v, event });

    // Sand runs while the sanders are on and there is sand left.
    const sanded = v.sanding && v.sand > 0;
    if (sanded) v.sand = Math.max(0, v.sand - SAND_FLOW * h);

    const traction = v.spec.traction!;
    const load = engine.spec.adhesiveMass * GRAVITY;
    const grip = adhesion(v.velocity, this.railUnder(v), sanded) * load;
    const sliding = grip * KINETIC_FRACTION;
    const wheelAngle = v.wheelTravel / (v.spec.wheelDiameter / 2);
    const effort = engine.tractiveForce * crankEffortFactor(wheelAngle);
    // The wheels' own inertia (and the motion's), as an equivalent mass at the tread.
    const wheelMass = v.mass * v.spec.rotationalMassFactor;

    if (!v.slipping) {
      if (Math.abs(effort) <= grip) {
        v.wheelSpeed = v.velocity;
        return effort;
      }
      v.slipping = true;
      v.wheelSpeed = v.velocity;
      this.pendingEvents.push({ type: 'wheelslip', vehicle: v, slipping: true });
    }

    // Slipping: the wheels spin up on their own, the rail giving only sliding friction.
    const relative = v.wheelSpeed - v.velocity;
    const direction = relative !== 0 ? Math.sign(relative) : Math.sign(effort);
    const railForce = sliding * direction;
    // The steam brake acts on the spinning wheels, not the rail.
    const brake = traction.brakeForce * c.brake * direction;
    v.wheelSpeed += ((effort - railForce - brake) / wheelMass) * h;
    v.wheelTravel += v.wheelSpeed * h;

    const after = v.wheelSpeed - v.velocity;
    if ((Math.sign(after) !== direction || Math.abs(after) < 0.02) && Math.abs(effort) <= grip) {
      // Speeds matched and the effort is within what the rail will take: grip again.
      v.slipping = false;
      v.wheelSpeed = v.velocity;
      this.pendingEvents.push({ type: 'wheelslip', vehicle: v, slipping: false });
    }
    return railForce;
  }

  /** The rail under a vehicle: the leaves make a dry or a damp one worse, and rain, frost and snow are the same all over. */
  railUnder(v: Vehicle): RailCondition {
    const all = this.railCondition;
    return this.leavesOn && (all === 'dry' || all === 'damp') && this.leavesOn(v.position) ? 'leaves' : all;
  }

  /**
   * What the wind adds to the still air's resistance on a moving vehicle,
   * positive towards its front: a head wind holds it back, a side wind
   * presses its flanges to the rail, and a following one helps a little.
   */
  private windForce(k: Kept): number {
    const { v } = k;
    if (!this.windAt || Math.abs(v.velocity) < 0.3) return 0;
    if (this.time >= k.feltAt + WIND.every) {
      k.feltAt = this.time;
      const p = this.bodyPose(v);
      const w = this.windAt(p.x, p.y, p.z);
      k.along = w.x * Math.cos(p.heading) + w.z * Math.sin(p.heading);
      k.across = w.z * Math.cos(p.heading) - w.x * Math.sin(p.heading);
    }
    const u = v.velocity;
    const through = u - k.along;
    const drag = (v.engine ? WIND.engine : WIND.vehicle) * (through * Math.abs(through) - u * Math.abs(u));
    const held = Math.sign(u) * drag + WIND.flanges * v.halfLength * 2 * k.across * k.across;
    // It never drives a vehicle along: only eases it.
    return -Math.sign(u) * Math.max(held, -0.6 * v.spec.rollingResistance * v.mass * GRAVITY);
  }

  /** Gravity along the track, positive towards the vehicle's front. */
  private gradeForce(v: Vehicle): number {
    const grade = this.track.segment(v.position.seg).geometry.grade * v.position.dir;
    return -v.mass * GRAVITY * grade;
  }

  /**
   * Friction and brakes: forces that only ever resist motion. Brakes can do
   * no more than the rail allows: applied harder on a bad rail they lock the
   * wheels, which then slide at the lower sliding friction.
   */
  private resistingForce(v: Vehicle): number {
    const rolling = v.spec.rollingResistance * v.mass * GRAVITY;
    let brake = v.handBrakeOn ? v.spec.handBrakeForce : 0;
    // A slipping engine's steam brake is working on its spinning wheels instead.
    if (v.spec.traction && v.controls && !v.slipping) brake += v.spec.traction.brakeForce * v.controls.brake;
    if (v.spec.vacuumBrakeForce) brake += v.spec.vacuumBrakeForce * v.trainBrake;
    if (brake <= 0) {
      this.setSkidding(v, false);
      return rolling;
    }

    const load = v.mass * GRAVITY;
    const grip = adhesion(v.velocity, this.railUnder(v), v.sanding && v.sand > 0) * load;
    const sliding = grip * KINETIC_FRACTION;
    const moving = Math.abs(v.velocity) >= STOP_SPEED;
    if (!moving) {
      // Standing, the brakes hold up to the rail's grip.
      this.setSkidding(v, false);
      return rolling + Math.min(brake, grip);
    }
    if (v.skidding ? brake >= sliding : brake > grip) {
      this.setSkidding(v, true);
      return rolling + sliding;
    }
    this.setSkidding(v, false);
    return rolling + brake;
  }

  private setSkidding(v: Vehicle, skidding: boolean): void {
    if (v.skidding === skidding) return;
    v.skidding = skidding;
    this.pendingEvents.push({ type: 'skid', vehicle: v, skidding });
  }

  private integrate(v: Vehicle, drive: number, h: number): void {
    const resist = this.resistingForce(v);
    const m = v.effectiveMass;

    if (Math.abs(v.velocity) < STOP_SPEED) {
      // Stationary: brakes and friction hold unless overcome.
      if (Math.abs(drive) <= resist) {
        v.velocity = 0;
        return;
      }
      v.velocity += ((drive - Math.sign(drive) * resist) / m) * h;
    } else {
      const before = v.velocity;
      v.velocity += ((drive - Math.sign(before) * resist) / m) * h;
      // Resistance can stop a vehicle but never reverse it.
      if (Math.sign(v.velocity) !== Math.sign(before) && Math.abs(drive) <= resist) v.velocity = 0;
    }

    const r = this.track.move(v.position, v.velocity * h);
    if (r.position.seg !== v.position.seg) this.crossed = true;
    v.position = r.position;
    v.odometer += r.moved;
    // Wheels turn with the motion, unless locked in a skid or spinning in a slip.
    if (!v.skidding && !v.slipping) v.wheelTravel += r.moved;
    if (r.blocked) v.velocity = 0;
    if (!v.slipping) v.wheelSpeed = v.skidding ? 0 : v.velocity;
    for (const e of r.events) {
      if (e.type === 'points-run-through') {
        // The flanges force the blades over: the points now lie for this leg.
        this.track.setPoints(e.points, e.leg);
        this.pendingEvents.push({ type: 'points-run-through', points: e.points, vehicle: v });
      }
    }
  }

  private linkForce(link: Link): number {
    const { gap, gapRate } = link;
    if (!link.b) {
      if (gap >= 0) return 0;
      return Math.max(0, BUFFER_STOP.stiffness * -gap - BUFFER_STOP.damping * gapRate);
    }
    if (gap < 0) {
      const squeeze = -gap;
      const spring =
        squeeze <= BUFFER.stroke
          ? BUFFER.stiffness * squeeze
          : BUFFER.stiffness * BUFFER.stroke + BUFFER.solidStiffness * (squeeze - BUFFER.stroke);
      return Math.max(0, spring - BUFFER.damping * gapRate);
    }
    const c = link.coupling;
    if (c && gap > c.slack) {
      const tension = Math.max(0, COUPLING.stiffness * (gap - c.slack) + COUPLING.damping * gapRate);
      if (tension > COUPLING.breakingForce) {
        this.unmake(c);
        this.pendingEvents.push({ type: 'coupling-broken', a: c.a, b: c.b });
        return 0;
      }
      return -tension;
    }
    return 0;
  }

  private reportImpacts(link: Link): void {
    const key = this.linkKey(link);
    const before = this.previousGaps.get(key);
    this.previousGaps.set(key, link.gap);
    if (before === undefined) return;
    const closing = -link.gapRate;
    if (before > 0 && link.gap <= 0 && closing > IMPACT_REPORT_SPEED) {
      this.pendingEvents.push({ type: 'buffer-impact', a: link.a, b: link.b, speed: closing });
    }
    const slack = link.coupling?.slack;
    if (link.b && slack !== undefined && before < slack && link.gap >= slack && link.gapRate > IMPACT_REPORT_SPEED) {
      this.pendingEvents.push({ type: 'coupling-snatch', a: link.a, b: link.b, speed: link.gapRate });
    }
  }

  // ---- Finding neighbours ------------------------------------------------

  private index(): void {
    this.crossed = false;
    this.bySegment.clear();
    this.listed.length = 0;
    for (const v of this.vehicles) {
      this.listed.push(v.position.seg);
      const list = this.bySegment.get(v.position.seg);
      if (list) list.push(v);
      else this.bySegment.set(v.position.seg, [v]);
    }
  }

  /** The vehicles whose middles are on a segment, in the order they came on the railway. */
  on(seg: SegmentId): readonly Vehicle[] {
    if (this.crossed) this.index();
    return this.bySegment.get(seg) ?? NOBODY;
  }

  /** Listed again if any vehicle's on another segment than it was. */
  private indexIfMoved(): void {
    const { vehicles, listed } = this;
    let same = listed.length === vehicles.length;
    for (let i = 0; i < vehicles.length && same; i++) same = listed[i] === vehicles[i]!.position.seg;
    if (!same) this.index();
  }

  /** Look out of one end of a vehicle for the nearest vehicle or buffer stop. */
  private findLink(v: Vehicle, end: VehicleEnd, range = v.halfLength + this.maxHalfLength + 2): Link | null {
    const travel = (v.position.dir * endSign(end)) as Direction;
    let best: { other: Vehicle; distance: number; travelAt: Direction } | null = null;

    const walk = this.track.walk(v.position.seg, v.position.s, travel, range, (span) => {
      for (const other of this.bySegment.get(span.seg) ?? []) {
        if (other === v) continue;
        const along = (other.position.s - span.from) * span.travel;
        const spanLength = Math.abs(span.to - span.from);
        if (along < 0 || along > spanLength + 1e-9) continue;
        const distance = span.startDistance + along;
        if (distance <= 1e-9) continue;
        if (!best || distance < best.distance) best = { other, distance, travelAt: span.travel };
      }
      return best !== null;
    });

    // Speed of a vehicle measured along the direction of the look.
    const outward = endSign(end) * v.velocity;

    const found = best as { other: Vehicle; distance: number; travelAt: Direction } | null;
    if (found) {
      const { other, distance, travelAt } = found;
      // The other faces away from us if its facing matches the look direction.
      const facesAway = other.position.dir === travelAt;
      const otherEnd: VehicleEnd = facesAway ? 'rear' : 'front';
      const otherOutward = (facesAway ? 1 : -1) * other.velocity;
      const coupling =
        this.couplingsAt(v).find(
          (c) =>
            (c.a === v && c.aEnd === end && c.b === other && c.bEnd === otherEnd) ||
            (c.b === v && c.bEnd === end && c.a === other && c.aEnd === otherEnd),
        ) ?? null;
      return {
        a: v,
        aEnd: end,
        b: other,
        bEnd: otherEnd,
        gap: distance - v.halfLength - other.halfLength,
        gapRate: otherOutward - outward,
        coupling,
        force: 0,
      };
    }

    if (walk.endOfLine) {
      return {
        a: v,
        aEnd: end,
        b: null,
        bEnd: null,
        gap: walk.distance - v.halfLength,
        gapRate: -outward,
        coupling: null,
        force: 0,
      };
    }
    return null;
  }

  /** The two ends that meet, as one number: the same whichever of them it's seen from. */
  private linkKey(link: Link): number {
    const x = endKey(link.a, link.aEnd);
    const y = link.b && link.bEnd ? endKey(link.b, link.bEnd) : 0;
    return Math.min(x, y) * KEYS + Math.max(x, y);
  }

  /** Vehicles gone, or put somewhere else: what was between them and their neighbours is no guide now. */
  private forgetGaps(vehicles: Vehicle[]): void {
    const ids = new Set(vehicles.map((v) => v.id));
    for (const key of [...this.previousGaps.keys()]) {
      if (ids.has(Math.floor(key / KEYS / 2)) || ids.has(Math.floor((key % KEYS) / 2))) this.previousGaps.delete(key);
    }
  }
}
