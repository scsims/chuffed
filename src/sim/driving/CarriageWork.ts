import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { GameTime, Work } from '../timetable/types';
import type { PointsId, PointsSetting, TrackPosition } from '../track/Track';
import { easing, ShuntingHands } from './shunting';
import type { StationMan } from './StationThroat';

/**
 * An excursion's day by the sea. Stood in the arrival platform with its
 * passengers gone, the train sets back out over the crossover and into
 * Carriage road 1; the engine comes off and goes on shed, to be coaled,
 * watered and turned. In good time for home she comes out again, runs round
 * by Carriage road 2 to the far end of the coaches, and pushes them back
 * into the departure platform, at their head for the way home.
 */

type CarriagesWork = Extract<Work, { type: 'carriages' }>;
type Phase = 'set back' | 'away' | 'shed' | 'rest' | 'out' | 'round' | 'on' | 'draw' | 'done';

/** Clear of points before throwing them, m. */
const CLEAR = 5;
/** Clear of the other carriage road from the fan's toe, and from the far points', m. */
const FOUL = 46;
/** Top speed for the longer moves, m/s (about 10 mph). */
const LONG_MOVE = 4.5;
/** Off shed this long before the train's time, s; and if it's all not ready by this long before, it's put straight there. */
export const OFF_SHED = 26 * 60;
const READY_BY = 2 * 60;
/** Or if the coaches and the engine aren't put away within this, s. */
const AWAY_WITHIN = 50 * 60;
/** Nearer than this to the main with the coaches, he's coming out, m. */
const COMMITTED = 30;
/** How near the buffers the coaches go in the departure platform, m. */
const FROM_BUFFERS = 6;

const engineEnd = (v: Vehicle) => v.engine || v.spec.kind === 'tender';

/** On shed: tanks and bunker filled, the fire cleaned and made up, and the engine turned (`turn`), her tender with her. */
export function serviceEngine(railway: Railway, loco: Vehicle[], turn: boolean): void {
  const e = loco.find((v) => v.engine)!.engine!;
  e.tankWater = e.spec.tankCapacity;
  e.bunkerCoal = e.spec.bunkerCapacity;
  e.standIdle();
  if (!turn) return;
  const { track } = railway;
  const last = loco.at(-1)!;
  // From where her tender's end was, facing in: laid from where her front was, facing out.
  const rear = track.move(last.position, -last.halfLength).position;
  const front = track.move(rear, railway.layLength(loco)).position;
  railway.teleport([...loco].reverse(), { ...front, dir: (-front.dir) as TrackPosition['dir'] });
}

export class CarriageWork {
  phase: Phase = 'set back';
  /** Given up and moved straight to how it should end. */
  snapped = false;
  /** The engine and tender, front first (the way they arrived). */
  readonly loco: Vehicle[];
  readonly coaches: Vehicle[];
  private readonly hands: ShuntingHands;
  private time = 0;

