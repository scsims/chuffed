import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox, SignalSpec } from '../signalling/SignalBox';
import type { Work } from '../timetable/types';
import type { TrackPosition } from '../track/Track';
import { beyond, easing, ShuntingHands } from './shunting';
import type { YardPilot } from './YardPilot';

/**
 * A computer Down goods putting off the wagons for a yard, standing on the
 * main short of the yard's points, as the player would: uncouple behind
 * them, draw them forward past the disc and whistle; set back into the
 * headshunt and uncouple; whistle at the exit signal, come out on to the
 * main and set back on to the train. The yard's pilot puts them away.
 */

type Detach = Extract<Work, { type: 'detach' }>;
type Yard = NonNullable<Detach['yard']>;
type Phase = 'draw' | 'askIn' | 'back' | 'toExit' | 'askOut' | 'out' | 'waitPoints' | 'backOn' | 'done';
interface Placed {
  box: SignalBox;
  signal: SignalSpec;
}

/** The cut's rear stops this far past the disc, m; the engine this far inside the exit signal; this short of anything ahead. */
const PAST_DISC = 6;
const PAST_EXIT = 12;
/** Coming out, he stands this short of the exit signal to whistle, m. */
const SHORT_OF_EXIT = 8;
const SHORT_OF = 3;
/** Out on the main, the engine's rear this far past the yard's points before he waits for them to go back, m. */
const CLEAR_OF_POINTS = 8;
const WHISTLE_AGAIN = 20;
/**
 * If it's not done in this long, s (it takes about six minutes), something's
 * gone wrong: the wagons go straight to a road and the engine back on its
 * train, rather than hold up the line.
 */
export const PUT_OFF_LIMIT = 15 * 60;
/** Top speed for the longer moves, up the headshunt and out, m/s (about 7 mph). */
const LONG_MOVE = 3;

export class PutOff {
  phase: Phase = 'draw';
  /** Given up and moved straight to how it should end. */
  snapped = false;
  /** The engine (and tender) at the front, then the wagons for the yard, front first. */
  private readonly loco: Vehicle[];
  private readonly cut: Vehicle[];
  /** The rest of the train, front first, standing on the main. */
  private readonly rest: Vehicle[];
  private readonly hands: ShuntingHands;
  private readonly disc: Placed | null;
  private readonly exit: Placed | null;
  private time = 0;
  private whistleAt = 0;
  /** The yard connection's toe, m beyond the disc: the disc faces west, for setting back, and the toe's that way. */
  private readonly toe: number;

