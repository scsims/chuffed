import type { Railway } from '../rolling/Railway';
import type { Cargo, Vehicle, VehicleSpec } from '../rolling/Vehicle';
import type { PointsId, TrackPosition } from '../track/Track';
import { CLEAR_OF_TOES, LineShunter, LONG_MOVES, type ShuntingStep } from './LineShunter';

/**
 * An engine on a large works's internal railway, which the main line's
 * trains never see: rakes of the works's own wagons carried about between
 * its roads all day, coal from a pit to the washery, say, and the dirt from
 * there to the tip.
 *
 * The railway's a line with dead-end roads off it, all of them opening the
 * same way (west, along the works), so the engine always has its rake to
 * the east of it: drawn out clear of the points, then pushed into the road
 * it's for. A rake's filled or emptied where it stands, wagon by wagon; the
 * engine waits with it while it's emptied, and leaves it to be filled.
 */

/** A road of the works's railway. */
export interface InternalRoad {
  name: string;
  /** Just short of its buffers, facing them. */
  stand: TrackPosition;
  /** How the points lie for it, all the way from the line's far end. */
  points: Array<[PointsId, 'normal' | 'reverse']>;
  /** The points where its group of roads leave the line: the engine and all it has draw out west of these to get to another. */
  group: PointsId;
}

export interface InternalRake {
  /** The road it's filled on, where it belongs. */
  home: string;
  /** Where it's taken to be emptied. */
  to: string;
  labels: string[];
  cargo: Cargo;
  /** Its wagons, if not the works's ordinary ones. */
  wagon?: VehicleSpec;
  /** Filling each wagon, and emptying it, if not the usual, s. */
  fill?: number;
  empty?: number;
  /** Emptied by tipping each over. */
  tips?: boolean;
}

export interface InternalRailwaySpec {
  roads: InternalRoad[];
  rakes: InternalRake[];
  /** The road the engine stands on between jobs. */
  engineRoad: string;
  /** The staithe she's coaled from on the way in to it, and how near it she's to stand, m. */
  coal?: { x: number; z: number; reach: number };
  /** How long he stands between rounds, if not the usual, s. */
  rest?: number;
}

/** Filling a wagon, and emptying one, s. */
const FILL = 150;
const EMPTY = 60;
/** How far over a ladle's tipped, rad; and the parts of its time it takes to go over, and to come back up. */
const POUR = { angle: 1.75, over: 0.3, back: 0.2 };
/** He stands a while between rounds, s. */
const REST = 4 * 60;
/** A trip with a rake, there and back, not done in this long, s, is finished at a stroke. */
export const INTERNAL_LIMIT = 45 * 60;

export interface Rake {
  spec: InternalRake;
  vehicles: Vehicle[];
  /** Being filled or emptied: how much each wagon's to have, as a fraction of what it holds. */
  working: 'filling' | 'emptying' | null;
  /** How long the wagon being tipped has been at it, s. */
  tipping: number;
}

/** The rakes of a works's own railway, and its men who fill and empty them where they stand. */
export class InternalRakes {
  readonly rakes: Rake[];

  constructor(
    readonly railway: Railway,
    readonly spec: InternalRailwaySpec,
    wagon: VehicleSpec,
  ) {
    // Each rake on its own road, full.
    this.rakes = spec.rakes.map((r) => {
      const stand = spec.roads.find((x) => x.name === r.home)!.stand;
      const its = r.wagon ?? wagon;
      const length = r.labels.length * (its.lengthOverBuffers + its.couplingSlack / 2);
      const vehicles = railway.placeRake(railway.track.move(stand, -length).position, r.labels.map((l) => [its, l]));
      for (const v of vehicles) {
        v.load = v.spec.capacity;
        v.cargo = r.cargo;
      }
      vehicles[0]!.handBrakeOn = true;
      return { spec: r, vehicles, working: null, tipping: 0 };
    });
  }

  /** The wagons filled or emptied one after another from the far end, as they come under the chutes. */
  handle(r: Rake, dt: number): void {
    if (!r.working) return;
    if (r.working === 'emptying' && r.spec.tips) return this.pour(r, dt);
    const filling = r.working === 'filling';
    const w = [...r.vehicles].reverse().find((v) => (filling ? v.load < v.spec.capacity : v.load > 0));
    if (!w) {
      r.working = null;
      return;
    }
    const step = (w.spec.capacity * dt) / (filling ? (r.spec.fill ?? FILL) : (r.spec.empty ?? EMPTY));
    w.load = Math.max(0, Math.min(w.spec.capacity, w.load + (filling ? step : -step)));
  }

  /** Ladles tipped one after another from the far end: each over, its load poured out of it, and up again. */
  private pour(r: Rake, dt: number): void {
    const w = [...r.vehicles].reverse().find((v) => v.load > 0 || v.tilt > 0);
    if (!w) {
      r.working = null;
      return;
    }
    const all = r.spec.empty ?? EMPTY;
    r.tipping += dt;
    const u = r.tipping / all;
    const smooth = (k: number) => k * k * (3 - 2 * k);
    w.tilt = POUR.angle * smooth(Math.min(1, u / POUR.over)) * smooth(Math.max(0, Math.min(1, (1 - u) / POUR.back)));
    // It runs once the lip's well down, and has all gone before it comes up.
    const from = POUR.over * 0.6;
    if (u > from) w.load = Math.max(0, Math.min(w.load, w.spec.capacity * (1 - (u - from) / (1 - POUR.back - from))));
    if (u >= 1) {
      w.load = 0;
      w.tilt = 0;
      r.tipping = 0;
    }
  }
}

