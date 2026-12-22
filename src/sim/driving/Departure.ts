import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { TrackPosition } from '../track/Track';
import { beyond, easing, ShuntingHands } from './shunting';
import type { MadeUp, MakeUp, YardPilot } from './YardPilot';

/**
 * A goods made up in a marshalling yard by its pilot (`YardPilot.makeUp`),
 * and its engine, come off shed into the engine siding, getting on to it:
 *
 * - Away engine first, from the neck: the pilot leaves the train there.
 *   The engine runs tender first out of the siding, over the yard exit's
 *   points on to the neck, and on to the train; then draws it out along
 *   the exit till she's just inside the exit signal.
 * - Away the other way, over the crossover (`up`): the pilot leaves the
 *   train on a reception road. The engine runs out of the siding on to the
 *   neck, clear of the ladder; sets back on to the train and draws it out
 *   on to the neck; then sets it back out along the exit till the van's
 *   just inside the exit signal.
 *
 * Either way it then stands as a goods made up inside would (`Refuge`,
 * `start`), to whistle at its time for the road out.
 *
 * The pilot keeps still meanwhile. A move not done in time is given up,
 * and the train put straight where it would have ended up.
 */

type Phase = 'wait' | 'off' | 'road' | 'on' | 'draw' | 'set' | 'done';

/** Speed shunting about the yard, m/s. */
const SPEED = 3;
/** The train's leading end stands this far in from the exit signal, m. */
export const MADE_UP_IN = 15;
/** Clear of the ladder on the neck by this, m. */
const CLEAR_OF_LADDER = 4;
/** And this short of anything ahead, m. */
const SHORT_OF = 4;
/** A move not done in this long, s: it's given up. */
export const DEPARTURE_LIMIT = 12 * 60;

export class Departure {
  phase: Phase = 'wait';
  /** Given up, and the train put straight at the exit signal. */
  snapped = false;
  /** The pilot gave the train up, or it couldn't be put straight: it's not to be had. */
  failed = false;
  /** Once made up: the whole train, front first, the engine leading. */
  train: Vehicle[] = [];
  /** And the road of the fan each vehicle came off. */
  roadOf = new Map<Vehicle, number>();
  private time = 0;
  private readonly hands: ShuntingHands;
  /** Told to come nearer her train than she usually stops. */
  private closer = false;
  private readonly engine: Vehicle;
  private made: MadeUp | null = null;
  private readonly toe: TrackPosition;

