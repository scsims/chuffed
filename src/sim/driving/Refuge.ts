import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox, SignalSpec } from '../signalling/SignalBox';
import type { GameTime, Work } from '../timetable/types';
import type { TrackPosition } from '../track/Track';
import { ShuntingHands } from './shunting';
import type { YardPilot } from './YardPilot';

/**
 * A computer goods driver's moves into a yard and out again, to let faster
 * trains by. Then the train's ordinary driver takes it on.
 *
 * A Down goods stands on the main beyond the yard's points: he whistles at
 * the disc for the road in, sets back into the headshunt until his engine
 * is past the exit signal, waits there for his time, then whistles at the
 * exit signal for the road out.
 *
 * An Up goods stands on the Up main beyond the crossover: he whistles at
 * the Up disc and sets back over it on to the Down main, whistles at the
 * yard's disc and runs into the headshunt engine first. At his time he
 * sets back out on to the Down main beyond the crossover's disc, and
 * whistles there to go over on to the Up and away.
 */

type RefugeWork = Extract<Work, { type: 'refuge' }>;
type Phase = 'over' | 'crossing' | 'in' | 'back' | 'inside' | 'out' | 'backOut' | 'leave' | 'done';
interface Placed {
  box: SignalBox;
  signal: SignalSpec;
}

/** Speed setting back or shunting, m/s, and how often he whistles again for a signal that stays on, s. */
const SHUNT = 1.8;
const WHISTLE_AGAIN = 20;
/** The last vehicle in stops this far past the exit signal, m. */
const PAST_EXIT = 12;
/** And this short of anything the leading vehicle comes up to, m. */
const SHORT_OF = 6;
/** How long before his time he asks for the road out, s: an Up goods has further to go, back over the crossover. */
const ASK_BEFORE = { down: 2 * 60, up: 6 * 60 };
/**
 * Over the crossover, the engine stops this far past the crossover's disc,
 * standing across it, but clear of the crossover's toe 8 m on (m); coming
 * out, this far short of it.
 */
const ACROSS_DISC = 5;
const SHORT_OF_DISC = 5;
/**
 * Not inside this long after he stood to go in (it takes five to nine
 * minutes), or not away this long after his time, s: something's gone
 * wrong, and the train's put straight inside, or straight back on the main
 * where it stood, rather than hold up the line.
 */
export const REFUGE_LIMIT = 15 * 60;
/** Put straight inside, the leading end stands this far in from the exit signal, m. */
const SNAP_INSIDE = 15;

export class Refuge {
  phase: Phase;
  private readonly engine: Vehicle;
  private readonly disc: Placed | null;
  private readonly exit: Placed | null;
  private readonly overDisc: Placed | null;
  private readonly back: Placed | null;
  private whistleAt = 0;
  /** How long she's stood with steam on, s: he opens up more till she moves. */
  private stalled = 0;
  private time = 0;
  /** When it was first here, to go by. */
  private since: GameTime | null = null;
  private pointsSet = false;
  /** 1 if the engine faces the way the train runs, -1 if she's tender first. */
  private facing: 1 | -1;
  /** Given up and put straight where it should be, going in or coming out. */
  snapped: 'in' | 'out' | 'abandoned' | null = null;
  /** The train's leading end where it stood on the main to go in, facing the way it runs. */
  private readonly standAt: TrackPosition;

  constructor(
    readonly railway: Railway,
    /** Front first. */
    readonly train: Vehicle[],
    readonly work: RefugeWork,
    readonly depart: GameTime,
    boxes: SignalBox[],
    /** The yard's pilot, if it has one: it must be out of the headshunt before he goes in. */
    readonly pilot?: YardPilot,
    /** An Up goods doesn't cross the Down main before this, its booked time: in early, it waits on the Up main. */
    readonly notBefore = -Infinity,
  ) {
    this.engine = train.find((v) => v.engine)!;
    // Running tender first (a mineral trip coming back), forward for the train is backward for her.
    this.facing = this.facesFront() ? 1 : -1;
    this.standAt = railway.track.move(train[0]!.position, train[0]!.halfLength).position;
    const find = (at: TrackPosition | undefined) => {
      if (!at) return null;
      for (const box of boxes) {
        const signal = box.signals.find((s) => s.at.seg === at.seg && Math.abs(s.at.s - at.s) < 0.01);
        if (signal) return { box, signal };
      }
      return null;
    };
    this.disc = find(work.disc);
    this.exit = find(work.exit);
    this.overDisc = find(work.over?.disc);
    this.back = find(work.over?.back);
    this.phase = work.start ? 'inside' : work.over ? 'over' : 'in';
    // Made up inside: the hand points were set for it before it was put there.
    if (work.start) this.pointsSet = true;
  }

