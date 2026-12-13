import type { Vehicle } from '../rolling/Vehicle';
import type { Direction, SegmentId, Span } from '../track/Track';
import type { LeverState, Lock, SignalBox, SignalSpec } from './SignalBox';

/**
 * The man in the box, working the frame for you until you want the job.
 *
 * He knows a set of routes, each starting at a signal: the levers to pull,
 * in order. He sets one when a train whistles for it at the signal, or when
 * a train on the main approaches. Before clearing a stop signal he looks
 * that the line ahead is clear. He puts each signal back to danger once the
 * train has passed it, and puts the points back once the train is clear of
 * them. Pulling levers takes him a few seconds each.
 *
 * He also watches every signal: a train passing one at danger is reported.
 */

export interface RouteSpec {
  name: string;
  /** Lever number of the signal the route starts at. */
  entrance: number;
  /** The levers and how they must lie, in the order he pulls them. */
  levers: Lock[];
  /** How he's asked: a whistle at the entrance signal, or a train approaching within this distance (m). */
  call: 'whistle' | { approach: number };
  /** For a whistle: how near the signal in rear the train must stand, m, if nearer than usual. */
  whistleReach?: number;
  /** Line that must be clear beyond the entrance before he clears it, m (0: a permissive shunt move). */
  clearAhead: number;
  /** How far past the entrance the train must be clear before he puts the points back, m. */
  releaseAfter: number;
  /**
   * Only for trains of this description ('main', 'branch'), where the
   * routes from a signal part. He's told each train's description; one he
   * knows nothing of goes by the main. A description can be narrowed after a
   * colon ('main:pick-up', a goods on the main calling at the yards), and
   * matches a route for the wider one.
   */
  via?: string;
}

/** Whether a train of this description (none: the main) is one a route is for. */
export function describedFor(description: string | undefined, via: string | undefined): boolean {
  if (via === undefined) return true;
  const d = description ?? 'main';
  return d === via || d.startsWith(`${via}:`);
}

export interface SignalmanOptions {
  /** The description of the train a vehicle belongs to, if he's been told it. */
  describe?: (v: Vehicle) => string | undefined;
}

export type SignallingEvent =
  | { type: 'signalman'; text: string }
  | { type: 'lever'; lever: number; state: LeverState }
  /** A signal passed at danger. */
  | { type: 'spad'; signal: SignalSpec; vehicle: Vehicle };

interface ActiveRoute {
  spec: RouteSpec;
  /** A train has passed the entrance signal. */
  used: boolean;
}

interface Task {
  lever: number;
  state: LeverState;
  route?: ActiveRoute;
}

/** Seconds to pull or put back a lever. Points are heavy. */
const LEVER_SECONDS = { points: 4, signal: 2.5 };
/** Seconds after the train passes before he puts a signal back. */
const REPLACE_AFTER = 3;
/** How far back from a signal a whistle is heard and acted on, m. */
const WHISTLE_REACH = 150;
/** Seconds before he looks again at a train approaching on the main. */
const APPROACH_RETRY = 15;
/** Slowest a train can be and still count as approaching, m/s. */
const APPROACH_SPEED = 0.5;
/** A train standing this close in rear of a signal is waiting for it, m. */
const STANDING_REACH = 300;

const spanRange = (s: Span): [number, number] => [Math.min(s.from, s.to), Math.max(s.from, s.to)];

export class Signalman {
  /** What he's doing, for display. */
  status = 'Waiting for trains';
  private time = 0;
  private readonly active: ActiveRoute[] = [];
  private readonly tasks: Task[] = [];
  /** Seconds left on the lever he's working, or null if idle. */
  private busy: number | null = null;
  private readonly replacements: Array<{ lever: number; at: number }> = [];
  /** Vehicles that have passed each signal in its direction and not come back. */
  private readonly beyond = new Map<SignalSpec, Set<Vehicle>>();
  private readonly seen = new Map<Vehicle, { seg: SegmentId; s: number; dir: Direction; odometer: number; teleports: number }>();
  private readonly whistling = new Set<Vehicle>();
  private readonly retryAt = new Map<RouteSpec, number>();
  private events: SignallingEvent[] = [];

  private readonly describe: (v: Vehicle) => string | undefined;