  constructor(
    readonly railway: Railway,
    /** The train, front first. */
    readonly train: Vehicle[],
    labels: Set<string>,
    readonly yard: Yard,
    boxes: SignalBox[],
    /** The yard's pilot, if it has one: he must be home at the buffers before the wagons go in. */
    readonly pilot?: YardPilot,
  ) {
    const first = train.findIndex((v) => labels.has(v.label));
    this.loco = train.slice(0, first);
    this.cut = train.filter((v) => labels.has(v.label));
    this.rest = train.slice(first + this.cut.length);
    this.hands = new ShuntingHands(this.loco[0]!);
    const find = (at: TrackPosition) => {
      for (const box of boxes) {
        const signal = box.signals.find((s) => s.at.seg === at.seg && Math.abs(s.at.s - at.s) < 0.01);
        if (signal) return { box, signal };
      }
      return null;
    };
    this.disc = find(yard.disc);
    this.exit = find(yard.exit);
    const toe = railway.track.points(yard.junction).toe;
    const at = { seg: toe.seg, s: toe.end === 'A' ? 0 : railway.track.segment(toe.seg).length, dir: 1 as const };
    this.toe = this.disc ? beyond(railway.track, this.disc.signal.at, at) : 0;
    // Uncoupled behind the yard's wagons; the guard pins his brake on the rest.
    railway.uncouple(this.cut.at(-1)!, 'rear');
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** The vehicles left behind in the yard, once he's put them off. */
  get left(): Vehicle[] {
    return this.snapped || this.phase === 'toExit' || this.phase === 'askOut' || this.phase === 'out' || this.phase === 'waitPoints' || this.phase === 'backOn' || this.phase === 'done' ? this.cut : [];
  }

  update(dt: number): void {
    this.time += dt;
    if (this.phase !== 'done' && this.time > PUT_OFF_LIMIT) {
      this.snap();
      return;
    }
    const engine = this.loco[0]!;
    engine.controls!.whistle = false;
    const track = this.railway.track;
    switch (this.phase) {
      case 'draw': {
        // Forward till the cut's rear is past the disc.
        const last = this.cut.at(-1)!;
        const left = (this.disc ? beyond(track, this.disc.signal.at, last.position) : -99) + last.halfLength + PAST_DISC;
        if (left <= 0) this.stopThen('askIn');
        else this.hands.drive(easing(left), dt);
        return;
      }
      case 'askIn':
        this.hands.stand();
        if (this.off(this.disc)) {
          // The hand points for the headshunt, once nothing's on them and the pilot's home.
          if (!this.railway.pointsOccupied(this.yard.points) && (this.pilot?.claim(this, true) ?? true)) {
            track.setPoints(this.yard.points, 'reverse');
            this.phase = 'back';
          }
        } else this.ask();
        return;
      case 'back': {
        // Back up the headshunt till the wagons are just short of the pilot or the buffers, and the engine's well inside the exit signal.
        const inside = (this.exit ? beyond(track, this.exit.signal.at, engine.position) : -99) + engine.halfLength + PAST_EXIT;
        const room = (this.railway.neighbourAt(this.cut.at(-1)!, 'rear', 150)?.gap ?? Infinity) - SHORT_OF;
        const left = inside > 0 ? Math.min(inside, room) : room;
        if (left <= 0) {
          this.hands.stand();
          if (this.hands.stopped) {
            this.railway.uncouple(this.loco.at(-1)!, 'rear');
            this.phase = 'toExit';
          }
        } else this.hands.drive(-easing(left, LONG_MOVE), dt);
        return;
      }
      case 'toExit': {
        // Up to the exit signal, to whistle there.
        const front = (this.exit ? beyond(track, this.exit.signal.at, engine.position) : 0) + engine.halfLength;
        const left = -SHORT_OF_EXIT - front;
        if (left <= 0) this.stopThen('askOut');
        else this.hands.drive(easing(left, LONG_MOVE), dt);
        return;
      }
      case 'askOut':
        this.hands.stand();
        if (this.off(this.exit)) this.phase = 'out';
        else this.ask();
        return;
      case 'out': {
        // Out on to the main, till the engine's rear end is clear east of the yard connection's toe.
        const rear = this.loco.at(-1)!;
        const rearEnd = (this.disc ? beyond(track, this.disc.signal.at, rear.position) : 0) + rear.halfLength;
        const left = rearEnd - (this.toe - CLEAR_OF_POINTS);
        if (left <= 0) {
          this.pilot?.release(this);
          this.stopThen('waitPoints');
        }
        else this.hands.drive(easing(left, LONG_MOVE), dt);
        return;
      }
      case 'waitPoints':
        this.hands.stand();
        if (track.points(this.yard.junction).setting === 'normal') this.phase = 'backOn';
        return;
      case 'backOn': {
        // Back on to the train, buffer up and couple.
        const rear = this.loco.at(-1)!;
        const gap = this.railway.neighbourAt(rear, 'rear', 400)?.gap ?? Infinity;
        if (gap < 0.3 && this.railway.couple(rear, 'rear').ok) {
          this.hands.stand();
          this.phase = 'done';
          return;
        }
        this.hands.drive(-easing(Math.max(0, gap - 0.1), 1.5), dt);
        return;
      }
      case 'done':
        this.hands.stand();
        return;
    }
  }

  /**
   * Gives up working it: the wagons straight to a road in the yard (or off
   * the railway, if there's no room), the engine straight back on the front
   * of its train, and the signalman told to put back the yard's routes.
   */
  snap(): void {
    const r = this.railway;
    const engine = this.loco[0]!;
    // Free of each other, and of the train.
    for (const v of [...this.loco, ...this.cut]) for (const end of ['front', 'rear'] as const) {
      const c = r.couplingAt(v, end);
      if (!c) continue;
      const other = c.a === v ? c.b : c.a;
      const sameGroup = (this.loco.includes(v) && this.loco.includes(other)) || (this.cut.includes(v) && this.cut.includes(other));
      if (!sameGroup) r.uncouple(v, end);
    }
    if (!this.pilot?.stable(this.cut)) r.removeVehicles(this.cut);
    // The engine on the front of the train, facing the way it runs.
    const head = this.rest[0];
    if (head) {
      const rearOf = r.track.move(head.position, head.halfLength + 0.05).position;
      r.teleport([...this.loco].reverse(), { ...rearOf, dir: head.position.dir });
      r.couple(this.loco.at(-1)!, 'rear');
    }
    engine.controls!.regulator = 0;
    engine.controls!.brake = 1;
    engine.controls!.whistle = false;
    for (const s of [this.disc, this.exit]) if (s) s.box.giveUps.push(s.signal.lever);
    this.pilot?.release(this);
    this.snapped = true;
    this.phase = 'done';
  }

  private stopThen(next: Phase): void {
    this.hands.stand();
    if (this.hands.stopped) this.phase = next;
  }

  private off(s: Placed | null): boolean {
    return s === null || s.box.isOff(s.signal);
  }

  private ask(): void {
    if (this.time >= this.whistleAt) {
      this.loco[0]!.controls!.whistle = true;
      if (this.time >= this.whistleAt + 1) this.whistleAt = this.time + WHISTLE_AGAIN;
    }
  }
}