  constructor(
    readonly railway: Railway,
    /** The engine, and her tender if she has one, as she stands in the engine siding. */
    readonly light: Vehicle[],
    readonly pilot: YardPilot,
    readonly order: MakeUp,
    /** Away over the crossover, engine at the far end: she faces the neck's buffers. Else she faces out. */
    readonly up: boolean,
    /** The yard's exit signal. */
    readonly exit: TrackPosition,
  ) {
    this.engine = light.find((v) => v.engine)!;
    this.hands = new ShuntingHands(this.engine);
    const yard = pilot.yard;
    const neck = railway.track.segment(yard.headshunt);
    const atA = railway.track.isEndOfLine({ seg: yard.headshunt, end: 'A' });
    this.toe = { seg: yard.headshunt, s: atA ? neck.length : 0, dir: atA ? -1 : 1 };
    pilot.makeUp(order, this);
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  update(dt: number): void {
    const r = this.railway;
    const track = r.track;
    const was = this.phase;
    this.engine.controls!.whistle = false;
    const yard = this.pilot.yard;
    const p0 = yard.ladder[0]!;
    const e1 = yard.engineSiding?.points;
    if (this.phase !== 'wait' && this.phase !== 'done' && (this.time += dt) > DEPARTURE_LIMIT) {
      this.snap();
      return;
    }
    switch (this.phase) {
      case 'wait': {
        this.hands.stand();
        const made = this.pilot.madeUp(this);
        if (made === 'failed') {
          this.failed = true;
          this.phase = 'done';
        } else if (made && this.pilot.claim(this, this.pilot.phase === 'home')) {
          this.made = made;
          this.roadOf = made.roadOf;
          this.phase = 'off';
        }
        break;
      }
      case 'off': {
        // Out of the siding, over the exit's points and P0 on to the neck.
        if (!this.set([[p0, 'reverse'], ...(e1 ? [[e1, 'reverse'] as [string, 'reverse']] : [])])) {
          this.hands.stand();
          break;
        }
        if (this.up) {
          // Engine first, till she's clear of the ladder on the neck, short of the pilot.
          const left = this.inside(this.light);
          const room = (r.neighbourAt(this.engine, 'front', 400)?.gap ?? Infinity) - SHORT_OF;
          if (left <= 0 || room <= 0) this.stopThen(room <= 0 && left > 0 ? null : 'road');
          else this.hands.drive(easing(Math.min(left, room), SPEED), dt);
        } else {
          // Tender first, on to the train.
          this.backOn(dt);
        }
        break;
      }
      case 'road':
        // The shunter sets the ladder for the reception road it's on.
        this.hands.stand();
        if (this.pilot.routeTo(this.order.stow ?? 0)) this.phase = 'on';
        break;
      case 'on': {
        // Back on to it.
        this.backOn(dt);
        break;
      }
      case 'draw': {
        if (this.up) {
          // Out on to the neck, till the van's clear of the ladder.
          const left = this.inside(this.train);
          const room = (r.neighbourAt(this.engine, 'front', 500)?.gap ?? Infinity) - SHORT_OF;
          if (left <= 0) this.stopThen('set');
          else if (room <= 0) this.snap();
          else this.hands.drive(easing(Math.min(left, room), SPEED), dt);
        } else {
          // Out along the exit, the siding's points put back, till she's just inside the exit signal.
          if (e1 && !this.set([[e1, 'normal']])) {
            this.hands.stand();
            break;
          }
          const left = -beyond(track, this.exit, this.frontEnd()) - MADE_UP_IN;
          if (left <= 0) this.stopThen('done');
          else this.hands.drive(easing(left, SPEED), dt);
        }
        break;
      }
      case 'set': {
        // Back out along the exit, the van leading, till it's just inside the exit signal.
        if (!this.set([[p0, 'reverse'], ...(e1 ? [[e1, 'normal'] as [string, 'normal']] : [])])) {
          this.hands.stand();
          break;
        }
        const van = this.train.at(-1)!;
        const tip = track.move(van.position, van.halfLength * (this.outer(van) === 'front' ? 1 : -1)).position;
        const left = -beyond(track, this.exit, tip) - MADE_UP_IN;
        if (left <= 0) this.stopThen('done');
        else this.hands.drive(-easing(left, SPEED), dt);
        break;
      }
      case 'done':
        this.hands.stand();
        break;
    }
    if (this.phase !== was) this.time = 0;
    if (this.phase === 'done' && was !== 'done') this.finish();
  }

  /** Not ready in time: put straight at the exit signal if it's made up, else not to be had. */
  giveUp(): void {
    if (this.phase === 'done') return;
    if (this.made) this.snap();
    else {
      this.failed = true;
      this.phase = 'done';
      this.finish();
    }
  }

  private finish(): void {
    this.pilot.release(this);
    this.pilot.forget(this);
  }

  /** Setting back: the vehicle at her back end, and that end. */
  private back(): [Vehicle, 'front' | 'rear'] {
    const tender = this.light.find((v) => v !== this.engine);
    return tender ? [tender, this.outer(tender, this.light)] : [this.engine, 'rear'];
  }

  /** The leading end of the engine, facing out. */
  private frontEnd(): TrackPosition {
    return this.railway.track.move(this.engine.position, this.engine.halfLength).position;
  }

  /** Back till she's up to her train, and coupled on. */
  private backOn(dt: number): void {
    const [tender, end] = this.back();
    const gap = this.railway.neighbourAt(tender, end, 1000)?.gap ?? Infinity;
    if (gap < (this.closer ? 0.05 : 0.3)) {
      this.hands.stand();
      if (!this.hands.stopped) return;
      if (this.coupleOn(tender, end)) this.phase = 'draw';
      // Stopped a little short for the coupling: a touch nearer.
      else this.closer = true;
    } else this.hands.drive(-easing(Math.max(0, gap - (this.closer ? 0 : 0.1)), SPEED), dt);
  }

  /** Coupled on to the train made up for it: the brakes off, and the train's hers. */
  private coupleOn(v: Vehicle, end: 'front' | 'rear'): boolean {
    const r = this.railway;
    if (!r.couplingAt(v, end) && !r.couple(v, end).ok) return false;
    const made = this.made!;
    for (const w of made.vehicles) w.handBrakeOn = false;
    this.train = [...this.lightFrontFirst(), ...made.vehicles];
    return true;
  }

  /** The engine, then her tender. */
  private lightFrontFirst(): Vehicle[] {
    return [this.engine, ...this.light.filter((v) => v !== this.engine)];
  }

  /** Points set as asked, unless one's under a vehicle: true once they are. */
  private set(settings: Array<[string, 'normal' | 'reverse']>): boolean {
    const r = this.railway;
    for (const [id, s] of settings) {
      if (r.track.points(id).setting === s) continue;
      if (r.pointsOccupied(id)) return false;
      r.track.setPoints(id, s);
    }
    return true;
  }

  /** How much further the last of these has to go on to the neck to be clear of the ladder, m. */
  private inside(vehicles: Vehicle[]): number {
    return Math.max(...vehicles.map((v) => CLEAR_OF_LADDER + v.halfLength - beyond(this.railway.track, this.toe, v.position)));
  }

  private stopThen(next: Phase | null): void {
    this.hands.stand();
    if (next && this.hands.stopped) this.phase = next;
  }

  /**
   * Gives up: if the train's made up, it and the engine straight to the exit
   * signal, coupled; if not, nothing's to be had of it.
   */
  private snap(): void {
    const r = this.railway;
    const made = this.made;
    this.hands.stand();
    if (!made) {
      this.failed = true;
      this.phase = 'done';
      this.finish();
      return;
    }
    const train = [...this.lightFrontFirst(), ...made.vehicles];
    // The road set through the points it'll be standing over, whichever way they lay for what it was at.
    const { ladder, engineSiding } = this.pilot.yard;
    const over: Array<[string, 'normal' | 'reverse']> = [[ladder[0]!, 'reverse'], ...(engineSiding ? [[engineSiding.points, 'normal'] as [string, 'normal']] : [])];
    const wrong = over.filter(([id, s]) => r.track.points(id).setting !== s);
    const legs = new Set(wrong.flatMap(([id]) => [r.track.points(id).normal.seg, r.track.points(id).reverse.seg]));
    if (!r.vehicles.some((v) => !train.includes(v) && r.occupiedSegments(v).some((g) => legs.has(g)))) for (const [id, s] of wrong) r.track.setPoints(id, s);
    const exit = this.exit;
    const inward = { ...exit, dir: (-exit.dir) as 1 | -1 };
    const length = r.layLength(train);
    // Away engine first: laid from the van outwards; else from the van inwards. Either way the van first.
    const rearOf = this.up ? { ...r.track.move(inward, MADE_UP_IN).position, dir: inward.dir } : { ...r.track.move(inward, MADE_UP_IN + length).position, dir: exit.dir };
    if (!r.clearFor(rearOf, length, new Set(train))) {
      this.failed = true;
      this.phase = 'done';
      this.finish();
      return;
    }
    const linked = r.coupledSet(this.engine).includes(made.vehicles[0]!);
    r.teleport([...train].reverse(), rearOf);
    if (!linked) {
      // By whichever of its own is next to it: the tender, if it has one.
      const next = this.lightFrontFirst().at(-1)!;
      for (const end of ['front', 'rear'] as const) if (!r.couplingAt(next, end) && r.couple(next, end).ok) break;
    }
    for (const w of made.vehicles) w.handBrakeOn = false;
    this.train = train;
    this.snapped = true;
    this.phase = 'done';
    this.finish();
  }

  /** A vehicle at an end of a set: its end that's away from the rest. */
  private outer(v: Vehicle, of: Vehicle[] = this.train): 'front' | 'rear' {
    const c = this.railway.couplingAt(v, 'front');
    const other = c ? (c.a === v ? c.b : c.a) : undefined;
    return other && of.includes(other) ? 'rear' : 'front';
  }
}
