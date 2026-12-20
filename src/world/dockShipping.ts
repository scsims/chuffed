import type { Vec2 } from './city';
import { DOCK, dockToWorld, type Docks } from './docks';
import { Tug, type Tow } from './dockTug';
import { shipIdentity, type MooredShip, type ShipSpec } from './moorings';
import { mulberry32, range, type Rng } from './random';

/**
 * The docks' ships coming and going: warped out of their berths on their
 * ropes, through the channel with the quay road's bridge swung, round in the
 * river with the tug's help, and away down it to the sea, the road bridges
 * opening for them; and others in to take their place. One's on the move at
 * a time, and the cranes stand clear of her while she's by the quays.
 */

/** A place on a route: along and across from the basin's west end in the docks' frame, m, and how her keel lies, degrees from along the line. */
type Knot = readonly [number, number, number];

interface Berth {
  quay: 'north' | 'south';
  /** The longest ship it takes, m. */
  most: number;
  /** A coaster's berth. */
  aft: boolean;
  /** The way from it to the channel's mouth, past the longest ships at the others. */
  route: Knot[];
}

/**
 * The berths, in the order of `Docks.ships`, and the routes: worked out for
 * the longest ship each takes to keep the most room there is (over a metre)
 * from the quays, the other berths, the boats and the bridge swung open.
 */
