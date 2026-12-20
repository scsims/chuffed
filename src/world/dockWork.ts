import { BOGIE_BOLSTER, CONFLAT, FISH_VAN, importFor, OPEN_WAGON_12T, ORE_HOPPER, standingAtHome, worksEngine, type Cargo, type ConsistItem, type Railway, type TrackPosition, type Vehicle, type VehicleSpec } from '../sim';
import type { Docks } from './docks';
import type { WithDocks } from './network';
import { roadOf } from './places';
import type { ClearZone, CraneGang } from './dockShipping';
import { craneRoads, deckAt, hatchAt, hatchesOf, keelAt, type CraneRoad, type MooredShip } from './moorings';
import type { Rng } from './random';

/**
 * The work of the quays. Each has its electric cranes, on portals that
 * travel along the quay over the rails. The wagons a goods leaves are
 * worked one by one: what came for export is lifted out of them and down a
 * ship's hatch, and then what's come in off the ships is lifted into them,
 * two tons at a time, ready for the next goods to take away. With no wagons
 * to see to, the cranes work between the ships, the quayside and the narrow
 * boats.
 *
 * A crane moves as one does: it slews, luffs, hoists and travels each at no
 * more than its own speed, gathering way and slowing again, and what's on
 * the hook swings with it.
 */

/** The docks' own engine, and where she stands: at the end of the headshunt, facing out, her water column beside her. */
export function dockEngine(network: WithDocks): { spec: VehicleSpec; label: string; home: TrackPosition; at: TrackPosition } {
  const { spec, label } = worksEngine('docks', network.docks.name, 1 + (network.seed % 4));
  const home = roadOf(network.places.find((p) => p.kind === 'docks')!, 'Headshunt').at;
  return { spec, label, home, at: standingAtHome(network.track, home, spec) };
}

/** What stands on the siding behind the warehouses: coal for the ships' bunkers, and beyond it fish vans for the catch landed on the north quay. */
export function warehouseStock(docks: Pick<Docks, 'name'>): { coal: string[]; fish: string[] } {
  return { coal: [7, 9, 12].map((k) => `${docks.name} Bunkering ${k}`), fish: ['LMS 40108', 'LMS 40121', 'LMS 40156'] };
}

/** Put it there, a brake pinned down on each lot. */
export function standWarehouse(railway: Railway, docks: Docks): { coal: Vehicle[]; fish: Vehicle[] } {
  const { coal, fish } = warehouseStock(docks);
  const put = (s: number, spec: VehicleSpec, labels: string[]) => {
    const placed = railway.placeRake({ seg: docks.quays.warehouse, s, dir: 1 }, labels.map((l) => [spec, l]));
    placed[0]!.handBrakeOn = true;
    return placed;
  };
  const stood = { coal: put(60, OPEN_WAGON_12T, coal), fish: put(130, FISH_VAN, fish) };
  for (const v of stood.coal) {
    v.cargo = 'coal';
    v.load = v.spec.capacity;
  }
  return stood;
}

export const CRANE = {
  /** The jib: its foot's height above the quay and how far out from the middle, and its length, m. */
  foot: { y: 10.6, out: 2.2 },
  jib: 25,
  /** How far out the hook can be, m. */
  reach: { least: 10.4, most: 22.5 },
  /** Top speeds and how quickly they're got up: slewing, rad/s; luffing (out and in), hoisting and travelling, m/s. */
  slew: { v: 0.16, a: 0.05 },
  luff: { v: 0.7, a: 0.35 },
  hoist: { v: 0.95, a: 0.6 },
  travel: { v: 0.45, a: 0.15 },
  /** The hook's height going across, clear of a ship's rail and a man on a wagon, m. */
  carry: 8.5,
  /** A lift, kg. */
  lift: 2000,
  /** The nearest two can stand on their rails, m. */
  apart: 13,
} as const;

/** What's on the hook, for drawing. */
export type Sling = 'bales' | 'crates' | 'timber' | 'steel' | 'coal' | 'container';

interface Spot {
  x: number;
  y: number;
  z: number;
  /** A wagon there, whose load it changes. */
  wagon?: Vehicle;
  what: 'ship' | 'quay' | 'boat' | 'wagon';
}

interface Job {
  from: Spot;
  to: Spot;
  sling: Sling;
  mass: number;
  /** Where along the quay the crane stands for it. */
  at: number;
}

type Phase = 'idle' | 'travel' | 'to' | 'down' | 'hook' | 'up' | 'across' | 'lower' | 'land' | 'clear';

