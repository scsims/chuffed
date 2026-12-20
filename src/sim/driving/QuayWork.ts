import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox, SignalSpec } from '../signalling/SignalBox';
import type { Work } from '../timetable/types';
import type { TrackPosition } from '../track/Track';
import { outOfToe } from './Exchange';
import { beyond, easing, ShuntingHands } from './shunting';

/**
 * A goods at the docks, swapping its wagons for the ones waiting on the
 * quays. Stood on the Up main beyond the connection, the driver whistles at
 * the disc and sets his train back, the van leading, down to whichever quay
 * road is empty. The engine comes off, draws forward clear of the fan's
 * points, and sets back down the other quay road on to the wagons there.
 * Coupled up, the train's ready to go: engine first, the way it came, and
 * the ordinary driver takes it up to the exit signal at its time.
 *
 * What he brought is left on its quay for the cranes.
 *
 * He can't go in with another engine about the quays, nor with wagons on
 * both of them. If it isn't put right in a few minutes he's blocking the
 * main, and is sent on with the train he came with.
 */

export type QuaysWork = Extract<Work, { type: 'quays' }>;
export type QuayRoad = QuaysWork['roads'][number];
type Phase = 'ask' | 'in' | 'off' | 'on' | 'done';

const WHISTLE_AGAIN = 20;
/** Clear of the fan's first points before they're thrown behind him, m. */
const CLEAR_OF_POINTS = 6;
/** Short of anything he sets back towards without meaning to couple on to it, m. */
const SHORT_OF = 6;
/** Top speed setting the engine back alone, m/s. */
const LIGHT = 3;
/** The whole thing takes about a quarter of an hour; not done in this long, s, it's put straight to how it should end. */
export const QUAYS_LIMIT = 30 * 60;
/** Kept waiting on the main by whatever's in the way there this long, he's sent on, s. */
export const QUAYS_BLOCKED = 5 * 60;

const engineEnd = (v: Vehicle) => !!v.engine || v.spec.kind === 'tender';

export class QuayWork {
  phase: Phase = 'ask';
  snapped = false;
  /** Sent on without going in: there was no room for him. */
  turnedAway = false;
  /** The engine and her tender, front first. */
  readonly loco: Vehicle[];
  /** What it brought, left on the quay. */
  readonly left: Vehicle[];
  private readonly engine: Vehicle;
  private readonly hands: ShuntingHands;
  private readonly facing: 1 | -1;
  private readonly disc: { box: SignalBox; signal: SignalSpec } | null;
  private road: QuayRoad | null = null;
  private time = 0;
  private whistleAt = 0;
  private blocked = 0;