  constructor(
    readonly box: SignalBox,
    readonly routes: RouteSpec[],
    options: SignalmanOptions = {},
  ) {
    this.describe = options.describe ?? (() => undefined);
    for (const s of box.signals) this.beyond.set(s, new Set());
  }

  /** Routes currently set or being set. */
  get activeRoutes(): RouteSpec[] {
    return this.active.map((a) => a.spec);
  }

  drainEvents(): SignallingEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Call after each railway step. */
  update(dt: number): void {
    this.time += dt;
    for (const entrance of this.box.giveUps.splice(0)) for (const a of [...this.active]) if (a.spec.entrance === entrance) this.restore(a);
    this.watchTrains();
    this.listenForWhistles();
    this.watchApproaches();
    this.replaceSignals();
    this.releaseRoutes();
    this.work(dt);
  }

  /** Ask for a route, as a whistle or an approaching train would. Returns false if refused. */
  /** Set a route, if he can. `by`: the train asking for it, if one whistled. */
  request(route: RouteSpec, by?: Set<Vehicle>): boolean {
    if (this.active.some((a) => a.spec === route)) {
      const off = this.box.lever(route.entrance).state === 'reverse';
      this.say(off ? `You've got the road for ${route.name}.` : `Hold on, I'm setting ${route.name}.`);
      return true;
    }
    // He looks before he pulls anything, where the points already lie for it: a starter pulled and put back again
    // would fool a driver stood at it.
    const pointsLie = route.levers.every((l) => this.box.lever(l.lever).kind !== 'points' || this.box.lever(l.lever).state === l.state);
    if (route.clearAhead > 0 && pointsLie) {
      const ahead = this.pathVehicles(route.entrance, route.clearAhead);
      if (ahead.length > 0) {
        this.say(`Line's occupied ahead of ${route.entrance} by ${ahead[0]!.label}; I can't clear it.`);
        return false;
      }
    }
    for (const other of [...this.active]) {
      if (!this.conflicts(route, other)) continue;
      // Held while a train's on it: cleared for one standing at its signal, about to start; past its first signal
      // with others still off ahead of it; or anywhere near the start of it.
      // (Not if the way's blocked ahead of it, so it can't go yet anyway; nor if what's nearest the signal has no engine,
      // so can't go at all: a goods's train, say, while its engine's off working the yard.)
      const waiting =
        !other.used &&
        this.trainWaitingAt(other.spec.entrance) &&
        this.pathVehicles(other.spec.entrance, other.spec.clearAhead).length === 0;
      // (A train stopped part-way to work, asking for another road, gives up its own.)
      const ownTrain = by !== undefined && this.pathVehicles(other.spec.entrance, other.spec.clearAhead).some((v) => by.has(v));
      const running = !ownTrain && other.used && other.spec.levers.some((l) => this.box.lever(l.lever).kind !== 'points' && this.box.lever(l.lever).state === 'reverse');
      if (waiting || running || this.pathVehicles(other.spec.entrance, other.spec.releaseAfter).length > 0) {
        this.say(`You'll have to wait for ${route.name}: ${other.spec.name} is occupied.`);
        return false;
      }
      this.restore(other);
    }
    const a: ActiveRoute = { spec: route, used: false };
    this.active.push(a);
    for (const l of route.levers) this.tasks.push({ lever: l.lever, state: l.state, route: a });
    this.say(`Setting the road: ${route.name}.`);
    return true;
  }

  // ---- Watching the trains ------------------------------------------------

  /** Notice every vehicle passing every signal since the last update. */
  private watchTrains(): void {
    const { railway } = this.box;
    // Forget vehicles that have left the railway.
    if (this.seen.size > railway.vehicles.length) {
      const present = new Set(railway.vehicles);
      for (const v of [...this.seen.keys()]) if (!present.has(v)) this.seen.delete(v);
      for (const set of this.beyond.values()) for (const v of [...set]) if (!present.has(v)) set.delete(v);
    }
    for (const v of railway.vehicles) {
      const before = this.seen.get(v);
      this.seen.set(v, { ...v.position, odometer: v.odometer, teleports: v.teleports });
      if (!before) continue;
      // Put straight somewhere else: past none of them now, as far as he knows, so he minds it when it comes by again.
      if (before.teleports !== v.teleports) {
        for (const set of this.beyond.values()) set.delete(v);
        continue;
      }
      const moved = v.odometer - before.odometer;
      if (moved === 0) continue;
      const travel = (before.dir * Math.sign(moved)) as Direction;
      // By the end that's foremost the way the signal faces, as its driver goes by: the
      // leading end passing it, and, going back, the trailing end clear behind it again.
      this.sweep(before, travel, v.halfLength, Math.abs(moved), (sig, facing) => {
        if (facing) this.passed(sig, v);
      });
      this.sweep(before, travel, -v.halfLength, Math.abs(moved), (sig, facing) => {
        if (!facing) this.beyond.get(sig)!.delete(v);
      });
    }
  }