/** One motion at a speed it gathers and loses. */
class Motion {
  speed = 0;
  constructor(public at: number) {}
  /** Move towards a place; true once it's there. */
  to(target: number, limit: { v: number; a: number }, dt: number): boolean {
    const left = target - this.at;
    if (Math.abs(left) < 0.004 && Math.abs(this.speed) < 2 * limit.a * dt + 1e-6) {
      this.at = target;
      this.speed = 0;
      return true;
    }
    const want = Math.sign(left) * Math.min(limit.v, Math.sqrt(2 * limit.a * 0.9 * Math.abs(left)));
    this.speed += Math.max(-limit.a * dt, Math.min(limit.a * dt, want - this.speed));
    const step = this.speed * dt;
    // Not past it on the last step.
    if (Math.sign(step) === Math.sign(left) && Math.abs(step) >= Math.abs(left)) {
      this.at = target;
      this.speed = 0;
      return true;
    }
    this.at += step;
    return false;
  }
}

export class QuayCrane {
  phase: Phase = 'idle';
  readonly x: Motion;
  /** The jib's bearing in the docks' frame: 0 south, a quarter turn east; and the hook's distance out and height. */
  readonly slew: Motion;
  readonly out: Motion;
  readonly hook: Motion;
  /** What's on the hook. */
  load: Sling | null = null;
  /** How far the hook hangs out of plumb, in the docks' frame, m. */
  readonly sway = { x: 0, z: 0, vx: 0, vz: 0 };
  job: Job | null = null;
  private wait: number;
  private head = { x: 0, z: 0, vx: 0, vz: 0, set: false };
  /** The lifts it's made. */
  lifts = 0;

  constructor(
    readonly road: CraneRoad,
    x: number,
    rng: Rng,
  ) {
    this.x = new Motion(x);
    this.slew = new Motion((road.quay === 'north' ? 0 : Math.PI) + (rng() - 0.5));
    this.out = new Motion(13 + rng() * 6);
    this.hook = new Motion(CRANE.carry);
    this.wait = rng() * 40;
  }

  get z(): number {
    return this.road.z;
  }

  /** The jib's angle up from level, for how far out the hook is, rad. */
  get luff(): number {
    return Math.acos(Math.max(0, Math.min(1, (this.out.at - CRANE.foot.out) / CRANE.jib)));
  }

  /** Whether any of its motors is running, and whether it's hoisting or lowering. */
  get moving(): boolean {
    return Math.abs(this.x.speed) > 0.02 || Math.abs(this.slew.speed) > 0.01 || Math.abs(this.hook.speed) > 0.05;
  }

  /** The bearing and distance of a place from where it would stand. */
  private aim(s: Spot, x: number) {
    return { slew: Math.atan2(s.x - x, s.z - this.z), out: Math.hypot(s.x - x, s.z - this.z) };
  }

  begin(job: Job): void {
    this.job = job;
    this.phase = Math.abs(job.at - this.x.at) > 0.05 ? 'travel' : 'to';
  }

  /** Drop what it was to do, if nothing's on the hook. */
  giveUp(): void {
    if (this.load) return;
    this.job = null;
    this.phase = 'idle';
    this.wait = 5;
  }

  /** Its jib turned along the quay and luffed right up, out of a ship's way. */
  aside = false;

  standAside(dt: number): void {
    const along = Math.round(this.slew.at / Math.PI - 0.5) * Math.PI + Math.PI / 2;
    const slewed = this.slew.to(along, CRANE.slew, dt);
    const luffed = this.out.to(CRANE.reach.least, CRANE.luff, dt);
    const up = this.hook.to(CRANE.carry, CRANE.hoist, dt);
    this.aside = slewed && luffed && up;
  }

  /** Looking for something to do. */
  get free(): boolean {
    return this.phase === 'idle' && this.wait <= 0;
  }

  rest(seconds: number): void {
    this.wait = seconds;
  }

