import { AutoCocks } from '../steam/AutoCocks';
import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox } from '../signalling/SignalBox';
import type { TrackPosition } from '../track/Track';
import { indexSignals, signalsAhead, type SignalIndex } from './lookahead';

/**
 * A steady driver for a train the player isn't driving. He runs at line
 * speed and, like any driver, brakes in good time for whatever he must stop
 * at: a stop signal at danger, the next station's platform, a train ahead
 * or the buffer stops at the end of the line. He waits at a red signal
 * until it clears (the signalman can see him standing), calls at each
 * station for its dwell, whistles, and goes. If she slips he shuts off and
 * tries again with sand.
 *
 * He works the regulator, reverser and the driver's brake, which applies
 * the steam brake on the engine and the vacuum brake through the train.
 */

export interface Stop {
  name: string;
  /** Where the front of the train should come to rest, facing the way it runs. */
  at: TrackPosition;
  /** Seconds standing at the platform, at least. */
  dwell: number;
  /** Booked departure, game seconds: he won't leave before it (needs a clock). */
  depart?: number;
}

export interface DriverOptions {
  /** Line speed, m/s. */
  lineSpeed: number;
  /** How much of it he runs at, 0 to 1, if not all: less in fog. */
  caution?: () => number;
  /** Boxes whose signals he obeys. */
  boxes: SignalBox[];
  /** Stations to call at, in order. */
  stops: Stop[];
  /** Game time, seconds, for keeping to booked departures. */
  clock?: () => number;
  /**
   * Stood at a stop signal at danger, he whistles now and again to remind
   * the signalman he's there: a goods that's called on the main, which the
   * signalman clears the starter for only when asked.
   */
  whistleAtSignals?: boolean;
  /**
   * The train runs the other way from how its vehicles face: an engine
   * running tender first (or bunker first) with its train behind it. The
   * train is still listed front first, the way it runs.
   */
  backwards?: boolean;
  /** Track to go slowly on, all of the train, and how fast, m/s. */
  slow?: { segments: number[]; speed: number };
}

export type DriverEvent = { type: 'arrived'; stop: Stop } | { type: 'departed'; stop: Stop };

/** Deceleration he plans his stops on, m/s²: a firm service application, well within what the brakes can do. */
const PLAN_DECEL = 0.45;
const GRAVITY = 9.81;
/** Going past his mark slower than this, m/s, he pulls up and stands there; any faster and he's missed it. */
const OVERRUN_SPEED = 4;
/** How far ahead he looks for signals and trains, m. */
const LOOKAHEAD = 1500;
/** How far ahead he slows for track to be gone over slowly, m. */
const SLOW_LOOKAHEAD = 800;
/** How far ahead he looks for his next station, m. */
const STOP_LOOKAHEAD = 8000;
/** Where he stops short of a signal, a train or the buffers, m. */
const STAND_OFF = { signal: 12, train: 25, bufferStop: 10 };
/** Stood at a signal, he first whistles after this long, then this often, s. */
const SIGNAL_WHISTLE = { first: 10, again: 30 };
/** Close enough to the mark to count as stopped at the platform, m. */
const STOP_TOLERANCE = 4;
/** Seconds of whistle before starting away. */
const WHISTLE_TIME = 1.5;
/** Brake held on while standing. */
const HOLDING_BRAKE = 0.6;

interface Limit {
  /** Distance from the front of the train to where it must have stopped, m. */
  distance: number;
  why: 'stop' | 'signal' | 'train' | 'buffers';
}