  /** The signals gone by, by a point `offset` m along the way it's going from a place, moving on `distance` m; and whether each faces it. */
  private sweep(at: { seg: SegmentId; s: number }, travel: Direction, offset: number, distance: number, each: (sig: SignalSpec, facing: boolean) => void): void {
    const { track } = this.box.railway;
    const look = (span: { seg: SegmentId; from: number; to: number; travel: Direction }) => {
      for (const sig of this.box.signals) {
        if (sig.at.seg !== span.seg) continue;
        const s = sig.at.s;
        const crossed = span.travel === 1 ? s > span.from && s <= span.to : s < span.from && s >= span.to;
        if (crossed) each(sig, span.travel === sig.at.dir);
      }
    };
    const from = at.s + travel * offset;
    const to = from + travel * distance;
    const { length } = track.segment(at.seg);
    // Nearly always all on one segment.
    if (from >= 0 && from <= length && to >= 0 && to <= length) {
      look({ seg: at.seg, from, to, travel });
      return;
    }
    const p = track.move({ seg: at.seg, s: at.s, dir: travel }, offset).position;
    track.walk(p.seg, p.s, p.dir, distance, (span) => void look(span));
  }

  private passed(sig: SignalSpec, v: Vehicle): void {
    const beyond = this.beyond.get(sig)!;
    const train = this.box.railway.coupledSet(v);
    // Only the first vehicle of a train past the signal counts.
    const leading = !train.some((x) => beyond.has(x));
    beyond.add(v);
    if (!leading || !this.box.applies(sig)) return;

    if (this.box.isOff(sig)) {
      const route = this.active.find((a) => a.spec.entrance === sig.lever);
      if (route) route.used = true;
      this.replacements.push({ lever: sig.lever, at: this.time + REPLACE_AFTER });
    } else if (sig.kind !== 'distant') {
      this.events.push({ type: 'spad', signal: sig, vehicle: v });
      this.say(`${v.label} has passed ${sig.lever} signal at danger! Stop and come to the box.`);
    }
  }

  private listenForWhistles(): void {
    for (const v of this.box.railway.vehicles) {
      const sounding = v.engine?.whistleSounding ?? false;
      if (sounding && !this.whistling.has(v)) {
        this.whistling.add(v);
        this.heardWhistle(v);
      } else if (!sounding) {
        this.whistling.delete(v);
      }
    }
  }

  /** A driver whistling at a signal is asking for the road. */
  private heardWhistle(engine: Vehicle): void {
    const train = new Set(this.box.railway.coupledSet(engine));
    let best: { route: RouteSpec; distance: number } | null = null;
    const description = this.describe(engine);
    for (const route of this.routes) {
      if (route.call !== 'whistle') continue;
      if (!describedFor(description, route.via)) continue;
      const d = this.nearestInRear(route.entrance, route.whistleReach ?? WHISTLE_REACH, (v) => train.has(v), false);
      // A train standing across a signal, partly past it, isn't waiting at it.
      if (d !== null && this.pathVehicles(route.entrance, 2).some((v) => train.has(v))) continue;
      // Nearest; and at the same signal, the route made for trains like this one before one for any.
      const better = !best || d! < best.distance - 0.01 || (Math.abs(d! - best.distance) <= 0.01 && route.via !== undefined && best.route.via === undefined);
      if (d !== null && better) best = { route, distance: d };
    }
    if (best) this.request(best.route, train);
  }

  private watchApproaches(): void {
    for (const route of this.routes) {
      if (route.call === 'whistle') continue;
      const set = this.active.find((a) => a.spec === route);
      if (set) {
        this.clearAgain(set);
        continue;
      }
      if ((this.retryAt.get(route) ?? 0) > this.time) continue;
      const via = route.via;
      const forIt = (v: Vehicle) => describedFor(this.describe(v), via);
      if (this.nearestInRear(route.entrance, route.call.approach, forIt, true) === null) continue;
      this.retryAt.set(route, this.time + APPROACH_RETRY);
      this.request(route);
    }
  }