  update(dt: number): void {
    this.wait -= dt;
    const j = this.job;
    const across = (s: Spot) => {
      const a = this.aim(s, this.x.at);
      // The short way round.
      let target = a.slew;
      while (target - this.slew.at > Math.PI) target -= 2 * Math.PI;
      while (target - this.slew.at < -Math.PI) target += 2 * Math.PI;
      const slewed = this.slew.to(target, CRANE.slew, dt);
      const luffed = this.out.to(a.out, CRANE.luff, dt);
      return slewed && luffed;
    };
    if (j) {
      switch (this.phase) {
        case 'travel':
          this.hook.to(CRANE.carry, CRANE.hoist, dt);
          if (this.x.to(j.at, CRANE.travel, dt)) this.phase = 'to';
          break;
        case 'to':
          if (across(j.from)) this.phase = 'down';
          break;
        case 'down':
          if (this.hook.to(j.from.y, CRANE.hoist, dt)) {
            this.phase = 'hook';
            this.wait = 16;
          }
          break;
        case 'hook':
          if (this.wait > 0) break;
          if (j.from.wagon) j.from.wagon.load = Math.max(0, j.from.wagon.load - j.mass);
          this.load = j.sling;
          this.phase = 'up';
          break;
        case 'up':
          if (this.hook.to(CRANE.carry, CRANE.hoist, dt)) this.phase = 'across';
          break;
        case 'across':
          if (across(j.to)) this.phase = 'lower';
          break;
        case 'lower':
          if (this.hook.to(j.to.y, CRANE.hoist, dt)) {
            this.phase = 'land';
            this.wait = 11;
          }
          break;
        case 'land':
          if (this.wait > 0) break;
          if (j.to.wagon) j.to.wagon.load = Math.min(j.to.wagon.spec.capacity, j.to.wagon.load + j.mass);
          this.load = null;
          this.lifts++;
          this.phase = 'clear';
          break;
        case 'clear':
          if (this.hook.to(CRANE.carry, CRANE.hoist, dt)) {
            this.phase = 'idle';
            this.job = null;
            this.wait = 2;
          }
          break;
        case 'idle':
          break;
      }
    }
    this.swing(dt);
  }

  /** The hook on its rope: a pendulum hung from the jib's head. */
  private swing(dt: number): void {
    const x = this.x.at + Math.sin(this.slew.at) * this.out.at;
    const z = this.z + Math.cos(this.slew.at) * this.out.at;
    const h = this.head;
    if (!h.set || dt <= 0) {
      Object.assign(h, { x, z, set: true });
      return;
    }
    const vx = (x - h.x) / dt;
    const vz = (z - h.z) / dt;
    const rope = Math.max(3, CRANE.foot.y + CRANE.jib * Math.sin(this.luff) - this.hook.at);
    const k = 9.81 / rope;
    const s = this.sway;
    // (The load's still till the head drags it along; the driver and the air damp it.)
    s.vx += -(vx - h.vx) - (k * s.x + 0.35 * s.vx) * dt;
    s.vz += -(vz - h.vz) - (k * s.z + 0.35 * s.vz) * dt;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    Object.assign(h, { x, z, vx, vz });
  }
}

/** Two motions of the same wagon's: being emptied, then filled, then left for the goods to take. */
type Stage = 'unload' | 'load' | 'done';

const ROADS = ['north', 'warehouse', 'south'] as const;

/** How a wagon's load goes on the hook. */
function slingFor(v: Vehicle, cargo: Cargo): Sling {
  if (v.spec === CONFLAT) return 'container';
  if (cargo === 'coal' || v.spec === ORE_HOPPER) return 'coal';
  if (cargo === 'timber') return 'timber';
  if (cargo === 'steel') return 'steel';
  return v.spec === OPEN_WAGON_12T ? 'crates' : 'bales';
}

export class DockWork implements CraneGang {
  /** Where a ship's on the move: the cranes there stand clear of her. */
  keepClear: ClearZone[] = [];
  /** The ships lying at the quays. */
  moored: () => readonly MooredShip[] = () => this.docks.ships;
  readonly cranes: QuayCrane[] = [];
  /** Where each wagon left on the quays is in being turned round. */
  private readonly stages = new Map<Vehicle, { stage: Stage; cargo: Cargo; target: number }>();
  private look = 0;
  /** Standing on each quay's roads now, with where in the docks' frame. */
  private standing: Array<{ v: Vehicle; x: number; z: number; quay: 'north' | 'south' }> = [];

  constructor(
    readonly railway: Railway,
    readonly docks: Docks,
    private readonly rng: Rng,
    /** What stands on the north quay to begin with, loaded: van first. */
    waiting: ConsistItem[] = [],
    /** How busy the docks are now, 0–1. */
    private readonly busy: () => number = () => 1,
  ) {
    for (const road of craneRoads(docks)) {
      for (let i = 0; i < road.count; i++) {
        const x = road.x0 + ((road.x1 - road.x0) * (i + 0.5)) / road.count;
        this.cranes.push(new QuayCrane(road, x, rng));
      }
    }
    if (waiting.length) {
      const stand = docks.working.roads[0]!.stand;
      const placed = railway.placeRake({ ...stand, dir: -stand.dir as 1 | -1 }, waiting.map((c) => [c.spec, c.label]));
      placed.forEach((v, i) => {
        v.load = v.spec.capacity * waiting[i]!.load;
        v.cargo = waiting[i]!.cargo ?? v.cargo;
        if (v.spec.kind === 'brake-van') v.handBrakeOn = true;
        this.stages.set(v, { stage: 'done', cargo: v.cargo, target: v.load });
      });
    }
  }