  /** Going inside at the end of the train's run, not to come out. */
  get final(): boolean {
    return this.depart === Infinity;
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** The headshunt's his, the pilot out of it, and the hand points set for it: he sets them himself, as a goods guard would. */
  private yardReady(): boolean {
    if (this.pointsSet) return true;
    if (this.pilot && !this.pilot.claim(this, false)) return false;
    // No pilot of the timetable's to send out of the way (the yard's pilot may be someone's turn): the headshunt must be empty.
    if (!this.pilot && this.railway.vehicles.some((v) => v.position.seg === this.work.headshunt && !this.train.includes(v))) return false;
    // An engine put away in the engine siding may have left its points set for it: they're on the way in.
    const siding = this.pilot?.yard.engineSiding?.points;
    if (siding && this.railway.track.points(siding).setting !== 'normal') {
      if (this.railway.pointsOccupied(siding)) return false;
      this.railway.track.setPoints(siding, 'normal');
    }
    if (this.railway.track.points(this.work.points).setting !== 'reverse') {
      if (this.railway.pointsOccupied(this.work.points)) return false;
      this.railway.track.setPoints(this.work.points, 'reverse');
    }
    this.pointsSet = true;
    return true;
  }

  /** Whether he's to be described to the signalmen as coming out to cross over: an Up goods out of the yard to the crossover. */
  get shunting(): boolean {
    return this.phase === 'out' || this.phase === 'backOut' ? this.work.over !== undefined : false;
  }

  /** Or as going into the yard off the Down main, till it's in. */
  get goingIn(): boolean {
    return this.phase === 'in' || this.phase === 'back';
  }

  update(dt: number, now: GameTime): void {
    this.time += dt;
    this.since ??= now;
    this.engine.controls!.whistle = false;
    const up = this.work.over !== undefined;
    const goingIn = this.phase === 'over' || this.phase === 'crossing' || this.phase === 'in' || this.phase === 'back';
    if (goingIn && this.time > REFUGE_LIMIT) {
      this.snapIn();
      return;
    }
    // One made up inside, late, has as long from when it's ready. And it never stood on the main to be put back
    // there: one that's to go out over the crossover goes on asking, for from inside there's no other way out.
    const ready = this.work.start ? Math.max(this.depart, this.since) : this.depart;
    const canPutBack = !(this.work.start && up);
    if (canPutBack && this.phase !== 'done' && !goingIn && !this.final && now > ready + REFUGE_LIMIT) {
      this.snapOut();
      return;
    }
    switch (this.phase) {
      case 'over':
        this.stand();
        if (now < this.notBefore) {
          // Waiting for its time doesn't count against getting in.
          this.time = 0;
          return;
        }
        if (this.off(this.overDisc)) this.phase = 'crossing';
        else this.ask();
        return;
      case 'crossing': {
        // Back over on to the Down main, till the engine stands just past the crossover's disc.
        const left = Math.min(this.frontPast(this.back) - ACROSS_DISC, this.roomBehind());
        if (left <= 0) this.stopThen('in');
        else this.drive(-this.easing(left));
        return;
      }
      case 'in':
        this.stand();
        if (!this.yardReady()) return;
        if (this.off(this.disc)) this.phase = 'back';
        else this.ask();
        return;
      case 'back': {
        // Into the headshunt: a Down goods setting back, an Up goods engine first, till the last vehicle in is well past the exit signal.
        const last = up ? this.train.at(-1)! : this.engine;
        const left = this.inPast(last);
        const lead = up ? this.train[0]! : this.train.at(-1)!;
        const room = this.railway.neighbourAt(lead, this.outer(lead), 40)?.gap ?? Infinity;
        if (left <= 0 || room < SHORT_OF) this.stopThen('inside');
        else this.drive((up ? 1 : -1) * this.easing(Math.min(left, room - SHORT_OF)));
        return;
      }
      case 'inside':
        this.stand();
        if (now >= this.depart - (up ? ASK_BEFORE.up : ASK_BEFORE.down)) this.phase = 'out';
        return;
      case 'out':
        this.stand();
        if (!this.off(this.exit)) this.ask();
        else if (up) this.phase = 'backOut';
        // Asked in good time, but away at his time and not before.
        else if (now >= this.depart) this.phase = 'done';
        return;
      case 'backOut': {
        // Out on to the Down main, till the engine's clear beyond the crossover's disc.
        const left = this.frontPast(this.back) + SHORT_OF_DISC;
        const room = this.roomBehind();
        if (left <= 0) this.stopThen('leave');
        // Something in the way: wait for it to go.
        else if (room <= 0) this.stand();
        else this.drive(-this.easing(Math.min(left, room)));
        return;
      }
      case 'leave':
        this.stand();
        if (!this.off(this.back)) this.ask();
        else if (now >= this.depart) this.phase = 'done';
        return;
      case 'done':
        return;
    }
  }

  /**
   * Gives up getting in: the pilot straight out of the way, the train
   * straight into the headshunt (a Down goods engine outwards just inside
   * the exit signal, an Up goods engine first towards the buffers), the
   * signalman told to put back the routes in. If it won't go, the refuge is
   * given up and it goes on from where it stands.
   */
  private snapIn(): void {
    const r = this.railway;
    const track = r.track;
    const up = this.work.over !== undefined;
    this.giveUpRoutes();
    if (!this.exit || (this.pilot && !this.pilot.forceOut(this))) return this.abandon();
    if (!r.pointsOccupied(this.work.points)) track.setPoints(this.work.points, 'reverse');
    const exit = this.exit.signal.at;
    const inward = { ...exit, dir: (-exit.dir) as 1 | -1 };
    const length = r.layLength(this.train);
    const lead = track.move(inward, SNAP_INSIDE).position;
    // Down: laid from the far end outwards; Up: from the exit end inwards. Either way the van first.
    const rearOf = up ? { ...lead, dir: inward.dir } : { ...track.move(inward, SNAP_INSIDE + length).position, dir: exit.dir };
    if (!r.clearFor(rearOf, length, new Set(this.train))) return this.abandon();
    r.teleport([...this.train].reverse(), rearOf);
    // Laid afresh, every vehicle facing the way the train runs.
    this.facing = this.facesFront() ? 1 : -1;
    this.stand0();
    this.snapped = 'in';
    this.phase = 'inside';
  }

  /** Gives up getting out: the train straight back where it stood on the main to go in, and away from there. */
  private snapOut(): void {
    const r = this.railway;
    const length = r.layLength(this.train);
    const back = { ...this.standAt, dir: (-this.standAt.dir) as 1 | -1 };
    const rearOf = { ...r.track.move(back, length).position, dir: this.standAt.dir };
    // Somebody's there: try again in a moment.
    if (!r.clearFor(rearOf, length, new Set(this.train))) return;
    this.giveUpRoutes();
    r.teleport([...this.train].reverse(), rearOf);
    // Laid afresh, every vehicle facing the way the train runs.
    this.facing = this.facesFront() ? 1 : -1;
    this.stand0();
    this.pilot?.release(this);
    this.snapped = 'out';
    this.phase = 'done';
  }

  /** The refuge given up: on from the main, where it stands. */
  private abandon(): void {
    this.giveUpRoutes();
    this.pilot?.release(this);
    this.snapped = 'abandoned';
    this.phase = 'done';
  }

  private giveUpRoutes(): void {
    for (const s of [this.disc, this.exit, this.overDisc, this.back]) if (s) s.box.giveUps.push(s.signal.lever);
  }

  /** Stood still, brakes on. */
  private stand0(): void {
    const c = this.engine.controls!;
    c.regulator = 0;
    c.brake = 1;
  }

  /** Room behind the train setting back, short of anything there, m. */
  private roomBehind(): number {
    const last = this.train.at(-1)!;
    return (this.railway.neighbourAt(last, this.outer(last), 60)?.gap ?? Infinity) - SHORT_OF;
  }

  /** Slow for the last few metres, creeping the last two. */
  private easing(left: number): number {
    return Math.min(SHUNT, Math.max(left < 2 ? 0.3 : 0.5, 0.2 * left));
  }

  private stopThen(next: Phase): void {
    this.stand();
    if (Math.abs(this.engine.velocity) < 0.05) this.phase = next;
  }

  /** Whether the engine faces the front of the train (or is the train alone). */
  private facesFront(): boolean {
    const i = this.train.indexOf(this.engine);
    const ahead = this.train[i - 1];
    const behind = this.train[i + 1];
    const at = (end: 'front' | 'rear') => {
      const c = this.railway.couplingAt(this.engine, end);
      return c ? (c.a === this.engine ? c.b : c.a) : undefined;
    };
    if (ahead) return at('front') === ahead;
    if (behind) return at('rear') === behind;
    return true;
  }

  /** A vehicle at an end of the train: its end that's away from the rest. */
  private outer(v: Vehicle): 'front' | 'rear' {
    const c = this.railway.couplingAt(v, 'front');
    const other = c ? (c.a === v ? c.b : c.a) : undefined;
    return other && this.train.includes(other) ? 'rear' : 'front';
  }

  /** How far a signal's along-line coordinate of a point is: positive beyond it (the way it faces), m. */
  private along(s: Placed, at: TrackPosition): number {
    const e = this.railway.track.poseAt(s.signal.at);
    const p = this.railway.track.poseAt(at);
    return (p.x - e.x) * Math.cos(e.heading) + (p.z - e.z) * Math.sin(e.heading);
  }

  /** How far the engine's leading end is beyond a signal, m. */
  private frontPast(s: Placed | null): number {
    if (!s) return 0;
    const lead = this.train[0]!;
    return this.along(s, lead.position) + lead.halfLength;
  }

  /** How much further a vehicle has to go to be past the exit signal by enough, inwards, m. */
  private inPast(v: Vehicle): number {
    if (!this.exit) return 0;
    // The exit signal faces out of the yard: inside is behind it.
    return this.along(this.exit, v.position) + PAST_EXIT + v.halfLength;
  }

  private off(s: Placed | null): boolean {
    return s === null || s.box.isOff(s.signal);
  }

  /** A whistle for the road, now and again till he gets it. */
  private ask(): void {
    if (this.time >= this.whistleAt) {
      this.engine.controls!.whistle = true;
      if (this.time >= this.whistleAt + 1) this.whistleAt = this.time + WHISTLE_AGAIN;
    }
  }

  private stand(): void {
    const c = this.engine.controls!;
    c.regulator = 0;
    c.brake = Math.min(1, 0.4 + Math.abs(this.engine.velocity) * 0.3);
  }

  /** Regulator and reverser for a speed along the engine's front (negative: setting back), or the brake. */
  private drive(speed: number): void {
    const c = this.engine.controls!;
    // In the train's terms: forward is the way it runs.
    const v = this.engine.velocity * this.facing;
    const short = Math.sign(speed) * (speed - v);
    const open = short > ShuntingHands.short(v);
    this.stalled = Math.abs(v) < 0.1 && open ? this.stalled + 1 / 30 : 0;
    // Full gear and more regulator to get a heavy train on the move.
    c.reverser = Math.sign(speed) * this.facing * (this.stalled > 0 || Math.abs(v) < 0.5 ? 1 : 0.75);
    c.regulator = open ? Math.min(1, Math.min(0.5, 0.15 + short * 0.2) + this.stalled * 0.05) : 0;
    c.brake = short < -0.4 ? Math.min(1, 0.3 + Math.abs(v) * 0.3) : 0;
  }
}