  /**
   * A train that passed a route's first signal and set back behind it again
   * (back on to its train, having worked a yard), with the signals beyond
   * still off for it: the first one off again, or it'd stand there for ever.
   */
  private clearAgain(a: ActiveRoute): void {
    const { entrance, clearAhead } = a.spec;
    if (!a.used || this.box.lever(entrance).state === 'reverse' || this.tasks.some((t) => t.route === a)) return;
    if ((this.retryAt.get(a.spec) ?? 0) > this.time) return;
    if (!this.trainWaitingAt(entrance) || this.pathVehicles(entrance, clearAhead).length > 0) return;
    if (this.nearestInRear(entrance, STANDING_REACH, (v) => describedFor(this.describe(v), a.spec.via), true) === null) return;
    this.retryAt.set(a.spec, this.time + APPROACH_RETRY);
    a.used = false;
    for (const l of a.spec.levers) this.tasks.push({ lever: l.lever, state: l.state, route: a });
    this.say(`Setting the road: ${a.spec.name}.`);
  }

  // ---- Working the frame -------------------------------------------------

  /** Pull the next lever on his list, if he's had time. */
  private work(dt: number): void {
    while (this.tasks.length > 0) {
      const t = this.tasks[0]!;
      const lever = this.box.lever(t.lever);
      if (lever.state === t.state) {
        this.tasks.shift();
        continue;
      }
      if (this.busy === null) this.busy = lever.kind === 'points' ? LEVER_SECONDS.points : LEVER_SECONDS.signal;
      this.busy -= dt;
      if (this.busy > 0) return;
      this.busy = null;
      this.tasks.shift();

      const route = t.route;
      if (route && t.state === 'reverse' && t.lever === route.spec.entrance && route.spec.clearAhead > 0) {
        const ahead = this.pathVehicles(route.spec.entrance, route.spec.clearAhead);
        if (ahead.length > 0) {
          this.say(`Line's occupied ahead of ${t.lever} by ${ahead[0]!.label}; I can't clear it.`);
          this.restore(route);
          return;
        }
      }
      const r = this.box.pull(t.lever, t.state);
      if (r.ok) {
        this.events.push({ type: 'lever', lever: t.lever, state: t.state });
      } else {
        this.say(`Lever ${t.lever} won't come: ${r.reason}.`);
        if (route) this.restore(route);
      }
      return;
    }
    this.status = this.active.length ? `Road set: ${this.active.map((a) => a.spec.name).join(', ')}` : 'Waiting for trains';
  }

  /** Put signals back to danger once trains have passed them. */
  private replaceSignals(): void {
    for (const r of [...this.replacements]) {
      if (r.at > this.time) continue;
      this.replacements.splice(this.replacements.indexOf(r), 1);
      this.putBack(r.lever);
    }
  }

  /** Put a signal lever back, after any lever that depends on it (a distant before its home). */
  private putBack(n: number): void {
    for (const other of this.box.levers) {
      if (other.state === 'reverse' && other.requires?.some((x) => x.lever === n && x.state === 'reverse')) this.putBack(other.number);
    }
    if (this.box.lever(n).state === 'normal') return;
    if (this.box.pull(n, 'normal').ok) this.events.push({ type: 'lever', lever: n, state: 'normal' });
  }

  /** Once a route's train is clear of it, put the points back. */
  private releaseRoutes(): void {
    for (const a of [...this.active]) {
      if (!a.used || this.tasks.some((t) => t.route === a)) continue;
      const signalOff = a.spec.levers.some((l) => this.box.lever(l.lever).kind !== 'points' && this.box.lever(l.lever).state === 'reverse');
      if (signalOff) continue;
      if (this.pathVehicles(a.spec.entrance, a.spec.releaseAfter).length > 0) continue;
      this.restore(a);
    }
  }

