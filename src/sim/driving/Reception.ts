import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { TrackPosition } from '../track/Track';
import { beyond, easing, ShuntingHands } from './shunting';
import type { YardPilot } from './YardPilot';

/**
 * A through goods at the end of its run in a marshalling yard, once it's
 * run in over the crossover, engine first, on to the yard exit (`Refuge`):
 *
 * - on, till the whole train's on the neck, clear of the ladder;
 * - back, propelling it through the ladder on to whichever reception road
 *   is clear, till the van's up near the buffers;
 * - the guard screws his van's brake down and the fireman uncouples: the
 *   train's the yard's now, for the pilot to sort (`YardPilot.receive`);
 * - the engine runs light back on to the neck, and sets back out over the
 *   yard exit's points into the engine siding, up to whatever's there.
 *
 * The pilot's kept out of the way on a road of the fan till it's done. A
 * move not done in time (each takes a few minutes) is given up, and the
 * train and its engine put straight where they'd have ended up.
 */

type Phase = 'on' | 'road' | 'propel' | 'uncouple' | 'light' | 'siding' | 'done';

/** The train's far end stands this far inside the ladder's first points on the neck, m. */
const CLEAR_OF_LADDER = 4;
/** And this short of whatever's ahead on a road, or its buffers, m. */
const SHORT_OF = 3;
/** Room wanted on a reception road beyond the train, so it stands wholly clear of the ladder, m. */
const CLEAR_IN = 10;
/** Its top speed shunting about the yard, m/s. */
const SPEED = 3;
/** A move not done in this long, s: it's given up. */
export const RECEPTION_LIMIT = 10 * 60;

export class Reception {
  phase: Phase = 'on';
  /** Given up, and everything put straight where it should be. */
  snapped = false;
  /** The wagons and van it left on the reception road, once it has. */
  left: Vehicle[] = [];
  private time = 0;
  private readonly engine: Vehicle;
  /** The engine, and her tender if she has one. */
  private readonly light: Vehicle[];
  private readonly wagons: Vehicle[];
  private readonly hands: ShuntingHands;
  private road = -1;
  /** The toe of the ladder's first points on the neck, facing the buffers. */
  private readonly toe: TrackPosition;