const BERTHS: Berth[] = [
  { quay: 'north', most: 96, aft: false, route: [[64, 56, 0], [71.5, 60.8, 0], [79.4, 65.1, 0], [87.6, 68.5, 0], [96.2, 70.9, 0], [105, 72.6, 0], [113.9, 73.7, 0], [122.8, 74.4, 0], [131.7, 74.8, 0], [140.7, 74.9, 0], [149.6, 75, 0], [158.5, 75, 0], [167.5, 75, 0], [176.4, 75, 0], [185.4, 75, 0], [194.3, 75, 0], [203.2, 75, 0], [212.2, 75, 0], [221.1, 75, 0], [230.1, 75.1, 0.2], [239, 75.5, 0.9], [247.7, 76.4, 2.6], [256, 78.1, 6.1], [263.5, 80.2, 11.3], [270.2, 82.6, 17.8], [276.2, 85, 25.1], [281.9, 87.5, 32.8], [287.3, 89.9, 40.8], [292.5, 92.5, 48.9], [297.7, 95.2, 57], [302.9, 98, 65], [307.7, 101.9, 72.7], [311.4, 108.1, 78.9], [314.6, 115.2, 84.2], [316.6, 123.4, 87.6], [317.5, 132.1, 89.2], [317.9, 141.1, 89.8], [318, 150, 90]] },
  { quay: 'north', most: 82, aft: false, route: [[196, 55, 0], [203.7, 59.7, 1], [211.7, 63.7, 2], [220.2, 66.9, 3], [228.9, 69, 4.2], [237.8, 70.5, 5.7], [246.6, 71.9, 7.8], [255.1, 73.8, 11.1], [263.1, 76.1, 15.8], [270.6, 78.8, 21.9], [277.4, 81.8, 28.9], [283.8, 85.1, 36.6], [289.8, 88.7, 44.6], [295.5, 92.5, 52.8], [300.8, 96.9, 60.9], [305.8, 102, 68.8], [310.2, 108, 76], [313.7, 115.1, 82], [316, 123.2, 86.3], [317.3, 132, 88.6], [317.8, 141, 89.6], [318, 150, 90]] },
  { quay: 'south', most: 52, aft: true, route: [[48, 97, 0], [55.5, 91.8, 0], [63.2, 87.2, 0], [71.5, 83.5, 0], [80.2, 81, 0], [89.2, 79.4, 0], [98.1, 78.1, 0], [107.2, 77.2, 0], [116.2, 76.5, 0], [125.2, 76, 0], [134.3, 75.6, 0], [143.4, 75.3, 0], [152.4, 75.2, 0], [161.5, 75.1, 0], [170.6, 75, 0], [179.6, 75, 0], [188.7, 75, 0], [197.8, 75, 0], [206.8, 75, 0.2], [215.9, 75.1, 0.4], [225, 75.2, 0.8], [234, 75.6, 1.5], [243.1, 76.3, 2.5], [252, 77.3, 4.5], [260.9, 78.5, 7.9], [269.4, 80.2, 13.4], [277.5, 82.6, 20.8], [284.9, 86.1, 29.5], [291.6, 90.5, 38.7], [297.7, 95.7, 48.1], [303.1, 101.6, 57.3], [307.9, 108.2, 66.3], [311.8, 115.4, 74.5], [314.7, 123.4, 81.2], [316.6, 132, 85.9], [317.5, 141, 88.6], [318, 150, 90]] },
  { quay: 'south', most: 88, aft: false, route: [[175, 95, 0], [183.3, 91, 0], [191.9, 87.7, 0], [200.8, 85.6, 0], [209.9, 84.5, 0], [219.1, 84.1, 0], [228.3, 84, 0.2], [237.5, 84, 0.8], [246.6, 84.1, 2.5], [255.3, 84.3, 6.1], [263.4, 84.8, 11.7], [270.7, 85.6, 18.8], [277.4, 86.9, 26.8], [283.7, 88.6, 35.2], [289.7, 90.9, 43.9], [295.4, 93.8, 52.5], [300.8, 97.3, 61], [305.8, 101.8, 69.1], [310.3, 107.4, 76.6], [313.9, 114.4, 82.7], [316.2, 122.7, 86.8], [317.4, 131.7, 88.9], [317.8, 140.8, 89.7], [318, 150, 90]] },
];
/** From the channel's mouth round to lie along the river: for a ship that's come out bows first, and stern first, so as to head for the sea. */
const AHEAD: Knot[] = [[318, 150, 90], [317.7, 159.2, 90.5], [317, 168.4, 91.9], [315.6, 177.1, 94.9], [313.6, 185.2, 99.7], [311.4, 192.6, 105.7], [309.8, 196.8, 115.3], [308.6, 200.1, 125.5], [307.7, 202.4, 136.1], [307.3, 203.8, 147], [307.1, 204.5, 158], [307, 204.9, 169], [307, 205, 180]];
const ASTERN: Knot[] = [[318, 150, 90], [318.8, 159, 88.9], [320.2, 167.8, 86.6], [322.6, 175.9, 82.6], [325.7, 183, 76.9], [329, 189.2, 70.1], [332.4, 195, 62.8], [334.5, 198.5, 53.2], [336, 201.2, 43], [337.1, 203.1, 32.4], [337.6, 204.2, 21.7], [337.9, 204.7, 10.8], [338, 205, 0]];

/** Her speed on her ropes (her ends', as she's turned), and under steam in the river, m/s; and how gently she gathers and loses it, m/s². */
const WARPING = 0.7;
const STEAMING = 3.2;
const WAY = 0.02;
/** Her ropes let go, or made fast, s. */
const ROPES = 60;
/** A bridge swung, s; and how long before she gets there it's asked for. */
const SWING = 70;
const ASK = SWING + 25;
/** Cranes this near her hull stand clear of her, m; and those by the turn into the channel, from here on from the basin's west end. */
const CLEAR = 25;
const CORNER = 248;
/** Between one ship and the next, s; and to the first. */
const BETWEEN = [8 * 60, 20 * 60] as const;
const FIRST = [4 * 60, 9 * 60] as const;
/** None begins to move this long before one that's booked to sail, s; which waits this long past her time for her coal. */
const BEFORE_BOOKED = 50 * 60;
const PATIENCE = 20 * 60;
/** Ships come and go only this far from the observer, m. */
const OUT_OF_SIGHT = 520;

/** Somewhere along a quay that's to be kept clear by its cranes. */
export interface ClearZone {
  quay: 'north' | 'south';
  x0: number;
  x1: number;
}