  private inWay(c: QuayCrane, x: number): boolean {
    return this.keepClear.some((z) => z.quay === c.road.quay && x > z.x0 && x < z.x1);
  }

  get clear(): boolean {
    return this.cranes.every((c) => (c.aside || !this.inWay(c, c.x.at)) && (!c.job || !this.inWay(c, c.job.at)));
  }

  working(zone: ClearZone): boolean {
    return this.standing.some((s) => s.quay === zone.quay && s.x > zone.x0 && s.x < zone.x1 && this.stages.get(s.v)?.stage !== 'done');
  }

  /** Whether everything on the quays is ready to go. */
  get ready(): boolean {
    return this.standing.every(({ v }) => v.spec.capacity <= 0 || this.stages.get(v)?.stage === 'done');
  }

  /** A place in the world, in the docks' frame. */
  private local(p: { x: number; z: number }): { x: number; z: number } {
    const { x, z, heading } = this.docks.origin;
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    return { x: (p.x - x) * c + (p.z - z) * s, z: -(p.x - x) * s + (p.z - z) * c };
  }

  update(dt: number): void {
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 2;
      this.watch();
    }
    for (const c of this.cranes) {
      // A wagon it was to work gone, or moving: it's left alone.
      const wagon = c.job?.from.wagon ?? c.job?.to.wagon;
      if (wagon && !this.standing.some((s) => s.v === wagon)) {
        if (!c.load) c.giveUp();
        else if (c.job!.to.wagon) c.job!.to = this.quaySpot(c, c.x.at);
      }
      // A ship on the move by it: what's on the hook is seen to, then the jib's turned out of her way.
      if (this.keepClear.length && (this.inWay(c, c.x.at) || (c.job && this.inWay(c, c.job.at)))) {
        if (c.job && !c.load && c.phase !== 'clear') c.giveUp();
        if (!c.job) c.standAside(dt);
      } else {
        c.aside = false;
        if (c.free) this.find(c);
      }
      c.update(dt);
    }
  }

  /** What's standing on the quays by itself, and any stranger among it to be emptied. */
  private watch(): void {
    const { quays } = this.docks;
    this.standing = [];
    for (const road of ROADS) {
      for (const v of this.railway.vehicles) {
        if (v.position.seg !== quays[road] || Math.abs(v.velocity) > 0.02 || v.spec.capacity <= 0) continue;
        if (v.engine || v.spec.kind === 'tender' || v.spec.kind === 'brake-van') continue;
        if (this.railway.coupledSet(v).some((x) => x.engine)) continue;
        const p = this.local(this.railway.bodyPose(v));
        this.standing.push({ v, ...p, quay: road === 'south' ? 'south' : 'north' });
        // What waits on the warehouse siding belongs there: it's not the quay cranes'.
        if (!this.stages.has(v)) this.stages.set(v, road === 'warehouse' ? { stage: 'done', cargo: v.cargo, target: v.load } : { stage: 'unload', cargo: v.cargo, target: 0 });
      }
    }
    for (const v of this.stages.keys()) if (!this.railway.vehicles.includes(v) || this.railway.coupledSet(v).some((x) => x.engine)) this.stages.delete(v);
  }

  /** A place on the quayside by a crane, to set a load down or pick one up. */
  private quaySpot(c: QuayCrane, x: number): Spot {
    const side = this.rng() < 0.5 ? -1 : 1;
    const z = c.road.quay === 'north' ? this.docks.roads.warehouse - 2.9 : this.docks.roads.south + 3.2;
    return { x: x + side * 11.5, y: 1.4, z, what: 'quay' };
  }

  /** The hatches and boats a crane could reach from a place. */
  private afloat(c: QuayCrane, x: number): Spot[] {
    const within = (s: Spot) => {
      const d = Math.hypot(s.x - x, s.z - c.z);
      return d >= CRANE.reach.least && d <= CRANE.reach.most;
    };
    const ships = this.moored().filter((s) => s.quay === c.road.quay).flatMap((s) =>
      hatchesOf(s.spec).map((u): Spot => ({ ...hatchAt(s, u), y: keelAt(s.spec) + deckAt(s.spec, u) - 1.2, what: 'ship' })),
    );
    const boats = this.docks.boats.filter((b) => b.quay === c.road.quay).map((b): Spot => ({ x: b.x + (b.west ? -2 : 2), z: b.z, y: this.docks.waterLevel + 1.6, what: 'boat' }));
    return [...ships, ...boats].filter(within);
  }

  /** Whether a crane could stand at a place, with the others where they are and where they're going. */
  private room(c: QuayCrane, x: number): boolean {
    if (x < c.road.x0 + 3 || x > c.road.x1 - 3 || this.inWay(c, x)) return false;
    const [lo, hi] = [Math.min(x, c.x.at) - CRANE.apart, Math.max(x, c.x.at) + CRANE.apart];
    return this.cranes.every((o) => {
      if (o === c || o.road !== c.road) return true;
      const there = [o.x.at, o.job?.at ?? o.x.at];
      return there.every((p) => p <= lo || p >= hi);
    });
  }

  /** Something for a crane to do: a wagon to empty or fill, else work between ship, quay and boat. */
  private find(c: QuayCrane): void {
    const taken = new Set(this.cranes.flatMap((o) => (o === c || !o.job ? [] : [o.job.from.wagon, o.job.to.wagon])));
    let best: { job: Job; far: number } | null = null;
    for (const { v, x, z, quay } of this.standing) {
      if (quay !== c.road.quay || taken.has(v)) continue;
      const s = this.stages.get(v)!;
      if (s.stage === 'unload' && v.load < 1) {
        const k = Math.abs([...v.label].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)) % 97;
        const next = importFor(v.spec, v.label, k);
        Object.assign(s, { stage: next.load > 0 ? 'load' : 'done', cargo: next.cargo, target: v.spec.capacity * next.load });
        v.cargo = next.cargo;
      }
      if (s.stage === 'load' && v.load >= s.target - 1) s.stage = 'done';
      if (s.stage === 'done') continue;
      // Goods in a van go over the platform beside it; into an open wagon, straight in.
      const open = v.spec === OPEN_WAGON_12T || v.spec === CONFLAT || v.spec === BOGIE_BOLSTER || v.spec === ORE_HOPPER;
      const spot: Spot = { x, z: open ? z : z + (quay === 'north' ? 2.4 : -2.2), y: open ? 2.4 : 1.4, wagon: v, what: 'wagon' };
      for (let d = 10.6; d <= 21; d += 0.8) {
        for (const at of [x - d, x + d]) {
          const far = Math.abs(at - c.x.at);
          if (best && far >= best.far) continue;
          if (Math.hypot(spot.x - at, spot.z - c.z) < CRANE.reach.least || !this.room(c, at)) continue;
          const hold = this.afloat(c, at)[0];
          const other = hold ?? this.quaySpot(c, at);
          // (A little further's worth it, to work straight into the ship.)
          const cost = far + (hold ? 0 : 25);
          if (best && cost >= best.far) continue;
          const mass = Math.min(CRANE.lift, s.stage === 'unload' ? v.load : s.target - v.load);
          const sling = slingFor(v, s.cargo);
          best = { job: s.stage === 'unload' ? { from: spot, to: other, sling, mass, at } : { from: other, to: spot, sling, mass, at }, far: cost };
        }
      }
    }
    if (best) {
      c.begin(best.job);
      return;
    }
    // No wagons for it. Idle a while, the longer the quieter it is; then something between ship and shore.
    if (this.rng() > 0.75 * this.busy()) {
      c.rest(20 + this.rng() * 70);
      return;
    }
    const at = c.x.at;
    const places = this.afloat(c, at);
    if (!places.length) {
      // Nothing under its jib: along the quay to where there is.
      const to = at + (this.rng() - 0.5) * 120;
      if (this.room(c, to) && this.afloat(c, to).length) this.start(c, to);
      else c.rest(10 + this.rng() * 30);
      return;
    }
    this.start(c, at);
  }

  private start(c: QuayCrane, at: number): void {
    const places = this.afloat(c, at);
    const a = places[Math.floor(this.rng() * places.length)]!;
    const boat = places.find((p) => p.what === 'boat');
    const ship = places.find((p) => p.what === 'ship');
    // Out of a ship into a narrow boat, or back, where one lies by the other.
    const b = boat && ship && this.rng() < 0.6 ? (a.what === 'boat' ? ship : boat) : this.quaySpot(c, at);
    const kinds: Sling[] = ['bales', 'crates', 'bales', 'timber', 'coal'];
    const [from, to] = this.rng() < 0.5 ? [a, b] : [b, a];
    c.begin({ from, to, sling: kinds[Math.floor(this.rng() * kinds.length)]!, mass: CRANE.lift, at });
  }
}
