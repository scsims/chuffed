import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { Work } from '../timetable/types';
import type { PointsId, TrackPosition } from '../track/Track';
import { outOfToe } from './Exchange';
import { beyond, easing, ShuntingHands } from './shunting';

/**
 * Running round at a terminus, to take the same coaches back. Stood in the
 * arrival platform, the engine comes off and draws forward clear of the
 * release crossover by the buffers; back over it and along the other road,
 * out past the throat crossover; and forward over that on to the other end
 * of the coaches. Coupled up, the train goes out by the throat crossover on
 * to the line home, the engine running backwards.
 */

type RunRoundWork = Extract<Work, { type: 'run-round' }>;
/** A terminus's two crossovers, each worked as one: the points at its arrival road's end and its departure road's. */
export type TerminusCrossovers = RunRoundWork['crossovers'];
type Phase = 'ahead' | 'back' | 'on' | 'done';

/** Clear of points before throwing them behind him, m. */
const CLEAR_OF_POINTS = 5;
/** Top speed for the long move back, m/s (about 10 mph). */
const LONG_MOVE = 4.5;
/** If it's not done in this long, s (it takes about six minutes), the engine goes straight to the other end. */
export const RUN_ROUND_LIMIT = 20 * 60;

const engineEnd = (v: Vehicle) => v.engine || v.spec.kind === 'tender';

export class RunRound {
  phase: Phase = 'ahead';
  /** Given up and moved straight to how it should end. */
  snapped = false;
  /** The engine and tender, front first (the way they arrived). */
  readonly loco: Vehicle[];
  readonly coaches: Vehicle[];
  private readonly hands: ShuntingHands;
  private readonly release: TrackPosition;
  private readonly throat: TrackPosition;
  private time = 0;

  constructor(
    readonly railway: Railway,
    /** The train, front first, stood in the arrival platform. */
    train: Vehicle[],
    readonly work: RunRoundWork,
  ) {
    const k = train.findIndex((v) => !engineEnd(v));
    this.loco = train.slice(0, k);
    this.coaches = train.slice(k);
    this.hands = new ShuntingHands(this.loco.find((v) => v.engine)!);
    const { release, throat } = work.crossovers;
    this.release = outOfToe(railway.track, release.arrival);
    this.throat = outOfToe(railway.track, throat.departure);
    // The guard screws his brake down while there's no engine on.
    this.coaches.at(-1)!.handBrakeOn = true;
    railway.uncouple(this.loco.at(-1)!, 'rear');
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** The train as it goes home, front first: the engine, its other end leading, and the coaches behind. */
  get train(): Vehicle[] {
    return [...this.loco].reverse().concat([...this.coaches].reverse());
  }

  update(dt: number): void {
    this.time += dt;
    if (this.phase !== 'done' && this.time > RUN_ROUND_LIMIT) return this.snap();
    const track = this.railway.track;
    const { release, throat } = this.work.crossovers;
    switch (this.phase) {
      case 'ahead': {
        setCrossover(this.railway, release, 'normal');
        const rear = this.loco.at(-1)!;
        const left = CLEAR_OF_POINTS - (beyond(track, this.release, rear.position) - rear.halfLength);
        if (left <= 0) this.stopThen('back');
        else this.hands.drive(easing(left), dt);
        return;
      }
      case 'back': {
        setCrossover(this.railway, release, 'reverse');
        setCrossover(this.railway, throat, 'normal');
        const front = this.loco[0]!;
        const left = CLEAR_OF_POINTS - (beyond(track, this.throat, front.position) - front.halfLength);
        if (left <= 0) this.stopThen('on');
        else this.hands.drive(-easing(left, LONG_MOVE), dt);
        return;
      }
      case 'on': {
        setCrossover(this.railway, release, 'normal');
        setCrossover(this.railway, throat, 'reverse');
        const front = this.loco[0]!;
        const gap = this.railway.neighbourAt(front, 'front', 600)?.gap ?? Infinity;
        if (gap < 0.3 && this.railway.couple(front, 'front').ok) return this.finish();
        this.hands.drive(easing(Math.max(0, gap - 0.1), LONG_MOVE), dt);
        return;
      }
      case 'done':
        this.hands.stand();
        // Straight for anything going from the other platform meanwhile.
        setCrossover(this.railway, throat, 'normal');
    }
  }

  /** Time to go: the throat crossover over again for the road home. False while there's something on it. */
  setOut(): boolean {
    return setCrossover(this.railway, this.work.crossovers.throat, 'reverse');
  }

  private finish(): void {
    this.coaches.at(-1)!.handBrakeOn = false;
    this.hands.stand();
    this.phase = 'done';
  }

  /** Gives up working it: the engine straight on to the other end, the road set for home. */
  snap(): void {
    const r = this.railway;
    const last = this.coaches.at(-1)!;
    setCrossover(r, this.work.crossovers.release, 'normal');
    setCrossover(r, this.work.crossovers.throat, 'reverse');
    // The coaches face the buffers, as the engine does: laid just behind the last of them.
    const front = r.track.move(last.position, -(last.halfLength + 0.3)).position;
    r.teleport([...this.loco].reverse(), r.track.move(front, -r.layLength(this.loco)).position);
    r.couple(this.loco[0]!, 'front');
    this.snapped = true;
    this.finish();
  }

  private stopThen(next: Phase): void {
    this.hands.stand();
    if (this.hands.stopped) this.phase = next;
  }
}

type Crossover = TerminusCrossovers['throat'];
const ends = (x: Crossover): PointsId[] => [x.arrival, x.departure];

/** Move a crossover's two ends over together, if nothing's on either. */
export function setCrossover(railway: Railway, x: Crossover, to: 'normal' | 'reverse'): boolean {
  if (ends(x).every((id) => railway.track.points(id).setting === to)) return true;
  if (ends(x).some((id) => railway.pointsOccupied(id))) return false;
  for (const id of ends(x)) railway.track.setPoints(id, to);
  return true;
}

/** The station's men see the crossovers are right for a train this near, or once the player's engine's this far off, m. */
const TRAIN_NEAR = 900;
const USER_GONE = 400;
/** A yard's own track, shut in behind its exit signal. */
const IN_YARD = /^(Road \d|Ladder|Headshunt|Yard exit|Trap siding|Shed road|Shunting neck|Works siding|\w+ P0 )/;

/**
 * A terminus's crossovers in the player's hands while running round: thrown
 * a crossover at a time, and put back straight by the station's men for any
 * other train, and once the player's away.
 */
export class CrossoverHands {
  constructor(
    readonly railway: Railway,
    readonly crossovers: TerminusCrossovers,
    readonly user: Vehicle,
  ) {}

