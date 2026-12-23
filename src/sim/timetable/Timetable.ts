import { AutoFireman } from '../steam/AutoFireman';
import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SignalBox } from '../signalling/SignalBox';
import type { Direction, TrackPosition } from '../track/Track';
import { Driver, type Stop } from '../driving/Driver';
import { Refuge } from '../driving/Refuge';
import { Reception } from '../driving/Reception';
import { Departure } from '../driving/Departure';
import { PutOff } from '../driving/PutOff';
import { Exchange, type MineralSidings } from '../driving/Exchange';
import { QuayWork } from '../driving/QuayWork';
import { RunRound } from '../driving/RunRound';
import { CarriageWork } from '../driving/CarriageWork';
import type { StationMan } from '../driving/StationThroat';
import type { YardPilot } from '../driving/YardPilot';
import type { WorksPilot } from '../driving/WorksPilot';
import { Guard } from '../driving/Guard';
import { stoppingCalls, type Call, type GameTime, type TimetabledTrain, type Work } from './types';
import type { ConsistItem } from '../rolling/consists';
import { ELSEWHERE, type WagonStock } from './WagonStock';

/**
 * Runs the working timetable: brings each train on at its booked time (as
 * if from the rest of the railway beyond the city, or out of the sidings
 * at its starting place), has a driver keep to its calls and departure
 * times, and takes it off again at the end of its run. Trains only appear
 * and vanish out of the observer's sight, and only on a clear line.
 */

export interface RunningTrain {
  train: TimetabledTrain;
  name: string;
  /** Front first. */
  vehicles: Vehicle[];
  driver: Driver;
  /** What actually happened at each call, in order. */
  record: Array<{ call: Call; arrived?: GameTime; departed?: GameTime }>;
  /** Moving into a yard and out again, out of the way: the driver waits meanwhile. */
  refuge?: Refuge;
  /** Putting off wagons at a yard: the driver waits meanwhile. */
  putOff?: PutOff;
  /** Stood at a yard for the pilot to have its wagons ready to collect, till then at the latest. */
  collecting?: { work: CollectWork; until: GameTime };
  /** In the van at the back, if it's a goods. */
  guard?: Guard;
  /** A mineral trip swapping its wagons at a works: the driver waits meanwhile. */
  exchange?: Exchange | RunRound | QuayWork | CarriageWork;
  /** In to a marshalling yard at the end of its run: its train left on a reception road, its engine off to the engine siding. */
  reception?: Reception;
  /** Made up in a marshalling yard by its pilot, its engine getting on to it: only the engine's on the railway till then. */
  departure?: Departure;
  /** Its run's over: gone inside a yard at its last call (or given up getting in). It's taken off once out of sight. */
  ended?: boolean;
}

export type TimetableEvent =
  | { type: 'appeared'; train: RunningTrain }
  | { type: 'gone'; train: RunningTrain }
  | { type: 'arrived' | 'departed'; train: RunningTrain; call: Call; time: GameTime; /** Seconds late against the booked time; negative when early. */ late: number }
  | { type: 'cancelled'; train: TimetabledTrain }
  /** Due on now, and not coming yet: it's running so long late, s. */
  | { type: 'running-late'; due: TimetabledTrain; by: number };

export interface TimetableOptions {
  boxes: SignalBox[];
  trains: TimetabledTrain[];
  /** A train that can't come on within this many seconds of its time is cancelled. */
  giveUpAfter?: number;
  /** The yards' pilots, by headshunt: a goods asks its yard's before using the headshunt. */
  pilots?: Map<number, YardPilot>;
  /** The mineral works's exchange sidings, turned round between trips. */
  sidings?: MineralSidings[];
  /** The works's own engines, each turning its sidings round between trips (instead of its being done at a stroke). */
  works?: WorksPilot[];
  /** The engines on the large works's own railways. */
  internal?: Array<{ update(dt: number): void }>;
  /** The player's own train, if it's a timetabled one: the pilots keep the yards it calls at clear for it. */
  player?: TimetabledTrain;
  /** How much of their usual speed the drivers run at, 0 to 1: less in fog. */
  caution?: () => number;
  /** The terminus's man, where coaches are put away there for the day. */
  station?: StationMan;
  /** The wagons out of sight: what trains have taken away, and others are made up from. */
  stock?: WagonStock;
}