  /** Cancel or release a route: signals back first, then points no other route needs. */
  private restore(a: ActiveRoute): void {
    this.active.splice(this.active.indexOf(a), 1);
    for (let i = this.tasks.length - 1; i >= 0; i--) if (this.tasks[i]!.route === a) this.tasks.splice(i, 1);
    for (const l of [...a.spec.levers].reverse()) {
      const lever = this.box.lever(l.lever);
      if (lever.kind === 'points' && this.active.some((o) => o.spec.levers.some((x) => x.lever === l.lever))) continue;
      this.tasks.push({ lever: l.lever, state: 'normal' });
    }
  }

  /** Whether two routes can't both be set. */
  private conflicts(route: RouteSpec, other: ActiveRoute): boolean {
    const pending = this.tasks.some((t) => t.route === other);
    // Points stay held until release; signals only while off.
    const held = other.spec.levers.filter((l) => {
      const lever = this.box.lever(l.lever);
      return pending || lever.kind === 'points' || lever.state === 'reverse';
    });
    const requires = (lock: Lock) => (lock.state === 'reverse' ? (this.box.lever(lock.lever).requires ?? []) : []);
    for (const a of route.levers) {
      for (const b of held) {
        if (a.lever === b.lever && a.state !== b.state) return true;
        if (requires(a).some((x) => x.lever === b.lever && x.state !== b.state)) return true;
        if (requires(b).some((x) => x.lever === a.lever && x.state !== a.state)) return true;
      }
    }
    return false;
  }

  // ---- Looking along the line --------------------------------------------

  /**
   * Distance to the nearest matching vehicle on the line in rear of a
   * signal, within `reach`, or null. If `approaching`, only vehicles moving
   * towards the signal count.
   */
  /** A train standing at a signal, or near it in rear, that could go if it came off: the nearest vehicle's train has an engine. */
  private trainWaitingAt(lever: number): boolean {
    const any = this.nearestInRear(lever, STANDING_REACH, () => true, false);
    if (any === null) return false;
    const powered = this.nearestInRear(lever, STANDING_REACH, (v) => this.box.railway.coupledSet(v).some((x) => x.engine), false);
    return powered !== null && powered <= any + 0.01;
  }

  private nearestInRear(lever: number, reach: number, match: (v: Vehicle) => boolean, approaching: boolean): number | null {
    const sig = this.box.signal(lever);
    const { railway } = this.box;
    let best: number | null = null;
    railway.track.walk(sig.at.seg, sig.at.s, (-sig.at.dir) as Direction, reach, (span) => {
      const [lo, hi] = spanRange(span);
      for (const v of railway.vehicles) {
        if (v.position.seg !== span.seg || !match(v)) continue;
        const h = v.halfLength;
        if (v.position.s + h < lo || v.position.s - h > hi) continue;
        const nearEnd = span.travel === 1 ? v.position.s - h : v.position.s + h;
        const d = span.startDistance + Math.max(0, (nearEnd - span.from) * span.travel);
        if (approaching) {
          // A train coming towards the signal, or one standing at it (he can see it from the box).
          const standing = Math.abs(v.velocity) < APPROACH_SPEED;
          if (standing) {
            if (d > STANDING_REACH || !railway.coupledSet(v).some((x) => x.engine)) continue;
          } else if (v.position.dir * Math.sign(v.velocity) !== -span.travel) {
            continue;
          }
        }
        if (best === null || d < best) best = d;
      }
    });
    return best;
  }

  /** Vehicles standing anywhere on the line ahead of a signal, within `length`. */
  private pathVehicles(lever: number, length: number): Vehicle[] {
    const sig = this.box.signal(lever);
    const { railway } = this.box;
    const path: Span[] = [];
    railway.track.walk(sig.at.seg, sig.at.s, sig.at.dir, length, (span) => void path.push(span));
    return railway.vehicles.filter((v) =>
      this.extent(v).some((e) =>
        path.some((p) => {
          if (p.seg !== e.seg) return false;
          const [a0, a1] = spanRange(p);
          const [b0, b1] = spanRange(e);
          return a0 < b1 && b0 < a1;
        }),
      ),
    );
  }

  /** The track a vehicle covers, buffer to buffer. */
  private extent(v: Vehicle): Span[] {
    const spans: Span[] = [];
    for (const d of [1, -1] as const) {
      this.box.railway.track.walk(v.position.seg, v.position.s, (v.position.dir * d) as Direction, v.halfLength, (span) => void spans.push(span));
    }
    return spans;
  }

  private say(text: string): void {
    this.status = text;
    this.events.push({ type: 'signalman', text });
  }
}