  constructor(
    readonly railway: Railway,
    /** The train, front first, stood in the arrival platform. */
    train: Vehicle[],
    readonly work: CarriagesWork,
    readonly station: StationMan,
    readonly depart: GameTime,
  ) {
    const k = train.findIndex((v) => !engineEnd(v));
    this.loco = train.slice(0, k);
    this.coaches = train.slice(k);
    this.hands = new ShuntingHands(this.loco.find((v) => v.engine)!);
    station.busy = true;
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** The train as it goes home, front first. */
  get train(): Vehicle[] {
    return [...this.loco, ...[...this.coaches].reverse()];
  }

  update(dt: number, now: GameTime): void {
    this.time += dt;
    if (this.phase === 'done') return this.hands.stand();
    if (now > this.depart - READY_BY && this.phase !== 'draw' && !this.station.leaving(this.railway.coupledSet(this.loco[0]!))) return this.snap();
    const away = this.phase === 'set back' || this.phase === 'away' || this.phase === 'shed';
    if (away && this.time > AWAY_WITHIN && this.phase !== 'shed') return this.snapAway();
    const { crossover, carriages, shed, x } = this.work.throat;
    const over: Array<[PointsId, PointsSetting]> = [[crossover.up, 'reverse'], [carriages.toe, 'reverse']];
    const { loco, coaches } = this;
    switch (this.phase) {
      case 'set back': {
        if (!this.set([...over, [carriages.fan, 'normal']])) return this.hands.stand();
        const left = x.fan + FOUL - this.west(coaches);
        if (left > 0) return this.hands.drive(-easing(left, LONG_MOVE), dt);
        this.hands.stand();
        if (!this.hands.stopped) return;
        coaches.at(-1)!.handBrakeOn = true;
        this.railway.uncouple(loco.at(-1)!, 'rear');
        this.phase = 'away';
        return;
      }
      case 'away': {
        const left = this.east(loco) - (x.crossoverUp - CLEAR);
        if (left <= 0) this.stopThen('shed');
        else this.hands.drive(easing(left, LONG_MOVE), dt);
        return;
      }
      case 'shed': {
        if (!this.set([[crossover.up, 'normal'], [carriages.toe, 'normal'], [shed.toe, 'reverse'], ...shed.roads.map((id): [PointsId, PointsSetting] => [id, 'normal'])])) return this.hands.stand();
        const room = (this.railway.neighbourAt(loco.at(-1)!, 'rear', 200)?.gap ?? Infinity) - 2;
        const left = Math.min(x.column + 6 - this.east(loco), room);
        if (left <= 0) this.stopThen('rest');
        else this.hands.drive(-easing(left, LONG_MOVE), dt);
        return;
      }
      case 'rest': {
        this.hands.stand();
        this.set([[shed.toe, 'normal']]);
        this.station.busy = false;
        if (now < this.depart - OFF_SHED) return;
        this.station.busy = true;
        serviceEngine(this.railway, loco, true);
        this.phase = 'out';
        return;
      }
      case 'out': {
        // (She faces the other way now: backing off shed.)
        if (!this.set([[crossover.up, 'normal'], [shed.toe, 'reverse']])) return this.hands.stand();
        const left = this.east(loco) - (x.crossoverUp - CLEAR);
        if (left <= 0) this.stopThen('round');
        else this.hands.drive(-easing(left, LONG_MOVE), dt);
        return;
      }
      case 'round': {
        if (!this.set([[shed.toe, 'normal'], ...over, [carriages.fan, 'reverse'], [carriages.far, 'normal']])) return this.hands.stand();
        const left = x.far + CLEAR - this.west(loco);
        if (left <= 0) this.stopThen('on');
        else this.hands.drive(easing(left, LONG_MOVE), dt);
        return;
      }
      case 'on': {
        // The main lines straight behind her, for whatever's waiting to go.
        this.set([[carriages.toe, 'normal'], [crossover.up, 'normal']]);
        if (!this.set([[carriages.far, 'reverse']])) return this.hands.stand();
        const rear = loco.at(-1)!;
        const gap = this.railway.neighbourAt(rear, 'rear', 600)?.gap ?? Infinity;
        if (gap < 0.3 && this.railway.couple(rear, 'rear').ok) {
          coaches.at(-1)!.handBrakeOn = false;
          this.hands.stand();
          this.phase = 'draw';
          return;
        }
        this.hands.drive(-easing(Math.max(0, gap - 0.1), LONG_MOVE), dt);
        return;
      }
      case 'draw': {
        const inside = this.west(coaches);
        // Not out on to the main till the platform's empty: the road's kept straight for what's in it to go.
        if (inside > x.carriages + COMMITTED) {
          if (this.station.leaving(loco)) {
            this.set([[carriages.toe, 'normal']]);
            return this.hands.stand();
          }
          if (!this.set([[crossover.up, 'normal'], [carriages.fan, 'normal'], [carriages.toe, 'reverse']])) return this.hands.stand();
        }
        const left = inside - FROM_BUFFERS;
        if (left <= 0) this.stopThen('done');
        else this.hands.drive(-easing(left, LONG_MOVE), dt);
        if (this.done) this.finish();
        return;
      }
    }
  }

  private set(lie: Array<[PointsId, PointsSetting]>): boolean {
    return this.station.set(lie, this.railway.coupledSet(this.loco[0]!));
  }

  /** The end of some vehicles nearer the buffers, and the other, m along the station. */
  private west(vs: Vehicle[]): number {
    return Math.min(...vs.map((v) => this.station.along(v).x - v.halfLength));
  }
  private east(vs: Vehicle[]): number {
    return Math.max(...vs.map((v) => this.station.along(v).x + v.halfLength));
  }

  private finish(): void {
    this.phase = 'done';
    this.hands.stand();
    // All straight for the way out; the rest's put back once she's away.
    this.set([[this.work.throat.carriages.toe, 'normal']]);
    this.station.busy = false;
  }

  /** The coaches and the engine straight to where they're put away. */
  private snapAway(): void {
    const r = this.railway;
    const { throat } = this.work;
    if (this.railway.couplingAt(this.loco.at(-1)!, 'rear')) r.uncouple(this.loco.at(-1)!, 'rear');
    // Facing the buffers, as they came in: laid from their far end.
    const one = this.outward(throat.roads.one);
    const from = r.track.move(one, r.layLength(this.coaches) + 5).position;
    r.teleport([...this.coaches].reverse(), { ...from, dir: (-from.dir) as TrackPosition['dir'] });
    this.coaches.at(-1)!.handBrakeOn = true;
    this.snapped = true;
    this.phase = 'shed';
  }

  /** Gives up working it (with the platform empty): the train straight into the departure platform, its engine at the head of it. */
  snap(): void {
    const r = this.railway;
    const { throat } = this.work;
    if (r.couplingAt(this.loco.at(-1)!, 'rear')) r.uncouple(this.loco.at(-1)!, 'rear');
    const out = this.outward(throat.platform.down);
    const len = r.layLength(this.coaches);
    // The coaches as they came, facing the buffers; the engine beyond them, facing out.
    const end = r.track.move(out, FROM_BUFFERS + len).position;
    r.teleport([...this.coaches].reverse(), { ...end, dir: (-end.dir) as TrackPosition['dir'] });
    r.teleport([...this.loco].reverse(), r.track.move(end, 0.3).position);
    r.couple(this.loco.at(-1)!, 'rear');
    this.coaches.at(-1)!.handBrakeOn = false;
    this.snapped = true;
    this.finish();
  }

  /** The near end of a road, facing out of the station. */
  private outward(seg: number): TrackPosition {
    const { track } = this.railway;
    const { origin } = this.work.throat;
    const at = (s: number) => {
      const p = track.poseAt({ seg, s, dir: 1 });
      return (p.x - origin.x) * Math.cos(origin.heading) + (p.z - origin.z) * Math.sin(origin.heading);
    };
    const { length } = track.segment(seg);
    return at(0) < at(length) ? { seg, s: 0, dir: 1 } : { seg, s: length, dir: -1 };
  }

  private stopThen(next: Phase): void {
    this.hands.stand();
    if (this.hands.stopped) this.phase = next;
  }
}