export class Driver {
  /** What he's doing, for display. */
  status = 'Ready';
  /** How long he's stood at a signal at danger, s. */
  private stoodAtSignal = 0;
  private stopIndex = 0;
  /** Seconds left standing at a station, or null while running. */
  private dwell: number | null = null;
  private lastStopDistance: number | null = null;
  /** A stop he's drawn just past, to stand at where he pulls up. */
  private overran: Stop | null = null;
  private events: DriverEvent[] = [];
  private readonly engine: Vehicle;
  /** Signals by the segment they stand on. */
  private readonly signals: SignalIndex;
  /** Best deceleration the train's brakes can give, m/s². */
  private brakeDecel = 0;
  /** The deceleration stops are planned at, m/s². */
  private planDecel = 0;
  /** +1 running the way the vehicles face, -1 running backwards. */
  private readonly sign: 1 | -1;

  constructor(
    readonly railway: Railway,
    /** The train, front vehicle first, every vehicle facing the way it runs. */
    readonly train: Vehicle[],
    readonly options: DriverOptions,
  ) {
    const engine = train.find((v) => v.engine);
    if (!engine?.controls) throw new Error('A train needs an engine to drive');
    this.engine = engine;
    engine.autoCocks ??= new AutoCocks();
    this.sign = options.backwards ? -1 : 1;
    this.signals = indexSignals(options.boxes);
    this.weigh();
  }

  /** What the brakes can do with the train as it is now: it may have put wagons off at a stop, or picked some up. */
  private weigh(): void {
    const { train, engine } = this;
    const mass = train.reduce((m, v) => m + v.mass, 0);
    // Only the vehicles braked from the engine: the vacuum's pipe ends at the first wagon without one, and fitted
    // vehicles beyond it, about a mixed goods, do nothing.
    const piped = (v: Vehicle) => v.engine !== null || v.spec.vacuumBrakeForce !== undefined;
    const at = train.indexOf(engine);
    let [from, to] = [at, at + 1];
    while (from > 0 && piped(train[from - 1]!)) from--;
    while (to < train.length && piped(train[to]!)) to++;
    const force = train.slice(from, to).reduce((f, v) => f + (v.spec.vacuumBrakeForce ?? 0) + (v.spec.traction?.brakeForce ?? 0), 0);
    this.brakeDecel = force / mass;
    // A loose-coupled goods has only the engine's brakes: plan stops within them, with something in hand.
    this.planDecel = Math.min(PLAN_DECEL, this.brakeDecel * 0.6);
  }

  get front(): Vehicle {
    return this.train[0]!;
  }

  /** Whether he's running the train backwards (see `DriverOptions.backwards`). */
  get backwards(): boolean {
    return this.sign < 0;
  }

  /** The leading end of the train, facing the way it runs. */
  private head(): TrackPosition {
    const p = this.railway.track.move(this.front.position, this.sign * this.front.halfLength).position;
    return this.sign > 0 ? p : { ...p, dir: (-p.dir) as 1 | -1 };
  }

  /** Done at the call he's standing at, whatever his time: away as soon as the road's clear. */
  leaveNow(): void {
    if (this.dwell !== null) this.dwell = Math.min(this.dwell, 0.001);
  }

  /** The next station he'll call at, if any. */
  /** Time passes at a stop while the train's being worked on: his wait runs on, leaving him time to whistle and go. */
  passTime(dt: number): void {
    if (this.dwell !== null) this.dwell = Math.max(WHISTLE_TIME + 1, this.dwell - dt);
  }

  /** How far the line falls from the front of the train to a point `distance` ahead, m (negative: it rises). */
  private fallTo(distance: number): number {
    const { track } = this.railway;
    const front = this.head();
    const at = track.move(front, distance).position;
    return track.poseAt(front).y - track.poseAt(at).y;
  }

  get nextStop(): Stop | null {
    return this.options.stops[this.stopIndex] ?? null;
  }