  constructor(
    readonly railway: Railway,
    /** Front first, the engine leading. */
    train: Vehicle[],
    readonly work: QuaysWork,
    boxes: SignalBox[],
  ) {
    const k = train.findIndex((v) => !engineEnd(v));
    this.loco = k < 0 ? [...train] : train.slice(0, k);
    this.left = k < 0 ? [] : train.slice(k);
    this.engine = this.loco.find((v) => v.engine)!;
    this.hands = new ShuntingHands(this.engine);
    // Ahead for her is ahead for the train, unless she's come tender first.
    const behind = this.loco[this.loco.indexOf(this.engine) + 1] ?? this.left[0];
    this.facing = behind && this.next(this.engine, 'front') === behind ? -1 : 1;
    this.disc = null;
    for (const box of boxes) {
      const signal = box.signals.find((s) => s.at.seg === work.disc.seg && Math.abs(s.at.s - work.disc.s) < 0.01);
      if (signal) this.disc = { box, signal };
    }
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** The train he takes away, front first. */
  get train(): Vehicle[] {
    if (this.turnedAway) return [...this.loco, ...this.left];
    const back = this.loco.at(-1)!;
    const rest = this.railway.coupledSet(back).filter((v) => !this.loco.includes(v));
    const in_ = this.work.roads[0]!.stand;
    return [...this.loco, ...rest.sort((a, b) => beyond(this.railway.track, in_, a.position) - beyond(this.railway.track, in_, b.position))];
  }

  update(dt: number): void {
    this.time += dt;
    this.engine.controls!.whistle = false;
    if (this.phase !== 'done' && this.time > QUAYS_LIMIT) {
      this.snap();
      return;
    }
    const r = this.railway;
    const track = r.track;
    switch (this.phase) {
      case 'ask': {
        this.hands.stand();
        this.road ??= this.work.roads.find((x) => this.on(x).length === 0) ?? null;
        if (!this.road || this.busy()) {
          this.blocked += dt;
          if (this.blocked < QUAYS_BLOCKED) return;
          this.turnedAway = true;
          this.phase = 'done';
          if (this.disc) this.disc.box.giveUps.push(this.disc.signal.lever);
          return;
        }
        if (!this.set(this.road)) return;
        if (!this.disc || this.disc.box.isOff(this.disc.signal)) this.phase = 'in';
        else if (this.time >= this.whistleAt) {
          this.engine.controls!.whistle = true;
          if (this.time >= this.whistleAt + 1) this.whistleAt = this.time + WHISTLE_AGAIN;
        }
        return;
      }
      case 'in': {
        const last = this.left.at(-1) ?? this.loco.at(-1)!;
        const room = (r.neighbourAt(last, this.outer(last), 60)?.gap ?? Infinity) - SHORT_OF;
        const left = Math.min(room, -beyond(track, this.road!.stand, last.position) - last.halfLength);
        if (left <= 0) {
          this.hands.stand();
          if (!this.hands.stopped) return;
          if (this.left.length) {
            const tender = this.loco.at(-1)!;
            r.uncouple(tender, this.next(tender, 'front') === this.left[0] ? 'front' : 'rear');
            (this.left.find((v) => v.spec.kind === 'brake-van') ?? this.left.at(-1)!).handBrakeOn = true;
          }
          this.phase = 'off';
        } else this.drive(-easing(left, 2.5), dt);
        return;
      }
      case 'off': {
        // Forward, up towards the main, till her tender's clear of the fan.
        const out = outOfToe(track, this.work.fan);
        const back = this.loco.at(-1)!;
        const left = CLEAR_OF_POINTS + back.halfLength - beyond(track, out, back.position);
        if (left <= 0) {
          this.hands.stand();
          if (this.hands.stopped && this.set(this.other())) this.phase = 'on';
        } else this.drive(easing(left, LIGHT), dt);
        return;
      }
      case 'on': {
        const back = this.loco.at(-1)!;
        const end = this.outer(back);
        const waiting = this.on(this.other());
        // Nothing for him: away light.
        if (!waiting.length) {
          this.hands.stand();
          if (this.hands.stopped) this.phase = 'done';
          return;
        }
        const gap = r.neighbourAt(back, end, 600)?.gap ?? Infinity;
        if (gap < 0.3 && r.couple(back, end).ok) {
          this.hands.stand();
          this.ready();
        } else this.drive(-easing(Math.max(0, gap - 0.1), LIGHT), dt);
        return;
      }
      case 'done':
        this.hands.stand();
        return;
    }
  }

  /** The brakes off what he's taking. */
  private ready(): void {
    for (const v of this.train) v.handBrakeOn = false;
    this.phase = 'done';
  }

  /** Given up: what he brought straight on to its quay road, and the engine straight on to what's waiting. */
  snap(): void {
    const r = this.railway;
    const track = r.track;
    this.snapped = true;
    if (this.disc) this.disc.box.giveUps.push(this.disc.signal.lever);
    this.road ??= this.work.roads.find((x) => this.on(x).length === 0) ?? this.work.roads[0]!;
    const out = (s: TrackPosition): TrackPosition => ({ ...s, dir: (-s.dir) as 1 | -1 });
    if (this.left.length && !this.left.every((v) => v.position.seg === this.road!.stand.seg)) {
      const tender = this.loco.at(-1)!;
      for (const end of ['front', 'rear'] as const) if (this.next(tender, end) === this.left[0]) r.uncouple(tender, end);
      // Laid from the van, out towards the main.
      r.teleport([...this.left].reverse(), out(this.road.stand));
      this.left.at(-1)!.handBrakeOn = true;
    }
    const waiting = this.on(this.other()).sort((a, b) => beyond(track, this.other().stand, a.position) - beyond(track, this.other().stand, b.position));
    const tender = this.loco.at(-1)!;
    const first = waiting[0];
    this.setAnyway(this.other());
    const way = out(this.other().stand);
    const rear = first ? track.move({ ...first.position, dir: way.dir }, first.halfLength + 0.3).position : way;
    r.teleport([...this.loco].reverse(), rear);
    if (first) r.couple(tender, this.outer(tender));
    const c = this.engine.controls!;
    c.regulator = 0;
    c.brake = 1;
    this.ready();
  }

  /** Whether another engine's about the quays, in the way. */
  private busy(): boolean {
    return this.railway.vehicles.some((v) => v.engine && !this.loco.includes(v) && this.work.area.includes(v.position.seg));
  }

  /** What's standing on a quay road. */
  private on(road: QuayRoad): Vehicle[] {
    return this.railway.vehicles.filter((v) => v.position.seg === road.stand.seg && !this.loco.includes(v) && !(this.phase === 'ask' && this.left.includes(v)));
  }

  private other(): QuayRoad {
    return this.work.roads.find((x) => x !== this.road)!;
  }

  /** The hand points set for a road: false while something's on them. */
  private set(road: QuayRoad): boolean {
    const r = this.railway;
    for (const [id, to] of road.points) {
      if (r.track.points(id).setting === to) continue;
      if (r.pointsOccupied(id)) return false;
      r.track.setPoints(id, to);
    }
    return true;
  }

  private setAnyway(road: QuayRoad): void {
    for (const [id, to] of road.points) if (!this.railway.pointsOccupied(id)) this.railway.track.setPoints(id, to);
  }

  private drive(speed: number, dt: number): void {
    this.hands.drive(speed * this.facing, dt);
  }

  private next(v: Vehicle, end: 'front' | 'rear'): Vehicle | undefined {
    const c = this.railway.couplingAt(v, end);
    return c ? (c.a === v ? c.b : c.a) : undefined;
  }

  /** The free end of a vehicle at the back of something. */
  private outer(v: Vehicle): 'front' | 'rear' {
    if (v === this.engine) return this.facing === 1 ? 'rear' : 'front';
    return this.next(v, 'front') ? 'rear' : 'front';
  }
}