/** Trains appear and vanish only this far from the observer, m: beyond the smog. Further, where the observer can see further. */
const OUT_OF_SIGHT = 470;
/** Clear line wanted ahead of a train coming on, m. */
const CLEAR_TO_START = 400;
/** A train this near the buffers at the end of its run is taken off once out of sight, m. */
const END_OF_RUN = 650;
/** The yard's pilot is sent out of the headshunt this long before a goods is booked in to refuge, s. */
const PILOT_OUT_AHEAD = 10 * 60;
/** How often the works's sidings are looked at, to turn them round between trips, s. */
const SIDINGS_EVERY = 20;
/** A train made up in a marshalling yard not standing at the exit signal this long before its time is put there straight, s. */
const MADE_UP_BY = 5 * 60;
/** Off the quays this long before its time on the main, to draw up to the dock's exit signal and whistle there, s. */
const UP_FROM_QUAYS = 3 * 60;
/** Its engine stands this far in from the engine siding's points, or short of what's at its buffers, m. */
const SIDING_IN = 5;

/** When a train comes on, late if it's running late. */
const dueOn = (t: TimetabledTrain): GameTime => t.enters.time + (t.late ?? 0);

type RefugeWork = Extract<Work, { type: 'refuge' }>;
type CollectWork = Extract<Work, { type: 'collect' }>;

/** The pilot's asked for a collecting goods's wagons this long before it's due, s; it waits for him this long at most; and the most he's asked for, m. */
const BRING_AHEAD = 25 * 60;
const WAIT_FOR_PILOT = 4 * 60;
const BROUGHT = 70;

export class Timetable {
  readonly running: RunningTrain[] = [];
  /** Trains not yet on, in order of their time. */
  private waiting: TimetabledTrain[];
  /** Late ones nobody's been told of yet. */
  private toTell: TimetabledTrain[];
  private events: TimetableEvent[] = [];
  private readonly giveUpAfter: number;
  /** Game time at the last update, for the drivers' booked departures. */
  private now: GameTime = 0;
  private sidingsIn = 0;
  /** Trains the marshalling yard's pilot couldn't make up: they're put inside made up, as a depot's goods are. */
  private readonly notMadeUp = new Set<TimetabledTrain>();

  constructor(
    readonly railway: Railway,
    readonly options: TimetableOptions,
  ) {
    this.waiting = options.trains.filter((t) => t.crew !== 'player').sort((a, b) => dueOn(a) - dueOn(b));
    this.toTell = this.waiting.filter((t) => t.late);
    this.giveUpAfter = options.giveUpAfter ?? 20 * 60;
    for (const [headshunt, p] of options.pilots ?? []) p.freeFor = (seconds) => this.yardFree(headshunt, seconds);
    const { stock } = options;
    if (stock) for (const p of options.pilots?.values() ?? []) {
      // What a full yard has no room for goes away as if a trip took it.
      p.away = (wagons) => stock.put(ELSEWHERE, wagons, this.now);
      if (p.siding) p.siding.away = p.away;
    }
  }

  /** The trains on the railway now, for anything that wants their names and vehicles. */
  get trains(): RunningTrain[] {
    return this.running;
  }

  drainEvents(): TimetableEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** The description of the train a vehicle is part of, for the signalmen; none if it isn't a timetabled train's, or runs on the main. */
  routeOf(v: Vehicle): string | undefined {
    const r = this.running.find((x) => x.vehicles.includes(v));
    if (!r) return undefined;
    // A mineral trip runs under its works's description, there and back.
    if (r.train.kind === 'mineral') return r.train.route;
    // Coming out of a refuge to cross back over: shunting, not away yet.
    if (r.refuge?.shunting) return 'main:cross';
    // Waiting on the Down main to go into the yard.
    if (r.refuge?.goingIn) return 'main:refuge';
    return describeRunning(r.train.route, this.railway.coupledSet(v).includes(r.vehicles.at(-1)!));
  }

  /** The next trains due on, soonest first. */
  upcoming(count = 5): TimetabledTrain[] {
    return this.waiting.slice(0, count);
  }