  drainEvents(): DriverEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Call before each railway step. */
  update(dt: number): void {
    const c = this.engine.controls!;
    const speed = this.sign * this.front.velocity;
    // Linked up as she gets away, to a short cut-off at speed: any longer and she uses steam faster than she makes it.
    c.reverser = this.sign * Math.min(1, Math.max(0.2, 1 - speed / 20));

    // ---- Standing at a station --------------------------------------------
    if (this.dwell !== null) {
      c.regulator = 0;
      c.brake = HOLDING_BRAKE;
      this.dwell -= dt;
      c.whistle = this.dwell > 0 && this.dwell < WHISTLE_TIME;
      if (this.dwell <= 0) {
        const stop = this.nextStop!;
        this.dwell = null;
        this.stopIndex++;
        this.weigh();
        // The next stop is a new one: not yet seen, so not yet lost sight of.
        this.lastStopDistance = null;
        this.events.push({ type: 'departed', stop });
      }
      return;
    }
    c.whistle = false;

    // ---- What he must stop for ----------------------------------------------
    const limits = this.limits();
    const nearest = limits.reduce<Limit | null>((a, l) => (!a || l.distance < a.distance ? l : a), null);
    const stop = this.nextStop;
    // At the mark, or stood as near it as the buffers or a train ahead allow.
    const toStop = limits.find((l) => l.why === 'stop');
    const blocked = nearest !== null && nearest.why !== 'stop' && nearest.distance < 2;
    if (stop && toStop && (toStop.distance < STOP_TOLERANCE || (blocked && toStop.distance < 30)) && Math.abs(speed) < 0.1) {
      const clock = this.options.clock;
      this.dwell = stop.depart !== undefined && clock ? Math.max(stop.dwell, stop.depart - clock()) : stop.dwell;
      this.status = `Calling at ${stop.name}`;
      this.events.push({ type: 'arrived', stop });
      c.regulator = 0;
      c.brake = HOLDING_BRAKE;
      return;
    }

    const room = nearest ? Math.max(0, nearest.distance - 1) : Infinity;
    // Falling towards it, gravity's against the brakes (a loose-coupled goods down a 1 in 72 has little left); rising, with them.
    const fall = nearest && nearest.distance < LOOKAHEAD ? this.fallTo(nearest.distance) : 0;
    const top = Math.min(this.options.lineSpeed * (this.options.caution?.() ?? 1), this.slowed());
    const target = Math.min(top, Math.sqrt(Math.max(0, 2 * (this.planDecel * room - GRAVITY * fall))));
    if (nearest && nearest.distance < 2 && Math.abs(speed) < 0.2) {
      // Stood at a signal, behind a train or at the buffers: wait.
      c.regulator = 0;
      c.brake = HOLDING_BRAKE;
      this.status = nearest.why === 'signal' ? 'Waiting at a signal at danger' : nearest.why === 'train' ? 'Waiting behind a train' : 'At the buffer stops';
      this.stoodAtSignal = nearest.why === 'signal' ? this.stoodAtSignal + dt : 0;
      if (this.options.whistleAtSignals && this.stoodAtSignal >= SIGNAL_WHISTLE.first) {
        const into = (this.stoodAtSignal - SIGNAL_WHISTLE.first) % SIGNAL_WHISTLE.again;
        c.whistle = into < WHISTLE_TIME;
      }
      return;
    }
    this.stoodAtSignal = 0;

    // ---- Driving to the target speed ----------------------------------------
    // At the mark and still just moving, he pulls up there: left to the margin, he'd creep on by it.
    const atMark = room === 0 && speed > 0;
    if (atMark || speed > target + 0.3) {
      c.regulator = 0;
      const needed = nearest ? (speed * speed / 2 + GRAVITY * fall) / Math.max(room, 0.3) : 0;
      const over = (speed - target) * 0.25;
      c.brake = Math.min(1, Math.max(needed / this.brakeDecel, over, atMark ? HOLDING_BRAKE : 0));
      this.status = nearest ? `Braking for ${describe(nearest, stop)}` : 'Braking';
    } else {
      c.brake = Math.max(0, c.brake - dt * 1.5);
      const want = target - speed > 3 ? 1 : Math.min(1, Math.max(0, 0.25 + (target - speed) * 0.2));
      c.regulator += Math.sign(want - c.regulator) * Math.min(Math.abs(want - c.regulator), dt * 0.3);
      this.status = target >= top - 0.1 ? 'Running at line speed' : `Running on to ${describe(nearest!, stop)}`;
    }

    // ---- Slipping: shut off, sand, and try again ----------------------------
    const e = this.engine;
    if (e.slipping) c.regulator = Math.max(0, c.regulator - dt * 3);
    e.sanding = e.slipping || (this.railway.railUnder(e) !== 'dry' && speed < 4 && c.regulator > 0.3);
  }