/** What the cranes do for the ships. */
export interface CraneGang {
  keepClear: ClearZone[];
  /** Whether they're out of the way. */
  readonly clear: boolean;
  /** Whether there's a wagon there still to be worked. */
  working(zone: ClearZone): boolean;
}

/** A road bridge that opens: shut at 0, right open at 1. */
export class RoadSwing {
  turn = 0;
  wanted = false;
  update(dt: number): void {
    this.turn = Math.min(1, Math.max(0, this.turn + ((this.wanted ? 1 : -1) * dt) / SWING));
  }
}

/** One of the docks' ships. `x`, `z` and `west` are how she lies in her berth. */
export interface DockShip extends MooredShip {
  id: number;
  /** Where she's berthed, or was or will be; null out at sea. */
  berth: number | null;
  /** At sea, on the move, or made fast. */
  state: 'away' | 'moving' | 'moored';
  /** Her place in the world, and her head. */
  pose: { x: number; z: number; heading: number };
}

interface Point {
  x: number;
  z: number;
  heading: number;
  /** How far on it is, a turn counted as her ends' way, m. */
  s: number;
}

interface Gate {
  bridge: RoadSwing;
  /** She waits here till it's open, and it can shut once she's here. */
  hold: number;
  clear: number;
}

interface Movement {
  ship: DockShip;
  berth: number;
  way: 'out' | 'in';
  points: Point[];
  /** Where she changes from her ropes and the tug to steam, or back; and where the channel ends and she's out in the river. */
  change: number;
  river: number;
  gates: Gate[];
  zones: ClearZone[];
  /** How far on she is, m, and her speed. */
  s: number;
  speed: number;
  /** Waiting for the cranes; seeing to the ropes; on her way; made fast, or gone. */
  stage: 'cranes' | 'cast off' | 'under way' | 'make fast';
  timer: number;
}

/** A ship booked to sail: from which berth, when, and whether she has all she's waiting for. */
export interface Sailing {
  berth: number;
  at: number;
  ready?: () => boolean;
}

/** Her name as it's written, rather than as it's painted. */
export const shipName = (s: { name: string }) => s.name.toLowerCase().replace(/\b[a-z]/g, (c, i: number, all: string) => (/^of\b/.test(all.slice(i)) ? c : c.toUpperCase()));

export class DockShipping {
  readonly fleet: DockShip[];
  readonly quayBridge = new RoadSwing();
  /** The road bridges over the river on the way to the sea, in the order of the network's that open for these ships. */
  readonly riverBridges: Array<{ bridge: RoadSwing; x: number; z: number }>;
  readonly tug: Tug;
  movement: Movement | null = null;
  /** How many have come or gone. */
  moved = 0;
  private readonly rng: Rng;
  private next: number;
  private lastBerth = -1;
  private sailing: Sailing | null;
  private news: string[] = [];
  private readonly river: Point[];

  constructor(
    private readonly docks: Docks,
    /** The road bridges that open. */
    bridges: Vec2[],
    private readonly cranes: CraneGang,
    seed: number,
    now: number,
    sailing: Sailing | null = null,
  ) {
    this.rng = mulberry32((seed ^ 0x3a11) >>> 0);
    this.next = now + range(this.rng, ...FIRST);
    this.sailing = sailing;
    this.tug = new Tug(docks);
    this.riverBridges = bridges.map(({ x, z }) => ({ bridge: new RoadSwing(), x, z }));
    let s = 0;
    this.river = docks.fairway.map((p, i, all) => {
      if (i) s += Math.hypot(p.x - all[i - 1]!.x, p.z - all[i - 1]!.z);
      return { ...p, heading: 0, s };
    });
    this.fleet = docks.ships.map((m, i) => ({ ...m, id: i, berth: i, state: 'moored', pose: this.berthed(m) }));
    // And three more at sea, short enough for any berth of their kind.
    const used = new Set(docks.ships.map((m) => m.name));
    const name = (aft: boolean) => {
      for (;;) {
        const id = shipIdentity(this.rng, aft);
        if (!used.has(id.name)) {
          used.add(id.name);
          return id;
        }
      }
    };
    const coaster = docks.ships.find((m) => m.spec.aft)!.spec;
    for (const aft of [false, false, true]) {
      const length = range(this.rng, 72, 82);
      const spec: ShipSpec = aft ? { ...coaster } : { length, beam: length * 0.145, depth: length * 0.082, draught: length * 0.05, aft };
      this.fleet.push({ ...name(aft), x: 0, z: 0, quay: 'north', spec, west: true, steaming: true, id: this.fleet.length, berth: null, state: 'away', pose: { x: 0, z: 0, heading: 0 } });
    }
  }