  constructor(
    readonly railway: Railway,
    /** Front first: the engine leading, the van last. */
    readonly train: Vehicle[],
    readonly pilot: YardPilot,
  ) {
    this.engine = train.find((v) => v.engine)!;
    this.light = train.filter((v) => v === this.engine || v.spec.kind === 'tender');
    this.wagons = train.filter((v) => !this.light.includes(v));
    this.hands = new ShuntingHands(this.engine);
    const neck = railway.track.segment(pilot.yard.headshunt);
    const atA = railway.track.isEndOfLine({ seg: pilot.yard.headshunt, end: 'A' });
    this.toe = { seg: pilot.yard.headshunt, s: atA ? neck.length : 0, dir: atA ? -1 : 1 };
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  update(dt: number): void {
    const r = this.railway;
    const was = this.phase;
    this.engine.controls!.whistle = false;
    if ((this.time += dt) > RECEPTION_LIMIT && this.phase !== 'done') {
      this.snap();
      return;
    }
    switch (this.phase) {
      case 'on': {
        // On over the neck till the van's clear of the ladder.
        const left = this.inside(this.train);
        const room = (r.neighbourAt(this.engine, 'front', 500)?.gap ?? Infinity) - SHORT_OF;
        if (left <= 0) this.stopThen('road');
        else if (room <= 0) this.snap();
        else this.hands.drive(easing(Math.min(left, room), SPEED), dt);
        break;
      }
      case 'road': {
        // Whichever reception road has room for it: the points set by the shunter.
        this.hands.stand();
        const length = this.wagons.reduce((s, v) => s + 2 * v.halfLength + v.spec.couplingSlack, 0) + SHORT_OF + CLEAR_IN + 2 * this.engine.halfLength;
        for (let k = 0; k < this.pilot.reception && this.road < 0; k++) if (this.pilot.roomOn(this.pilot.yard.roadSegments[k]!) >= length) this.road = k;
        if (this.road < 0) this.snap();
        else if (this.pilot.routeTo(this.road)) this.phase = 'propel';
        break;
      }
      case 'propel': {
        // Back on to the road, the van leading, till it's up near the buffers or what's there.
        const van = this.train.at(-1)!;
        const gap = (r.neighbourAt(van, this.outer(van), 500)?.gap ?? Infinity) - SHORT_OF;
        if (gap <= 0) this.stopThen('uncouple');
        else this.hands.drive(-easing(gap, SPEED), dt);
        break;
      }
      case 'uncouple': {
        this.hands.stand();
        const van = this.train.at(-1)!;
        van.handBrakeOn = true;
        const tender = this.light.at(-1)!;
        for (const end of ['front', 'rear'] as const) {
          const c = r.couplingAt(tender, end);
          if (c && this.wagons.includes(c.a === tender ? c.b : c.a)) r.uncouple(tender, end);
        }
        this.left = this.wagons;
        this.phase = 'light';
        break;
      }
      case 'light': {
        // Light engine back on to the neck, clear of the ladder.
        const left = this.inside(this.light);
        if (left <= 0) this.stopThen('siding');
        else this.hands.drive(easing(left, SPEED), dt);
        break;
      }
      case 'siding': {
        const siding = this.pilot.yard.engineSiding;
        if (!siding) {
          this.phase = 'done';
          break;
        }
        const track = r.track;
        const p0 = this.pilot.yard.ladder[0]!;
        if (track.points(p0).setting !== 'reverse' || track.points(siding.points).setting !== 'reverse') {
          this.hands.stand();
          if (r.pointsOccupied(p0) || r.pointsOccupied(siding.points)) break;
          track.setPoints(p0, 'reverse');
          track.setPoints(siding.points, 'reverse');
        }
        // Back out over the exit's points and into the siding, up to whatever's there.
        const tender = this.light.at(-1)!;
        const gap = (r.neighbourAt(tender, this.outer(tender, this.light), 500)?.gap ?? Infinity) - SHORT_OF;
        const inSiding = this.light.every((v) => v.position.seg === siding.siding);
        if (gap <= 0 && inSiding) this.finish();
        else if (gap <= 0) this.snap();
        else this.hands.drive(-easing(gap, SPEED), dt);
        break;
      }
      case 'done':
        this.hands.stand();
        break;
    }
    if (this.phase !== was) this.time = 0;
  }

  /** How much further the last of these has to go on to the neck to be clear of the ladder, m. */
  private inside(vehicles: Vehicle[]): number {
    return Math.max(...vehicles.map((v) => CLEAR_OF_LADDER + v.halfLength - beyond(this.railway.track, this.toe, v.position)));
  }

  private stopThen(next: Phase): void {
    this.hands.stand();
    if (this.hands.stopped) this.phase = next;
  }

  /** Stood in the siding, the points put back. */
  private finish(): void {
    this.hands.stand();
    if (!this.hands.stopped) return;
    const track = this.railway.track;
    const siding = this.pilot.yard.engineSiding!;
    if (!this.railway.pointsOccupied(siding.points)) track.setPoints(siding.points, 'normal');
    if (!this.railway.pointsOccupied(this.pilot.yard.ladder[0]!)) track.setPoints(this.pilot.yard.ladder[0]!, 'normal');
    this.phase = 'done';
  }

  /**
   * Gives up: the wagons straight on to a reception road (or, if there's
   * none with room, the fan), the engine straight into the engine siding
   * (or, with no room, off to the shed).
   */
  private snap(): void {
    const r = this.railway;
    this.snapped = true;
    const tender = this.light.at(-1)!;
    for (const end of ['front', 'rear'] as const) {
      const c = r.couplingAt(tender, end);
      if (c && this.wagons.includes(c.a === tender ? c.b : c.a)) r.uncouple(tender, end);
    }
    if (!this.left.length) {
      const roads = this.pilot.yard.roadSegments;
      const placed = roads.some((seg, k) => k < this.pilot.reception && this.lay(this.wagons, seg)) || roads.some((seg) => this.lay(this.wagons, seg));
      if (placed) {
        this.train.at(-1)!.handBrakeOn = true;
        this.left = this.wagons;
      } else r.removeVehicles(this.wagons);
    }
    const siding = this.pilot.yard.engineSiding;
    // Laid from the buffers outwards, tender first: she stands facing out, as she'd have set back in.
    if (siding && !this.lay(this.light, siding.siding)) r.removeVehicles(this.light);
    for (const v of this.light) v.velocity = 0;
    this.hands.stand();
    this.phase = 'done';
  }

  /** Vehicles straight to the far end of a dead-end road, short of what's there, if there's room: true if they're there. */
  private lay(vehicles: Vehicle[], seg: number): boolean {
    const r = this.railway;
    const s = r.track.segment(seg);
    let free = s.length;
    for (const v of r.vehicles) if (v.position.seg === seg && !vehicles.includes(v)) free = Math.min(free, v.position.s - v.halfLength);
    const length = r.layLength(vehicles) + SHORT_OF;
    if (free < length) return false;
    r.teleport([...vehicles].reverse(), { seg, s: free - SHORT_OF, dir: -1 });
    return true;
  }

  /** A vehicle at an end of a set: its end that's away from the rest. */
  private outer(v: Vehicle, of: Vehicle[] = this.train): 'front' | 'rear' {
    const c = this.railway.couplingAt(v, 'front');
    const other = c ? (c.a === v ? c.b : c.a) : undefined;
    return other && of.includes(other) ? 'rear' : 'front';
  }
}
