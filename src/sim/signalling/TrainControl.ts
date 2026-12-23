import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { End, SegmentId, Track, TrackPosition } from '../track/Track';
import type { SignalBox, SignalSpec } from './SignalBox';

/**
 * The Great Western's automatic train control. Just short of each distant
 * signal a ramp lies between the rails, and lifts a shoe under the engine as she
 * goes over it. With the arm off the ramp's alive, and a bell rings in the
 * cab. With it at caution the ramp's dead: a siren sounds, and lets air into
 * the brake pipe, so that the brakes go on by themselves unless the driver
 * lifts a handle to say they've heard it. After that it's up to them.
 *
 * The shoe tells which way it's going, so a ramp says nothing to an engine
 * running over it the wrong way.
 */

/**
 * How far short of its signal a ramp lies, m. (Close by it, as the first of
 * them were: the signalmen often have a distant off only as the train's
 * coming up to it, and a ramp further out would cry caution at a clear road.)
 */
export const RAMP_SHORT_OF = 15;
/** The siren's sounded this long, s, before the brake's felt; and it takes this long after to go hard on. */
const WARNING = 2;
const HARD_ON = 6;
/** Never nearer a join in the line than this, m, so that no engine's missed as she goes over it. */
const CLEAR_OF_JOINT = 3;

export interface Ramp {
  box: SignalBox;
  signal: SignalSpec;
  /** Its middle, facing the way of the trains it speaks to. */
  at: TrackPosition;
}

export interface CabSignal {
  type: 'bell' | 'siren';
  ramp: Ramp;
}

/** The places this far back along the line from one, by every way there: facing as it does, where the line's to be passed on the way to it. */
function placesBefore(track: Track, at: TrackPosition, back: number): TrackPosition[] {
  const out: TrackPosition[] = [];
  const go = (seg: SegmentId, s: number, dir: 1 | -1, left: number): void => {
    // `dir` is the way back.
    const { length } = track.segment(seg);
    const room = dir === 1 ? length - s : s;
    if (left <= room) {
      const margin = Math.min(CLEAR_OF_JOINT, length / 2);
      out.push({ seg, s: Math.min(length - margin, Math.max(margin, s + dir * left)), dir: (-dir) as 1 | -1 });
      return;
    }
    const end: End = dir === 1 ? 'B' : 'A';
    const p = track.allPoints.find((x) => x.toe.seg === seg && x.toe.end === end);
    const next = p ? [p.normal, p.reverse] : [track.next({ seg, end })];
    for (const e of next) if (e) go(e.seg, e.end === 'A' ? 0 : track.segment(e.seg).length, e.end === 'A' ? 1 : -1, left - room);
  };
  go(at.seg, at.s, (-at.dir) as 1 | -1, back);
  return out;
}

/** Where the ramps lie for these boxes' distant signals. */
export function layRamps(track: Track, boxes: readonly SignalBox[]): Ramp[] {
  return boxes.flatMap((box) => box.signals.filter((s) => s.kind === 'distant').flatMap((signal) => placesBefore(track, signal.at, RAMP_SHORT_OF).map((at) => ({ box, signal, at }))));
}

export class TrainControl {
  readonly ramps: readonly Ramp[];
  /** The ramp that set the siren going, until it's acknowledged. */
  sounding: Ramp | null = null;
  private since = 0;
  private was: TrackPosition;
  private events: CabSignal[] = [];

  constructor(
    readonly railway: Railway,
    boxes: readonly SignalBox[],
    /** The engine that's fitted with it. */
    readonly engine: Vehicle,
  ) {
    this.ramps = layRamps(railway.track, boxes);
    this.was = { ...engine.position };
  }

  /** The driver's heard it: the siren stops, and the brakes come off. Whether it was sounding. */
  acknowledge(): boolean {
    const was = this.sounding !== null;
    this.sounding = null;
    this.engine.warningBrake = 0;
    return was;
  }

  drainEvents(): CabSignal[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Call each step, after the railway has stepped. */
  update(dt: number): void {
    const { seg, s, dir } = this.engine.position;
    const before = this.was;
    this.was = { seg, s, dir };
    if (this.sounding) {
      this.since += dt;
      this.engine.warningBrake = Math.min(1, Math.max(0, (this.since - WARNING) / HARD_ON));
    }
    if (before.seg !== seg || before.s === s) return;
    const way = s > before.s ? 1 : -1;
    for (const ramp of this.ramps) {
      const { at } = ramp;
      if (at.seg !== seg || at.dir !== way || (before.s - at.s) * way >= 0 || (s - at.s) * way < 0 || !ramp.box.applies(ramp.signal)) continue;
      const caution = ramp.box.aspect(ramp.signal) === 'caution';
      if (caution) {
        this.sounding = ramp;
        this.since = 0;
      }
      this.events.push({ type: caution ? 'siren' : 'bell', ramp });
    }
  }
}