  /** Those made fast, for the cranes. */
  get moored(): DockShip[] {
    return this.fleet.filter((s) => s.state === 'moored' && this.movement?.ship !== s);
  }

  /** What's happened, for whoever's by to see. */
  drainNews(): string[] {
    return this.news.splice(0);
  }

  update(dt: number, now: number, observer: (Vec2 & { sight?: number }) | null): void {
    this.quayBridge.update(dt);
    for (const b of this.riverBridges) b.bridge.update(dt);
    this.tug.update(dt, this.movement && this.tow(this.movement));
    if (!this.movement) this.look(now, observer);
    else this.move(this.movement, dt, now, observer);
  }

  /** Which way along the river the tug's to pull a ship: the end that's out in it's turned east if she's come out stern first. */
  private pull(m: Movement): 1 | -1 {
    return m.way === 'out' && m.ship.west ? 1 : -1;
  }

  /** What's wanted of the tug. */
  private tow(m: Movement): Tow | null {
    if (m.ship.spec.aft || (m.way === 'in' && m.s < m.change - 900)) return null;
    const pull = this.pull(m);
    const { x, z, heading } = m.ship.pose;
    const p = this.local({ x, z });
    const h = heading - this.docks.origin.heading;
    // The end that's further out, or once she lies along the river, the one that way.
    const ends = [1, -1].map((e) => ({ x: p.x + e * Math.cos(h) * m.ship.spec.length * 0.47, z: p.z + e * Math.sin(h) * m.ship.spec.length * 0.47 }));
    const [a, b] = ends as [Vec2, Vec2];
    const end = Math.abs(a.z - b.z) > 10 ? (a.z > b.z ? a : b) : (a.x - b.x) * pull > 0 ? a : b;
    const turning = m.way === 'out' ? m.s < m.change : m.s > m.change - 5;
    const done = m.way === 'out' ? m.s >= m.change : m.stage === 'make fast' || (m.s > m.river && end.z < DOCK.river.north);
    return { pull, end: m.stage === 'under way' && turning && !done && end.z > 172 ? end : null, done, ship: p };
  }

  private local(p: Vec2): Vec2 {
    const { x, z, heading } = this.docks.origin;
    const [dx, dz] = [p.x - x, p.z - z];
    return { x: dx * Math.cos(heading) + dz * Math.sin(heading), z: -dx * Math.sin(heading) + dz * Math.cos(heading) };
  }

