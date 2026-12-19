import type { Railway } from '../rolling/Railway';
import type { PointsId, PointsSetting, TrackPosition } from '../track/Track';

/**
 * A mechanical signal box: a frame of levers, each working a signal or a
 * set of points by rodding or wire, and the interlocking between them.
 *
 * Levers are painted by what they work: red for stop signals (and ground
 * discs), yellow for distants, black for points, blue for locks (a swing
 * bridge's bolts), white for spares. Each
 * lever is normal (back in the frame) or reverse (pulled). A signal shows
 * "off" (proceed) only while its lever is reversed.
 *
 * The interlocking is a locking table: "lever 7 reversed requires 5 and 6
 * reversed and 4 normal". While 7 is reversed those levers are held where
 * they are. A signal lever also needs the points it reads over to be
 * detected lying as their levers say, and a points lever cannot move while
 * a vehicle stands on the points.
 */

export type LeverKind = 'stop' | 'distant' | 'shunt' | 'points' | 'lock' | 'spare';
export type LeverState = 'normal' | 'reverse';

export interface Lock {
  lever: number;
  state: LeverState;
}

export interface LeverSpec {
  number: number;
  kind: LeverKind;
  name: string;
  /** For a points lever: the points it works. */
  points?: PointsId;
  /** How the points lie with the lever normal (default 'normal'). */
  pointsNormal?: PointsSetting;
  /** How other levers must lie before this one can be reversed. */
  requires?: Lock[];
  /** For a lock: why it can't be moved so just now, if it can't (the bridge it bolts not shut, say). */
  held?: (to: LeverState) => string | null;
}

export interface Lever extends LeverSpec {
  state: LeverState;
}

export type SignalKind = 'stop' | 'distant' | 'shunt';

export interface SignalSpec {
  /** The lever that works it, which also names it: "signal 7". */
  lever: number;
  kind: SignalKind;
  name: string;
  /** Where it stands, and the direction of travel it governs. */
  at: TrackPosition;
  /** A small arm, as used for goods lines and yard exits. */
  smallArm?: boolean;
  /**
   * For a ground disc reading over points: it only governs movements taking
   * that route. Other movements past it are hand-signalled shunts.
   */
  appliesWhen?: { points: PointsId; setting: PointsSetting };
  /** One arm of a junction bracket: the taller doll reads for the main, the other for the branch. */
  bracket?: 'main' | 'branch';
  /** The bracket's at a branch going off to the right: its arm's the one nearer the line. */
  right?: true;
}

/** Stop signals and discs show danger or clear; a distant shows caution or clear. */
export type Aspect = 'danger' | 'caution' | 'clear';

export type LeverMove = { ok: true } | { ok: false; reason: string };

export interface SignalBoxSpec {
  name: string;
  levers: LeverSpec[];
  signals: SignalSpec[];
}

const opposite = (s: PointsSetting): PointsSetting => (s === 'normal' ? 'reverse' : 'normal');

export class SignalBox {
  /** Routes to be put back, by entrance lever, whatever their state: work in the yard given up. The signalman sees to it. */
  readonly giveUps: number[] = [];
  readonly name: string;
  readonly levers: Lever[];
  readonly signals: SignalSpec[];
  private readonly byNumber = new Map<number, Lever>();

  constructor(
    readonly railway: Railway,
    spec: SignalBoxSpec,
  ) {
    this.name = spec.name;
    this.levers = spec.levers.map((l) => ({ ...l, state: 'normal' as LeverState }));
    for (const l of this.levers) this.byNumber.set(l.number, l);
    this.signals = spec.signals;
    // Start with everything normal, the points lying to match.
    for (const l of this.levers) {
      if (l.points) railway.track.setPoints(l.points, this.pointsSetting(l, 'normal'));
    }
  }

  lever(n: number): Lever {
    const l = this.byNumber.get(n);
    if (!l) throw new Error(`${this.name} has no lever ${n}`);
    return l;
  }

  signal(lever: number): SignalSpec {
    const s = this.signals.find((x) => x.lever === lever);
    if (!s) throw new Error(`${this.name} has no signal ${lever}`);
    return s;
  }

  /** How a points lever's points lie for the given lever position. */
  pointsSetting(l: Lever, state: LeverState): PointsSetting {
    const normal = l.pointsNormal ?? 'normal';
    return state === 'normal' ? normal : opposite(normal);
  }

  /** Whether a points lever's points actually lie as the lever says (they may have been run through). */
  detected(l: Lever): boolean {
    if (!l.points) return true;
    return this.railway.track.points(l.points).setting === this.pointsSetting(l, l.state);
  }

  /** Whether lever n could be moved to `to` now, and if not, why not. */
  check(n: number, to: LeverState): LeverMove {
    const l = this.lever(n);
    if (l.state === to) return { ok: true };
    if (l.kind === 'spare') return { ok: false, reason: `${n} is a spare lever` };

    // Held by another reversed lever's locking.
    for (const other of this.levers) {
      if (other.state !== 'reverse' || other === l) continue;
      if (other.requires?.some((r) => r.lever === n && r.state !== to)) {
        return { ok: false, reason: `${n} is locked by ${other.number}` };
      }
    }
    if (to === 'reverse') {
      for (const r of l.requires ?? []) {
        const needed = this.lever(r.lever);
        if (needed.state !== r.state) return { ok: false, reason: `${n} needs ${r.lever} ${r.state}` };
        if (!this.detected(needed)) return { ok: false, reason: `${needed.points} not detected: not lying as lever ${r.lever}` };
      }
    }
    const held = l.held?.(to);
    if (held) return { ok: false, reason: held };
    if (l.points && this.railway.pointsOccupied(l.points)) return { ok: false, reason: `${l.points} is occupied` };
    return { ok: true };
  }

  /** Move a lever, if the interlocking allows. */
  pull(n: number, to: LeverState): LeverMove {
    const r = this.check(n, to);
    if (!r.ok) return r;
    const l = this.lever(n);
    l.state = to;
    if (l.points) this.railway.track.setPoints(l.points, this.pointsSetting(l, to));
    return r;
  }

  /** What a signal shows. */
  aspect(signal: SignalSpec): Aspect {
    if (this.lever(signal.lever).state === 'reverse') return 'clear';
    return signal.kind === 'distant' ? 'caution' : 'danger';
  }

  /** Whether a signal governs a movement passing it now (see appliesWhen). */
  applies(signal: SignalSpec): boolean {
    const w = signal.appliesWhen;
    return !w || this.railway.track.points(w.points).setting === w.setting;
  }

  /** Whether a signal is "off": showing proceed. */
  isOff(signal: SignalSpec): boolean {
    return this.lever(signal.lever).state === 'reverse';
  }
}