  /**
   * Call each step, before the railway steps, with the game time after the
   * step. `observer` is where the player is looking from, and how far can be
   * seen from there (null: nobody's watching).
   */
  update(dt: number, now: GameTime, observer: { x: number; z: number; sight?: number } | null): void {
    this.now = now;
    const unseen = (p: { x: number; z: number }) => !observer || Math.hypot(p.x - observer.x, p.z - observer.z) > Math.max(OUT_OF_SIGHT, observer.sight ?? 0);

    this.options.station?.update(dt);
    for (const t of this.toTell) if (t.enters.time <= now) this.events.push({ type: 'running-late', due: t, by: t.late! });
    this.toTell = this.toTell.filter((t) => t.enters.time > now);
    // Bring on whatever's due, if it can come on unseen and on a clear line.
    for (const t of [...this.waiting]) {
      if (dueOn(t) > now) break;
      // One the pilot couldn't make up is put inside made up instead, if it can be by its time.
      if (this.notMadeUp.has(t) ? now > t.calls[0]!.depart! : now - dueOn(t) > this.giveUpAfter) {
        this.waiting.splice(this.waiting.indexOf(t), 1);
        this.events.push({ type: 'cancelled', train: t });
        continue;
      }
      const at = this.engineSpot(t)?.rearOf ?? t.enters.at;
      if (unseen(this.railway.track.poseAt(at)) && this.clearToStart(t) && !this.engineBusy(t)) {
        this.waiting.splice(this.waiting.indexOf(t), 1);
        this.start(t);
      }
    }

    // A goods coming on just short of its refuge: the pilot's told to get out of the way before it's even on.
    if (this.options.pilots) for (const t of this.waiting) {
      if (dueOn(t) > now + PILOT_OUT_AHEAD) break;
      const call = t.calls.find((c) => c.arrive !== undefined || c.depart !== undefined);
      const refuge = call?.work.find((w) => w.type === 'refuge');
      if (refuge?.type === 'refuge' && call!.arrive !== undefined && now >= call!.arrive - PILOT_OUT_AHEAD) this.options.pilots.get(refuge.headshunt)?.sendOut();
    }
    for (const p of this.options.pilots?.values() ?? []) {
      p.update(dt);
      p.siding?.update(dt, now, (v) => unseen(this.railway.bodyPose(v)));
      p.goods?.update(dt, now);
    }
    this.sendForWagons(now);
    for (const w of this.options.works ?? []) w.update(dt);
    for (const p of this.options.internal ?? []) p.update(dt);
    // Between trips, the works ready what the last left for the next.
    this.sidingsIn -= dt;
    if (this.sidingsIn <= 0) {
      this.sidingsIn = SIDINGS_EVERY;
      for (const s of this.options.sidings ?? []) {
        if (this.running.some((r) => r.train.route === s.spec.description)) continue;
        if (this.options.works?.some((w) => w.sidings === s)) continue;
        s.turnRound((v) => unseen(this.railway.bodyPose(v)));
      }
    }
    for (const r of [...this.running]) {
      r.guard?.update();
      if (r.putOff) {
        r.putOff.update(dt);
        r.driver.passTime(dt);
        if (r.putOff.done) {
          // Gone from the train: they're the yard's now.
          const { left, fetched, pilot } = r.putOff;
          for (const v of left) if (r.vehicles.includes(v)) r.vehicles.splice(r.vehicles.indexOf(v), 1);
          // Or fetched out of it, on behind the engine.
          if (fetched.length) r.vehicles.splice(r.vehicles.findIndex((v) => !v.engine && v.spec.kind !== 'tender'), 0, ...fetched);
          // Some of them for the works on the yard's siding.
          const forWorks = new Set(r.train.formation.filter((c) => c.siding).map((c) => c.label));
          pilot?.siding?.send(left.filter((v) => forWorks.has(v.label)));
          this.standAsLong(r);
          r.putOff = undefined;
        }
      } else if (r.collecting) {
        r.driver.passTime(dt);
        const { work, until } = r.collecting;
        const pilot = this.options.pilots?.get(work.yard.headshunt);
        const has = pilot?.offered(r.train.id);
        if (has === 'ready') r.putOff = new PutOff(this.railway, r.vehicles, new Set(), work.yard, this.options.boxes, pilot, r.train.id);
        if (has !== 'coming' || now > until) {
          r.collecting = undefined;
          if (!r.putOff) this.standAsLong(r);
        }
      } else if (r.exchange) {
        if (r.exchange instanceof CarriageWork) r.exchange.update(dt, now);
        else r.exchange.update(dt);
        r.driver.passTime(dt);
        if (r.exchange.done) this.awayFromExchange(r, now);
      } else if (r.reception) {
        r.reception.update(dt);
        if (r.reception.done) this.received(r);
      } else if (r.departure) {
        r.departure.update(dt);
        if (now >= r.train.calls[0]!.depart! - MADE_UP_BY) r.departure.giveUp();
        if (r.departure.done) this.madeUp(r);
      } else if (r.ended) {
        // Done with: stood where it finished.
        r.refuge?.update(dt, now);
      } else if (r.refuge) {
        r.refuge.update(dt, now);
        // Inside out of the way, and refuging again a yard or two on: that yard's pilot gets out in good time too.
        if (!r.refuge.final) this.clearForRefuge(r, now);
        const pilot = r.refuge.pilot;
        // In to a marshalling yard: on to a reception road, and the engine off.
        if (r.refuge.final && r.refuge.phase === 'inside' && r.refuge.work.receive && pilot) r.reception = new Reception(this.railway, r.vehicles, pilot);
        // Inside at the end of its run.
        else if (r.refuge.final && (r.refuge.phase === 'inside' || r.refuge.done)) r.ended = true;
        else if (r.refuge.done) {
          const refuge = r.refuge;
          refuge.pilot?.release(refuge);
          r.refuge = undefined;
          // Made up inside and come out over the crossover: away from where it stood, on the Up main.
          if (refuge.work.start && refuge.work.over && r.driver.nextStop === r.driver.options.stops[0]) this.awayFromStart(r, now);
          else r.driver.leaveNow();
        }
      } else {
        r.driver.update(dt);
        this.clearForRefuge(r, now);
      }
      for (const e of r.driver.drainEvents()) {
        const entry = r.record.find((x) => x.call.at === e.stop.at)!;
        const booked = e.type === 'arrived' ? entry.call.arrive ?? entry.call.depart : entry.call.depart ?? entry.call.arrive;
        if (e.type === 'arrived') entry.arrived = now;
        else entry.departed = now;
        // In at the quay, the end of its run: there it stays.
        if (e.type === 'arrived' && r.train.slow && entry.call.depart === undefined) r.ended = true;
        // Into the yard, if he's to wait there.
        const refuge = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'refuge') : undefined;
        if (refuge?.type === 'refuge') r.refuge = new Refuge(this.railway, r.vehicles, refuge, entry.call.depart ?? Infinity, this.options.boxes, this.options.pilots?.get(refuge.headshunt), entry.call.arrive);
        // At a works's exchange sidings, the swap.
        const exchange = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'exchange') : undefined;
        if (exchange?.type === 'exchange') r.exchange = new Exchange(this.railway, r.vehicles, exchange);
        // At the docks, down to the quays to swap its wagons.
        const quays = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'quays') : undefined;
        if (quays?.type === 'quays') r.exchange = new QuayWork(this.railway, r.vehicles, quays, this.options.boxes);
        // At a terminus, round to the other end of its coaches to take them back.
        const round = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'run-round') : undefined;
        if (round?.type === 'run-round') r.exchange = new RunRound(this.railway, r.vehicles, round);
        // By the sea for the day, the coaches put away till it's time for home.
        const day = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'carriages') : undefined;
        if (day?.type === 'carriages' && this.options.station) r.exchange = new CarriageWork(this.railway, r.vehicles, day, this.options.station, entry.call.depart!);
        // Wagons off for the yard, if he's to put them off himself.
        const detach = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'detach') : undefined;
        if (detach?.type === 'detach' && detach.yard && detach.count > 0) {
          const labels = new Set(r.train.formation.filter((c) => c.for === entry.call.place).map((c) => c.label));
          if (labels.size) r.putOff = new PutOff(this.railway, r.vehicles, labels, detach.yard, this.options.boxes, this.options.pilots?.get(detach.yard.headshunt));
        }
        const collect = e.type === 'arrived' ? entry.call.work.find((w) => w.type === 'collect') : undefined;
        if (collect?.type === 'collect') r.collecting = { work: collect, until: now + WAIT_FOR_PILOT };
        this.events.push({ type: e.type, train: r, call: entry.call, time: now, late: booked === undefined ? 0 : now - booked });
      }
      const link = this.railway.neighbourAt(r.vehicles[0]!, r.driver.backwards ? 'rear' : 'front', END_OF_RUN);
      const atEnd = link !== undefined && link.b === null && link.gap < END_OF_RUN;
      // (Not an engine waiting in a marshalling yard's engine siding for her train: her driver's no stops yet.)
      if (!r.departure && (r.ended || (atEnd && r.driver.nextStop === null)) && r.vehicles.every((v) => unseen(this.railway.bodyPose(v)))) {
        this.intoStock(r, now);
        this.railway.removeVehicles(r.vehicles);
        this.running.splice(this.running.indexOf(r), 1);
        this.events.push({ type: 'gone', train: r });
      }
    }
  }

  /**
   * Let the time go by to `to` without anyone to see it: what was to run
   * meanwhile has been and gone. Trains out on the line have run on out of
   * the way; one at work in a yard is still at it.
   */
  pass(to: GameTime): void {
    this.waiting = this.waiting.filter((t) => dueOn(t) >= to);
    this.toTell = this.toTell.filter((t) => t.enters.time >= to);
    for (const r of [...this.running]) {
      if (r.putOff || r.collecting || r.exchange || r.reception || r.departure || r.refuge) continue;
      this.intoStock(r, to);
      this.railway.removeVehicles(r.vehicles);
      this.running.splice(this.running.indexOf(r), 1);
      this.events.push({ type: 'gone', train: r });
    }
    this.now = to;
  }

  /** A goods or a trip done with: its wagons are where it's taken them. */
  private intoStock(r: RunningTrain, now: GameTime): void {
    const { stock } = this.options;
    if (!stock || (r.train.kind !== 'goods' && r.train.kind !== 'mineral')) return;
    const last = r.train.calls.at(-1)!;
    if (!r.ended) {
      // Off the line: only what was collected along it will be worked back.
      if (r.train.calls.some((c) => c.work.some((w) => w.type === 'collect'))) stock.put(ELSEWHERE, r.vehicles, now);
      return;
    }
    const forHere = new Set(r.train.formation.filter((c) => c.for === last.place).map((c) => c.label));
    stock.put(last.place, r.vehicles, now, (v) => r.train.kind === 'goods' && forHere.has(v.label));
  }

  /**
   * A goods that collects is booked to stand for a refuge as if it were as
   * long as it may get: it stands nearer by what it's short of that, so its
   * rear's by the disc it's to set back past.
   */
  private standAsLong(r: RunningTrain): void {
    const i = r.record.findIndex((x) => x.arrived === undefined);
    const entry = r.record[i];
    const collect = r.record[i - 1]?.call.work.find((w) => w.type === 'collect');
    const stop = r.driver.options.stops.find((s) => s.at === entry?.call.at);
    if (!entry || !stop || collect?.type !== 'collect' || !entry.call.work.some((w) => w.type === 'refuge')) return;
    const short = collect.length - r.vehicles.reduce((s, v) => s + v.spec.lengthOverBuffers, 0);
    if (short <= 0) return;
    const back = this.railway.track.move({ ...stop.at, dir: (-stop.at.dir) as Direction }, short).position;
    stop.at = { ...back, dir: stop.at.dir };
    entry.call = { ...entry.call, at: stop.at };
  }

  /** Where a goods is nearly due to collect, the pilot gets the wagons ready for it, if the yard's free till then. */
  private sendForWagons(now: GameTime): void {
    const { pilots } = this.options;
    if (!pilots) return;
    const send = (t: TimetabledTrain, call: Call | undefined, length: number) => {
      const w = call?.work.find((x) => x.type === 'collect');
      if (w?.type !== 'collect' || call!.arrive === undefined || now < call!.arrive - BRING_AHEAD) return;
      const pilot = pilots.get(w.yard.headshunt);
      if (!pilot || pilot.offered(t.id) || !this.yardFree(w.yard.headshunt, Math.max(0, call!.arrive - now), t.id)) return;
      pilot.bring(t.id, Math.min(BROUGHT, w.length - length));
    };
    const long = (xs: Array<{ spec: Vehicle['spec'] }>) => xs.reduce((s, x) => s + x.spec.lengthOverBuffers, 0);
    const collects = (c: Call) => c.work.some((w) => w.type === 'collect');
    for (const r of this.running) {
      if (r.putOff || r.collecting) continue;
      send(r.train, r.record.find((x) => x.arrived === undefined && collects(x.call))?.call, long(r.vehicles));
    }
    // Or before it's even away.
    for (const t of this.waiting) {
      if (t.enters.time > now + BRING_AHEAD) break;
      send(t, t.calls.find(collects), long(t.formation));
    }
  }

  /**
   * A train made up in a marshalling yard, its engine on it at the exit
   * signal: its run proper starts, as a goods made up inside does, each
   * wagon for where the road it came off is for. If it couldn't be made up,
   * it's put inside made up instead, as a depot's goods is.
   */
  private madeUp(r: RunningTrain): void {
    const d = r.departure!;
    r.departure = undefined;
    const t = r.train;
    const work = this.madeUpIn(t)!;
    if (d.failed) {
      this.railway.removeVehicles(r.vehicles);
      this.running.splice(this.running.indexOf(r), 1);
      this.events.push({ type: 'gone', train: r });
      this.notMadeUp.add(t);
      this.waiting.unshift(t);
      return;
    }
    const placeOf = new Map(work.makeUp!.roads.map((x) => [x.road, x.place]));
    const formation: ConsistItem[] = [...d.train].reverse().map((v) => {
      const road = d.roadOf.get(v);
      const place = road === undefined ? undefined : placeOf.get(road);
      return { spec: v.spec, label: v.label, load: v.spec.capacity > 0 ? v.load / v.spec.capacity : 0, cargo: v.cargo, ...(place ? { for: place } : {}) };
    });
    r.train = { ...t, formation };
    r.vehicles = d.train;
    const stops = this.stopsFor(r.train, t.calls[0]!.at!);
    r.driver = new Driver(this.railway, r.vehicles, { ...r.driver.options, stops });
    r.guard = new Guard(this.railway, r.vehicles.at(-1)!);
    r.refuge = new Refuge(this.railway, r.vehicles, work, t.calls[0]!.depart!, this.options.boxes, d.pilot);
  }

  /** Out of the yard it was made up in and over on to the Up main: away from its first call, on to the next. */
  private awayFromStart(r: RunningTrain, now: GameTime): void {
    const old = r.driver;
    r.driver = new Driver(this.railway, r.vehicles, { ...old.options, stops: old.options.stops.slice(1) });
    const entry = r.record[0]!;
    entry.departed = now;
    this.events.push({ type: 'departed', train: r, call: entry.call, time: now, late: entry.call.depart === undefined ? 0 : now - entry.call.depart });
  }

  /**
   * A through goods's train left on a reception road: the pilot's to sort
   * it, each wagon to the road for where it's going. Its engine, in the
   * engine siding, is all that's left of it, and goes on shed once nobody's
   * looking.
   */
  private received(r: RunningTrain): void {
    const reception = r.reception!;
    const roads = new Map(r.train.formation.filter((c) => c.sortTo !== undefined).map((c) => [c.label, c.sortTo!]));
    if (reception.left.length) reception.pilot.receive(reception.left, (v) => roads.get(v.label));
    r.refuge?.pilot?.release(r.refuge);
    const gone = new Set(reception.left);
    r.vehicles = r.vehicles.filter((v) => !gone.has(v) && this.railway.vehicles.includes(v));
    r.reception = undefined;
    // The guard's off home: his van's the yard's now, its brake left on.
    r.guard = undefined;
    r.ended = true;
  }

  /**
   * A trip coupled on to its wagons at the works, or an engine run round its
   * coaches: at its booked time it's away with them, engine first, the
   * engine running backwards, a trip's guard in the van at the back.
   */
  private awayFromExchange(r: RunningTrain, now: GameTime): void {
    const x = r.exchange!;
    const old = r.driver;
    const i = old.options.stops.indexOf(old.nextStop!);
    const entry = r.record.find((e) => e.call.at === old.nextStop!.at)!;
    // (Turned away from the docks he goes at once: he's on the main, in everybody's way.)
    const turnedAway = x instanceof QuayWork && x.turnedAway;
    if (!turnedAway && entry.call.depart !== undefined && now < entry.call.depart - (x instanceof QuayWork ? UP_FROM_QUAYS : 0)) return;
    if (x instanceof RunRound && !x.setOut()) return;
    const train = x.train;
    r.vehicles.splice(0, r.vehicles.length, ...train);
    if (x instanceof RunRound && x.work.route !== undefined) r.train = { ...r.train, route: x.work.route };
    if (x instanceof Exchange || (x instanceof QuayWork && train.at(-1)!.spec.kind === 'brake-van')) {
      const van = train.at(-1)!;
      van.handBrakeOn = false;
      r.guard = new Guard(this.railway, van);
    }
    r.driver = new Driver(this.railway, r.vehicles, { ...old.options, stops: old.options.stops.slice(i + 1), backwards: x instanceof QuayWork || x instanceof CarriageWork ? old.backwards : !old.backwards });
    r.exchange = undefined;
    entry.departed = now;
    this.events.push({ type: 'departed', train: r, call: entry.call, time: now, late: entry.call.depart === undefined ? 0 : now - entry.call.depart });
  }

  /**
   * A goods whose next stop is a refuge: the yard's pilot is told to get out
   * of the headshunt in good time, so the goods needn't stand on the main
   * waiting for him.
   */
  private clearForRefuge(r: RunningTrain, now: GameTime): void {
    const pilots = this.options.pilots;
    const stop = r.driver.nextStop;
    if (!pilots || !stop) return;
    const i = r.record.findIndex((x) => x.call.at === stop.at);
    // Stood at a yard with its wagons put off, it's the next call that counts: the
    // pilot, his wagons put away, stays out if it's going inside there, rather than go home first.
    const call = r.record[r.record[i]?.arrived !== undefined ? i + 1 : i]?.call;
    const refuge = call?.work.find((w) => w.type === 'refuge');
    if (refuge?.type !== 'refuge') return;
    const due = call!.arrive ?? call!.pass ?? call!.depart;
    if (due === undefined || now >= due - PILOT_OUT_AHEAD) pilots.get(refuge.headshunt)?.sendOut();
  }

  /** Whether nobody's booked to use a yard's headshunt for so long, s, nor late for it. */
  private yardFree(headshunt: number, seconds: number, but?: string): boolean {
    const uses = (c: Call) => c.work.some((w) => (w.type === 'refuge' && w.headshunt === headshunt) || ((w.type === 'detach' || w.type === 'collect') && w.yard?.headshunt === headshunt));
    const soon = (c: Call) => (c.arrive ?? c.depart ?? c.pass ?? Infinity) < this.now + seconds;
    // (Not one whose run ends there, its wagons put off.)
    const over = (r: RunningTrain, e: RunningTrain['record'][number]) => e.departed !== undefined || (e.arrived !== undefined && e.call.depart === undefined && !r.putOff && !r.refuge);
    if (this.running.some((r) => !r.ended && r.train.id !== but && r.record.some((e) => !over(r, e) && uses(e.call) && soon(e.call)))) return false;
    for (const t of this.waiting) {
      if (dueOn(t) > this.now + seconds) break;
      if (t.id === but) continue;
      if (t.calls.some((c) => uses(c) && soon(c))) return false;
    }
    // (The player's may be a good while late, and take their time.)
    return !this.options.player?.calls.some((c) => uses(c) && soon(c) && (c.depart ?? c.arrive ?? 0) > this.now - 45 * 60);
  }

  /** Where it's made up in a yard: the work there, if so. */
  private madeUpIn(t: TimetabledTrain): Extract<Call['work'][number], { type: 'refuge' }> | undefined {
    const first = t.calls[0];
    const w = first && t.enters.place === first.place ? first.work.find((x) => x.type === 'refuge') : undefined;
    return w?.type === 'refuge' && w.start ? w : undefined;
  }

  /** Made up in a marshalling yard by its pilot: the work, and the pilot. None if it's to be put inside made up. */
  private makeUpBy(t: TimetabledTrain): { work: RefugeWork; pilot: YardPilot } | null {
    const work = this.madeUpIn(t);
    const pilot = work?.makeUp && !this.notMadeUp.has(t) ? this.options.pilots?.get(work.headshunt) : undefined;
    return pilot?.yard.engineSiding ? { work: work!, pilot } : null;
  }

  /**
   * Where its engine comes off shed into the engine siding, to take a train
   * made up in a marshalling yard: near its points facing out, to run tender
   * first on to the train on the neck; or facing in, short of what's stood
   * at the buffers, to draw it off a reception road. None if it's not such
   * a train, or there's no room.
   */
  private engineSpot(t: TimetabledTrain): { rearOf: TrackPosition; items: ConsistItem[] } | null {
    const by = this.makeUpBy(t);
    if (!by) return null;
    const r = this.railway;
    const seg = by.pilot.yard.engineSiding!.siding;
    const length = r.track.segment(seg).length;
    const items = t.formation.filter((c) => c.spec.traction || c.label.startsWith('LMS tender'));
    const laid = items.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0);
    if (!by.work.over) return { rearOf: { seg, s: SIDING_IN, dir: 1 }, items };
    let free = length;
    for (const v of r.vehicles) if (v.position.seg === seg) free = Math.min(free, v.position.s - v.halfLength);
    return free - SIDING_IN - laid < SIDING_IN ? null : { rearOf: { seg, s: free - SIDING_IN, dir: -1 }, items };
  }

  /**
   * Room for it to come on: nothing near where it starts; or, made up in a
   * yard, nothing on the stretch it stands on, and the hand points into the
   * headshunt free to set; or, made up by a marshalling yard's pilot, room
   * for its engine in the engine siding.
   */
  private clearToStart(t: TimetabledTrain): boolean {
    if (this.makeUpBy(t)) {
      const spot = this.engineSpot(t);
      return spot !== null && this.railway.clearFor(spot.rearOf, spot.items.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0) + 2);
    }
    const yard = this.madeUpIn(t);
    if (!yard) return this.clear(t.enters.at);
    // Not while the yard's pilot's about: he'd run through the points on his way home.
    if (this.options.pilots?.get(yard.headshunt)?.stood === false) return false;
    const r = this.railway;
    if (r.pointsOccupied(yard.points)) return false;
    const length = t.formation.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0);
    if (r.track.points(yard.points).setting !== 'reverse') r.track.setPoints(yard.points, 'reverse');
    return r.clearFor(t.enters.at, length + 10) && this.clear(t.enters.at);
  }

  private start(planned: TimetabledTrain): void {
    let t = planned;
    const by = this.makeUpBy(t);
    const spot = by && this.engineSpot(t);
    if (by && spot) {
      // Only her engine, off shed into the engine siding: the pilot's to make up her train.
      const light = this.railway.placeRake(spot.rearOf, spot.items.map((c) => [c.spec, c.label]));
      const engine = light.find((v) => v.engine)!;
      engine.autoFireman = new AutoFireman();
      engine.engine!.standIdle();
      const front = [engine, ...light.filter((v) => v !== engine)];
      const order = { ...by.work.makeUp!, roads: by.work.makeUp!.roads.map((x) => x.road) };
      const r: RunningTrain = {
        train: t,
        name: t.name,
        vehicles: front,
        driver: new Driver(this.railway, front, { lineSpeed: t.lineSpeed, boxes: this.options.boxes, stops: [], clock: () => this.now, whistleAtSignals: true }),
        record: stoppingCalls(t).map((call) => ({ call })),
        departure: new Departure(this.railway, light, by.pilot, order, by.work.over !== undefined, by.work.exit),
      };
      this.running.push(r);
      this.events.push({ type: 'appeared', train: r });
      return;
    }
    // Made up from what's waiting there, so far as it suits.
    if (this.options.stock && (t.kind === 'goods' || t.kind === 'mineral')) {
      const about = new Set(this.railway.vehicles.map((v) => v.label));
      t = { ...t, formation: this.options.stock.makeUp(t, this.now, (label) => about.has(label)) };
    }
    const placed = this.railway.placeRake(t.enters.at, t.formation.map((c) => [c.spec, c.label]));
    placed.forEach((v, i) => {
      v.load = v.spec.capacity * t.formation[i]!.load;
      v.cargo = t.formation[i]!.cargo ?? v.cargo;
    });
    const vehicles = placed.reverse();
    const engine = vehicles.find((v) => v.engine)!;
    engine.autoFireman = new AutoFireman();
    // Starting from a platform she's been standing there a while.
    if (t.enters.place) engine.engine!.standIdle();
    const front = vehicles[0]!;
    const frontAt = this.railway.track.move(front.position, front.halfLength).position;
    const calls = stoppingCalls(t);
    const stops = this.stopsFor(t, frontAt);
    const r: RunningTrain = {
      train: t,
      name: t.name,
      vehicles,
      driver: new Driver(this.railway, vehicles, { lineSpeed: t.lineSpeed, boxes: this.options.boxes, stops, clock: () => this.now, whistleAtSignals: t.kind === 'goods' || t.slow !== undefined, caution: this.options.caution, ...(t.slow ? { slow: t.slow } : {}) }),
      guard: t.kind === 'goods' ? new Guard(this.railway, vehicles.at(-1)!) : undefined,
      record: calls.map((call, i) => ({ call: { ...call, at: stops[i]!.at } })),
    };
    // Made up in a yard: it stands inside till its time, then whistles to come out.
    const yard = this.madeUpIn(t);
    if (yard) r.refuge = new Refuge(this.railway, vehicles, yard, t.calls[0]!.depart!, this.options.boxes, this.options.pilots?.get(yard.headshunt));
    this.running.push(r);
    this.events.push({ type: 'appeared', train: r });
  }

  /** Its driver's stops: its calls, the first, where it starts from a platform or yard, where it stands (`frontAt`). */
  private stopsFor(t: TimetabledTrain, frontAt: TrackPosition): Stop[] {
    return stoppingCalls(t).map((c, i) => ({
      name: c.name,
      // Starting from a platform: the train stands where it was put.
      at: i === 0 && t.enters.place === c.place ? frontAt : c.at!,
      dwell: c.depart === undefined ? 30 : i === 0 && t.enters.place === c.place ? 5 : 30,
      ...(c.depart !== undefined ? { depart: c.depart } : {}),
    }));
  }

  /**
   * The train's engine is still on the railway, on the train it worked in
   * before (by its diagram) and not yet gone: it can't be in two places.
   */
  private engineBusy(t: TimetabledTrain): boolean {
    const labels = new Set(t.formation.filter((c) => c.spec.traction).map((c) => c.label));
    return this.railway.vehicles.some((v) => labels.has(v.label));
  }

  /** No vehicle near where a train would come on. */
  private clear(start: TrackPosition): boolean {
    const { track } = this.railway;
    const spans: Array<{ seg: number; lo: number; hi: number }> = [];
    const collect = (dir: Direction, max: number) =>
      track.walk(start.seg, start.s, dir, max, (s) => void spans.push({ seg: s.seg, lo: Math.min(s.from, s.to), hi: Math.max(s.from, s.to) }));
    collect(start.dir, CLEAR_TO_START);
    collect((-start.dir) as Direction, 50);
    return !this.railway.vehicles.some((v) =>
      spans.some((s) => s.seg === v.position.seg && v.position.s + v.halfLength >= s.lo && v.position.s - v.halfLength <= s.hi),
    );
  }
}

/**
 * A train's description as the signalmen are told it. A pick-up goods's
 * ('main:pick-up') is for its engine away from its train, shunting a yard:
 * made up, it's a train on the main like any other, given as none.
 */
export function describeRunning(route: string | undefined, madeUp: boolean): string | undefined {
  return route === 'main:pick-up' && madeUp ? undefined : route;
}