  /** Whether it's time for another to come or go. */
  private look(now: number, observer: (Vec2 & { sight?: number }) | null): void {
    const { sailing } = this;
    if (sailing && now >= sailing.at) {
      const ready = sailing.ready?.() ?? true;
      if (!ready && now < sailing.at + PATIENCE) return;
      const ship = this.fleet.find((s) => s.berth === sailing.berth && s.state === 'moored');
      this.sailing = null;
      if (ship) {
        if (!ready) this.news.push(`The ${shipName(ship)} can't wait any longer: she's sailing without her coal`);
        this.begin(ship, sailing.berth, 'out');
      }
      return;
    }
    if (now < this.next || (sailing && now > sailing.at - BEFORE_BOOKED)) return;
    const empty = BERTHS.findIndex((_, i) => !this.fleet.some((s) => s.berth === i));
    if (empty >= 0) {
      // The one that's been longest at sea, of those that fit.
      const ship = this.fleet.filter((s) => s.state === 'away' && s.spec.aft === BERTHS[empty]!.aft && s.spec.length <= BERTHS[empty]!.most).sort((a, b) => a.id - b.id)[0];
      const from = this.river.at(-1)!;
      if (!ship || !hidden(from, observer)) return;
      ship.west = true;
      ship.quay = BERTHS[empty]!.quay;
      ship.x = this.docks.ships[empty]!.x;
      ship.z = ship.quay === 'north' ? DOCK.basin.z0 + ship.spec.beam / 2 + 0.8 : DOCK.basin.z1 - ship.spec.beam / 2 - 0.8;
      this.begin(ship, empty, 'in');
      return;
    }
    const berths = BERTHS.map((_, i) => i).filter((i) => i !== this.lastBerth && i !== sailing?.berth && !this.cranes.working(this.zoneOf(this.fleet.find((s) => s.berth === i)!)));
    if (!berths.length) return;
    const berth = berths[Math.floor(this.rng() * berths.length)]!;
    this.begin(this.fleet.find((s) => s.berth === berth)!, berth, 'out');
  }

  private zoneOf(s: DockShip): ClearZone {
    return { quay: s.quay, x0: s.x - s.spec.length / 2 - CLEAR, x1: s.x + s.spec.length / 2 + CLEAR };
  }

  private begin(ship: DockShip, berth: number, way: 'out' | 'in'): void {
    const { points, change, river } = this.route(ship, berth, way);
    const along = (p: Point, half: number) => ({ dx: Math.cos(p.heading) * half, dz: Math.sin(p.heading) * half });
    const half = ship.spec.length / 2;
    const gate = (bridge: RoadSwing, near: (p: Point) => boolean): Gate[] => {
      const first = points.findIndex(near);
      if (first < 0) return [];
      let last = points.length - 1;
      while (!near(points[last]!)) last--;
      return [{ bridge, hold: points[first]!.s - 3, clear: points[last]!.s + 3 }];
    };
    // The quay road's: any of her where it is, or where it swings.
    const across = (p: Vec2) => this.local(p).z;
    const on = (p: Vec2) => this.local(p).x;
    const gates = gate(this.quayBridge, (p) => {
      if (Math.abs(on(p) - this.docks.channel.x1) > 200) return false;
      const e = along(p, half);
      const z = across(p);
      const reach = Math.max(Math.abs(across({ x: p.x + e.dx, z: p.z + e.dz }) - z), ship.spec.beam / 2);
      return z + reach > 118 && z - reach < 162;
    });
    for (const b of this.riverBridges) gates.push(...gate(b.bridge, (p) => Math.hypot(p.x - b.x, p.z - b.z) < half + 50));
    gates.sort((a, b) => a.hold - b.hold);
    const zones: ClearZone[] = [this.zoneOf(ship), { quay: 'south', x0: this.docks.basin.x0 + CORNER, x1: this.docks.channel.x1 }];
    this.movement = { ship, berth, way, points, change, river, gates, zones, s: 0, speed: way === 'in' ? STEAMING : 0, stage: way === 'in' ? 'under way' : 'cranes', timer: 0 };
    this.lastBerth = berth;
    if (way === 'out') this.cranes.keepClear = zones;
    else {
      ship.berth = berth;
      ship.state = 'moving';
      this.place(this.movement);
      this.news.push(`The ${shipName(ship)} is coming up the river for the docks`);
    }
  }

