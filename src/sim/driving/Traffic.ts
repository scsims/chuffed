import { AutoFireman } from '../steam/AutoFireman';
import type { Railway } from '../rolling/Railway';
import { FOWLER_4P_TANK, LMS_BRAKE_THIRD, LMS_THIRD } from '../rolling/stock';
import type { Vehicle, VehicleSpec } from '../rolling/Vehicle';
import type { SignalBox } from '../signalling/SignalBox';
import type { Direction, TrackPosition } from '../track/Track';
import { Driver, type Stop } from './Driver';
import { MPH } from '../units';

/**
 * The passenger service: stopping trains along each line on a regular
 * interval. Each train comes on at the start of its line (as if from the
 * rest of the railway beyond the city), calls at every station, and goes
 * off again at the far end. Trains only appear and vanish out of the
 * observer's sight, and only on a clear line.
 */

export interface ServiceRoute {
  /** "Down" or "Up". */
  name: string;
  /** Where the rear of the train starts, facing the way it runs. */
  start: TrackPosition;
  stops: Stop[];
  /** Seconds from the start of play to the first train, and between trains. */
  first: number;
  interval: number;
}

export interface PassengerTrain {
  name: string;
  route: ServiceRoute;
  /** Front first. */
  vehicles: Vehicle[];
  driver: Driver;
}

export type TrafficEvent = { type: 'appeared'; train: PassengerTrain } | { type: 'gone'; train: PassengerTrain };

export interface TrafficOptions {
  boxes: SignalBox[];
  routes: ServiceRoute[];
  /** m/s; 45 mph by default, about right for a suburban line through a city. */
  lineSpeed?: number;
}

/** A four-coach suburban set and its engine, rear first. */
const SET: VehicleSpec[] = [LMS_BRAKE_THIRD, LMS_THIRD, LMS_THIRD, LMS_BRAKE_THIRD, FOWLER_4P_TANK];
/** Trains appear and vanish only this far from the observer, m: beyond the smog. */
const OUT_OF_SIGHT = 470;
/** Clear line wanted ahead of a train coming on, m. */
const CLEAR_TO_START = 400;
/** A train this near the buffers at the end of its run is taken off once out of sight, m. */
const END_OF_RUN = 650;
const MAX_TRAINS_PER_ROUTE = 2;
const RETRY = 5;

export class Traffic {
  readonly trains: PassengerTrain[] = [];
  private time = 0;
  private readonly due = new Map<ServiceRoute, number>();
  private events: TrafficEvent[] = [];
  private count = 0;
  private readonly lineSpeed: number;

  constructor(
    readonly railway: Railway,
    readonly options: TrafficOptions,
  ) {
    for (const r of options.routes) this.due.set(r, r.first);
    this.lineSpeed = options.lineSpeed ?? 45 * MPH;
  }

  drainEvents(): TrafficEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Call each frame, before the railway steps. `observer` is where the
   * player is looking from (null: nobody's watching).
   */
  update(dt: number, observer: { x: number; z: number } | null): void {
    this.time += dt;
    const unseen = (p: { x: number; z: number }) => !observer || Math.hypot(p.x - observer.x, p.z - observer.z) > OUT_OF_SIGHT;

    for (const route of this.options.routes) {
      const due = this.due.get(route)!;
      if (this.time < due) continue;
      const running = this.trains.filter((t) => t.route === route).length;
      if (running < MAX_TRAINS_PER_ROUTE && unseen(this.railway.track.poseAt(route.start)) && this.clear(route.start)) {
        this.start(route);
        this.due.set(route, due + route.interval);
      } else {
        this.due.set(route, this.time + RETRY);
      }
    }

    for (const train of [...this.trains]) {
      train.driver.update(dt);
      const link = this.railway.neighbourAt(train.vehicles[0]!, 'front', END_OF_RUN);
      const atEnd = link !== undefined && link.b === null && link.gap < END_OF_RUN;
      if (atEnd && train.driver.nextStop === null && train.vehicles.every((v) => unseen(this.railway.bodyPose(v)))) {
        this.railway.removeVehicles(train.vehicles);
        this.trains.splice(this.trains.indexOf(train), 1);
        this.events.push({ type: 'gone', train });
      }
    }
  }

  private start(route: ServiceRoute): void {
    const n = this.count++;
    const engineNumber = 2300 + ((n * 37) % 125);
    const labels = [`LMS ${16000 + n * 4}`, `LMS ${12500 + n * 4}`, `LMS ${12501 + n * 4}`, `LMS ${16001 + n * 4}`, `LMS ${engineNumber}`];
    const placed = this.railway.placeRake(route.start, SET.map((spec, i) => [spec, labels[i]!] as [VehicleSpec, string]));
    for (const v of placed) v.load = v.spec.capacity * 0.35;
    const vehicles = placed.reverse();
    const engine = vehicles[0]!;
    engine.autoFireman = new AutoFireman();
    const last = route.stops[route.stops.length - 1];
    const name = `${route.name} stopping train${last ? ` to ${last.name}` : ''}`;
    const driver = new Driver(this.railway, vehicles, { lineSpeed: this.lineSpeed, boxes: this.options.boxes, stops: route.stops });
    const train: PassengerTrain = { name, route, vehicles, driver };
    this.trains.push(train);
    this.events.push({ type: 'appeared', train });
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
