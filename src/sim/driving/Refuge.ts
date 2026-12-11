import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox, SignalSpec } from '../signalling/SignalBox';
import type { GameTime, Work } from '../timetable/types';
import type { TrackPosition } from '../track/Track';

/**
 * A computer goods driver's moves into a yard and out again, to let faster
 * trains by: standing on the main beyond the yard's points, he whistles at
 * the disc for the road in, sets back into the headshunt until his engine
 * is past the exit signal, waits there for his time, then whistles at the
 * exit signal for the road out. Then the train's ordinary driver takes it
 * on.
 */

type RefugeWork = Extract<Work, { type: 'refuge' }>;

/** Speed setting back, m/s, and how often he whistles again for a signal that stays on, s. */
const SET_BACK = 1.8;
const WHISTLE_AGAIN = 20;
/** He stops with the engine this far past the exit signal, m. */
const PAST_EXIT = 12;
/** And this short of anything the leading vehicle comes up to, m. */
const SHORT_OF = 6;
/** How long before his time he asks for the road out, s. */
const ASK_BEFORE = 2 * 60;

export class Refuge {
  phase: 'in' | 'back' | 'inside' | 'out' | 'done' = 'in';
  private readonly engine: Vehicle;
  private readonly disc: { box: SignalBox; signal: SignalSpec } | null;
  private readonly exit: { box: SignalBox; signal: SignalSpec } | null;
  private whistleAt = 0;
  private time = 0;

  constructor(
    readonly railway: Railway,
    /** Front first. */
    readonly train: Vehicle[],
    readonly work: RefugeWork,
    readonly depart: GameTime,
    boxes: SignalBox[],
  ) {
    this.engine = train.find((v) => v.engine)!;
    const find = (at: TrackPosition) => {
      for (const box of boxes) {
        const signal = box.signals.find((s) => s.at.seg === at.seg && Math.abs(s.at.s - at.s) < 0.01);
        if (signal) return { box, signal };
      }
      return null;
    };
    this.disc = find(work.disc);
    this.exit = find(work.exit);
    // The hand points by the headshunt: he sets them himself, as a goods guard would.
    railway.track.setPoints(work.points, 'reverse');
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  update(dt: number, now: GameTime): void {
    this.time += dt;
    const c = this.engine.controls!;
    c.whistle = false;
    switch (this.phase) {
      case 'in':
        this.stand();
        if (this.off(this.disc)) this.phase = 'back';
        else this.ask();
        return;
      case 'back': {
        const left = this.pastExit();
        const lead = this.train.at(-1)!;
        const room = this.railway.neighbourAt(lead, 'rear', 40)?.gap ?? Infinity;
        if (left <= 0 || room < SHORT_OF) {
          this.stand();
          if (Math.abs(this.engine.velocity) < 0.05) this.phase = 'inside';
          return;
        }
        this.drive(-Math.min(SET_BACK, Math.max(0.5, 0.25 * Math.min(left, room - SHORT_OF))));
        return;
      }
      case 'inside':
        this.stand();
        if (now >= this.depart - ASK_BEFORE) this.phase = 'out';
        return;
      case 'out':
        this.stand();
        // Asked in good time, but away at his time and not before.
        if (!this.off(this.exit)) this.ask();
        else if (now >= this.depart) this.phase = 'done';
        return;
      case 'done':
        return;
    }
  }

  /** How much further back the engine has to go to be past the exit signal by enough, m. */
  private pastExit(): number {
    if (!this.exit) return 0;
    const e = this.railway.track.poseAt(this.exit.signal.at);
    const p = this.railway.track.poseAt(this.engine.position);
    // Along the way the exit signal faces (out of the yard): the engine is to be behind it.
    const along = (p.x - e.x) * Math.cos(e.heading) + (p.z - e.z) * Math.sin(e.heading);
    return along + PAST_EXIT + this.engine.halfLength;
  }

  private off(s: { box: SignalBox; signal: SignalSpec } | null): boolean {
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
    const v = this.engine.velocity;
    c.reverser = Math.sign(speed) * 0.75;
    const short = Math.sign(speed) * (speed - v);
    c.regulator = short > 0.3 ? Math.min(0.5, 0.15 + short * 0.2) : 0;
    c.brake = short < -0.4 ? Math.min(1, 0.3 + Math.abs(v) * 0.3) : 0;
  }
}