  private move(m: Movement, dt: number, now: number, observer: (Vec2 & { sight?: number }) | null): void {
    const { ship } = m;
    m.timer -= dt;
    if (m.stage === 'cranes') {
      if (!this.cranes.clear) return;
      m.stage = 'cast off';
      m.timer = ROPES;
      ship.steaming = true;
      this.news.push(`The ${shipName(ship)} is casting off from the ${ship.quay === 'north' ? 'North' : 'South'} quay`);
      return;
    }
    if (m.stage === 'cast off') {
      if (m.timer > 0) return;
      m.stage = 'under way';
      ship.state = 'moving';
    }
    if (m.stage === 'make fast') {
      if (m.timer > 0) return;
      ship.state = 'moored';
      this.finish(now);
      return;
    }
    const end = m.points.at(-1)!.s;
    // As fast as she may go here, ready to stop for a bridge that's not open, and to take to her ropes.
    const warping = m.way === 'out' ? m.s < m.change : m.s >= m.change;
    let most = warping ? WARPING : STEAMING;
    if (!warping && m.way === 'in') most = Math.min(most, Math.sqrt(WARPING ** 2 + 2 * WAY * (m.change - m.s)));
    const stop = (at: number) => {
      most = Math.min(most, Math.sqrt(2 * WAY * Math.max(0, at - m.s)));
    };
    for (const g of m.gates) {
      const ahead = g.hold - m.s;
      g.bridge.wanted = m.s < g.clear && ahead < ASK * Math.max(m.speed, warping ? WARPING : 0.5) + m.speed ** 2 / (2 * WAY);
      if (ahead > -1 && g.bridge.turn < 1) stop(g.hold);
    }
    // And for the tug: by the entrance to take her line, or by her as she's to be turned.
    if (!ship.spec.aft && !this.tug.ready(this.pull(m))) {
      const at = (m.way === 'out' ? m.river : m.change) - 8;
      if (m.s <= at) stop(at);
    }
    // In by the quays only with the cranes out of the way.
    if (m.way === 'in' && m.s > m.change && this.cranes.keepClear !== m.zones) this.cranes.keepClear = m.zones;
    if (m.way === 'in' && m.s < m.gates[0]!.clear + 1000 && !this.cranes.clear) stop(Math.max(m.s, m.gates.find((g) => g.bridge === this.quayBridge)!.hold));
    if (m.way === 'in') stop(end + 0.05);
    m.speed = Math.min(most, m.speed + WAY * dt);
    m.s = Math.min(end, m.s + m.speed * dt);
    this.place(m);
    if (m.way === 'out') {
      // Away from the quays, the cranes can go back to work.
      if (this.cranes.keepClear === m.zones && m.s > m.change) this.cranes.keepClear = [];
      // Gone once she's out of sight beyond the last bridge.
      if (m.s > m.gates.at(-1)!.clear + 300 && hidden(ship.pose, observer)) {
        ship.state = 'away';
        ship.berth = null;
        // (Last of those at sea to be wanted back.)
        ship.id = Math.max(...this.fleet.map((s) => s.id)) + 1;
        this.finish(now);
      }
    } else if (m.s >= end - 0.06) {
      m.stage = 'make fast';
      m.timer = ROPES;
      this.news.push(`The ${shipName(ship)} is alongside the ${ship.quay === 'north' ? 'North' : 'South'} quay`);
    }
  }

  private finish(now: number): void {
    for (const g of this.movement!.gates) g.bridge.wanted = false;
    this.cranes.keepClear = [];
    this.movement = null;
    this.moved++;
    this.next = now + range(this.rng, ...BETWEEN);
  }

  private berthed(m: MooredShip): DockShip['pose'] {
    return { ...dockToWorld(this.docks, m.x, m.z), heading: this.docks.origin.heading + (m.west ? Math.PI : 0) };
  }