  /** The player's engine is near enough to work them. */
  get inReach(): boolean {
    return this.distance(this.user) < USER_GONE;
  }

  /** Throw the crossover one of whose ends this is. */
  work(id: PointsId): { ok: boolean; text: string } {
    const name = ends(this.crossovers.throat).includes(id) ? 'throat' : 'release';
    const x = this.crossovers[name];
    if (this.other()) return { ok: false, text: `The ${name} crossover's kept straight for another train` };
    const to = this.railway.track.points(id).setting === 'normal' ? 'reverse' : 'normal';
    if (!setCrossover(this.railway, x, to)) return { ok: false, text: `Can't move the ${name} crossover: there's something on it` };
    return { ok: true, text: `The ${name} crossover's set ${to === 'reverse' ? 'to cross over' : 'straight'}` };
  }

  update(): void {
    const { throat, release } = this.crossovers;
    if ([throat, release].every((x) => ends(x).every((id) => this.railway.track.points(id).setting === 'normal'))) return;
    if (this.inReach && !this.other()) return;
    for (const x of [throat, release]) setCrossover(this.railway, x, 'normal');
  }

  /** Another train at the station or coming in. (Not an engine in the goods yard near by, which may stand there all day.) */
  private other(): boolean {
    const mine = this.railway.coupledSet(this.user);
    return this.railway.vehicles.some((v) => v.engine && !mine.includes(v) && !IN_YARD.test(this.railway.track.segment(v.position.seg).name ?? '') && this.distance(v) < TRAIN_NEAR);
  }

  private distance(v: Vehicle): number {
    const a = this.railway.track.poseAt(outOfToe(this.railway.track, this.crossovers.throat.departure));
    const p = this.railway.bodyPose(v);
    return Math.hypot(p.x - a.x, p.z - a.z);
  }
}