  /** As fast as he can go for the slow track ahead or under the train. */
  private slowed(): number {
    const { slow } = this.options;
    if (!slow) return Infinity;
    if (this.train.some((v) => slow.segments.includes(v.position.seg))) return slow.speed;
    const head = this.head();
    let ahead = Infinity;
    this.railway.track.walk(head.seg, head.s, head.dir, SLOW_LOOKAHEAD, (span) => {
      if (!slow.segments.includes(span.seg)) return false;
      ahead = span.startDistance;
      return true;
    });
    return Math.sqrt(slow.speed ** 2 + 2 * this.planDecel * ahead);
  }

  private limits(): Limit[] {
    const out: Limit[] = [];
    const { track } = this.railway;
    const front = this.head();

    // The next station.
    const stop = this.nextStop;
    if (stop) {
      const d = this.distanceTo(front, stop.at);
      if (d !== null) out.push({ distance: d, why: 'stop' });
      // Lost sight of it just after being close: drawn a little past the mark at a crawl, he stops and calls it his
      // stand; overrun any faster, it's missed.
      if (d === null && this.lastStopDistance !== null && this.lastStopDistance < 200) {
        if (Math.abs(this.front.velocity) < OVERRUN_SPEED) this.overran = stop;
        else {
          this.events.push({ type: 'departed', stop });
          this.stopIndex++;
        }
      }
      if (this.overran === stop && this.nextStop === stop) out.push({ distance: 0, why: 'stop' });
      // (Its distance stands for whichever stop is next now.)
      this.lastStopDistance = this.nextStop === stop ? d : null;
    }

    // Stop signals at danger ahead, for this direction.
    for (const a of signalsAhead(track, this.signals, front, LOOKAHEAD)) {
      if (a.sig.kind !== 'distant' && a.aspect === 'danger') out.push({ distance: a.distance - STAND_OFF.signal, why: 'signal' });
    }

    // Anything on the line ahead.
    const link = this.railway.neighbourAt(this.front, this.sign > 0 ? 'front' : 'rear', LOOKAHEAD);
    if (link) {
      out.push(
        link.b
          ? { distance: link.gap - STAND_OFF.train, why: 'train' }
          : { distance: link.gap - STAND_OFF.bufferStop, why: 'buffers' },
      );
    }
    return out;
  }

  /** Distance along the line ahead to a place facing the same way, negative if just passed it, or null. */
  private distanceTo(front: TrackPosition, at: TrackPosition): number | null {
    const { track } = this.railway;
    let found: number | null = null;
    const look = (dir: 1 | -1, max: number) =>
      track.walk(front.seg, front.s, (front.dir * dir) as 1 | -1, max, (span) => {
        if (span.seg !== at.seg) return false;
        const lo = Math.min(span.from, span.to);
        const hi = Math.max(span.from, span.to);
        if (at.s < lo || at.s > hi) return false;
        found = dir * (span.startDistance + Math.abs(at.s - span.from));
        return true;
      });
    look(1, STOP_LOOKAHEAD);
    // Ran a little past the mark: count it.
    if (found === null) look(-1, 30);
    return found;
  }
}

function describe(limit: Limit, stop: Stop | null): string {
  switch (limit.why) {
    case 'stop':
      return stop?.name ?? 'the platform';
    case 'signal':
      return 'a signal at danger';
    case 'train':
      return 'a train ahead';
    case 'buffers':
      return 'the buffer stops';
  }
}