  private place(m: Movement): void {
    const p = m.points;
    let lo = 0;
    let hi = p.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid]!.s <= m.s) lo = mid;
      else hi = mid;
    }
    const a = p[lo]!;
    const b = p[hi]!;
    const t = Math.min(1, Math.max(0, (m.s - a.s) / Math.max(1e-9, b.s - a.s)));
    Object.assign(m.ship.pose, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: a.heading + (b.heading - a.heading) * t });
  }

  /** The whole of her way, out or in, closely set in the world; how far on she changes to steam or from it; and how far on the channel meets the river. */
  private route(ship: DockShip, berth: number, way: 'out' | 'in'): { points: Point[]; change: number; river: number } {
    const { docks } = this;
    // One coming in comes in bows first, and lies with them west, so what she does is one lying bows east's going out, backwards.
    const bowsFirst = way === 'in' || !ship.west;
    const x0 = docks.basin.x0;
    const from: Knot = [ship.x - x0, ship.z, 0];
    const turn = (way === 'out' && ship.west ? 180 : 0) + (way === 'in' ? 180 : 0);
    const base = docks.origin.heading;
    const poses: Array<Omit<Point, 's'>> = [];
    const curve = (knots: Knot[]) => {
      for (let i = 0; i < knots.length - 1; i++) {
        const p = [knots[Math.max(0, i - 1)]!, knots[i]!, knots[i + 1]!, knots[Math.min(knots.length - 1, i + 2)]!];
        for (let j = 0; j < 8; j++) {
          const u = j / 8;
          const f = (k: 0 | 1 | 2) => {
            const [a, b, c, d] = p.map((q) => q[k]) as [number, number, number, number];
            return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
          };
          poses.push({ ...dockToWorld(docks, x0 + f(0), f(1)), heading: base + ((f(2) + turn) * Math.PI) / 180 });
        }
      }
    };
    curve([from, ...BERTHS[berth]!.route]);
    const mouth = poses.length;
    curve(bowsFirst ? AHEAD : ASTERN);
    const last = (bowsFirst ? AHEAD : ASTERN).at(-1)!;
    // Down the river from there, her head along the chord between her ends.
    const joins = docks.channel.x1 + 8 - (x0 + last[0]);
    const half = ship.spec.length / 2;
    const down = (s: number): Vec2 => {
      const r = this.river;
      const i = Math.min(r.length - 2, Math.max(0, Math.floor((s / r.at(-1)!.s) * (r.length - 1))));
      let k = i;
      while (k > 0 && r[k]!.s > s) k--;
      while (k < r.length - 2 && r[k + 1]!.s < s) k++;
      const t = (s - r[k]!.s) / (r[k + 1]!.s - r[k]!.s);
      return { x: r[k]!.x + (r[k + 1]!.x - r[k]!.x) * t, z: r[k]!.z + (r[k + 1]!.z - r[k]!.z) * t };
    };
    const at = poses.length;
    const seaward = base + ((last[2] + turn) * Math.PI) / 180;
    for (let s = joins; s < this.river.at(-1)!.s - half; s += 5) {
      const a = down(s - half);
      const b = down(s + half);
      // (The angle nearest the one before it.)
      let h = Math.atan2(b.z - a.z, b.x - a.x) + (way === 'in' ? Math.PI : 0);
      const before = poses.length > at ? poses.at(-1)!.heading : seaward;
      h += Math.round((before - h) / (2 * Math.PI)) * 2 * Math.PI;
      poses.push({ ...down(s), heading: h });
    }
    if (way === 'in') poses.reverse();
    let s = 0;
    const points = poses.map((p, i): Point => {
      const o = poses[i - 1];
      if (o) s += Math.hypot(p.x - o.x, p.z - o.z, (p.heading - o.heading) * half);
      return { ...p, s };
    });
    const s0 = (i: number) => points[way === 'in' ? points.length - 1 - i : i]!.s;
    return { points, change: s0(at), river: s0(mouth) };
  }
}

function hidden(p: Vec2, observer: (Vec2 & { sight?: number }) | null): boolean {
  return !observer || Math.hypot(p.x - observer.x, p.z - observer.z) > Math.max(OUT_OF_SIGHT, observer.sight ?? 0);
}