export class InternalPilot extends LineShunter {
  phase: 'home' | 'working' = 'home';
  /** Trips finished at a stroke. */
  snaps = 0;
  /** Trips done, by rake. */
  readonly trips: number[];
  readonly rakes: Rake[];
  private readonly stock: InternalRakes;
  private readonly roads: Map<string, InternalRoad>;
  private at: InternalRoad;
  private next = 0;
  private time = 0;

  constructor(
    railway: Railway,
    readonly spec: InternalRailwaySpec,
    wagon: VehicleSpec,
    engineSpec: VehicleSpec,
    label: string,
  ) {
    const roads = new Map(spec.roads.map((r) => [r.name, r]));
    const home = roads.get(spec.engineRoad)!;
    super(railway, { from: spec.roads[0]!.group, to: spec.roads.at(-1)!.stand, home: home.stand, engine: engineSpec, label });
    this.roads = roads;
    this.at = home;
    this.setFor(home);
    this.trips = spec.rakes.map(() => 0);
    this.stock = new InternalRakes(railway, spec, wagon);
    this.rakes = this.stock.rakes;
  }

  /** The points as they lie after he's gone in to a road: so that he can come out again. */
  private setFor(road: InternalRoad): void {
    for (const [id, s] of road.points) this.railway.track.setPoints(id, s);
  }

  /** Everything of the works's own here: the engine and its wagons. */
  owns(v: Vehicle): boolean {
    return v === this.engine || this.rakes.some((r) => r.vehicles.includes(v));
  }

  update(dt: number): void {
    for (const r of this.rakes) this.stock.handle(r, dt);
    this.time += dt;
    if (this.phase === 'home') {
      this.hands.stand();
      const rake = this.rakes[this.next]!;
      if (this.time > (this.spec.rest ?? REST) && !rake.working) this.begin(rake);
      return;
    }
    if (this.time > INTERNAL_LIMIT) return this.snap();
    this.work(dt);
  }

  /** Points and moves to get from where he is to `road`, pushing whatever he has in to `left` from the stand. */
  private go(road: InternalRoad): ShuntingStep[] {
    const from = this.at;
    this.at = road;
    if (from === road) return [];
    const toe = Math.min(...[from, road].map((r) => this.x(this.outOf(r.group))));
    return [
      { kind: 'run', left: () => this.east(this.set) - toe + CLEAR_OF_TOES, top: LONG_MOVES },
      { kind: 'set', points: road.points },
    ];
  }

  private begin(rake: Rake): void {
    const home = this.roads.get(rake.spec.home)!;
    const to = this.roads.get(rake.spec.to)!;
    const stand = this.roads.get(this.spec.engineRoad)!;
    const into = (road: InternalRoad): ShuntingStep => ({ kind: 'run', left: () => this.east(this.set) - this.x(road.stand), top: LONG_MOVES });
    this.steps = [
      ...this.go(home),
      { kind: 'couple' },
      // To be emptied, and waited for.
      ...this.go(to),
      into(to),
      { kind: 'do', act: () => void (rake.working = 'emptying') },
      { kind: 'until', done: () => rake.working === null },
      // Back where they belong, and left to be filled.
      ...this.go(home),
      into(home),
      { kind: 'do', act: () => this.leave(rake) },
      ...this.go(stand),
      into(stand),
      { kind: 'do', act: () => this.home() },
    ];
    this.phase = 'working';
    this.restart();
    this.time = 0;
  }

  private leave(rake: Rake): void {
    this.railway.uncouple(this.engine, 'rear');
    rake.vehicles[0]!.handBrakeOn = true;
    rake.working = 'filling';
    this.trips[this.rakes.indexOf(rake)]!++;
  }

  private home(): void {
    this.replenish();
    this.phase = 'home';
    this.steps = [];
    this.time = 0;
    this.next = (this.next + 1) % this.rakes.length;
  }

  /** Gone wrong: the rake he was at put back where it belongs, empty, to be filled; and himself at home. */
  snap(): void {
    const r = this.railway;
    const rake = this.rakes[this.next]!;
    r.uncouple(this.engine, 'front');
    r.uncouple(this.engine, 'rear');
    r.teleport(rake.vehicles, r.track.move(this.roads.get(rake.spec.home)!.stand, -r.layLength(rake.vehicles)).position);
    for (let i = 0; i < rake.vehicles.length - 1; i++) r.couple(rake.vehicles[i]!, 'front');
    for (const v of rake.vehicles) v.load = v.tilt = 0;
    rake.tipping = 0;
    rake.vehicles[0]!.handBrakeOn = true;
    rake.working = 'filling';
    this.putHome();
    this.at = this.roads.get(this.spec.engineRoad)!;
    this.setFor(this.at);
    this.snaps++;
    this.home();
  }
}
