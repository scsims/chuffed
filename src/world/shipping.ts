import { BOLT_SECONDS, SWING_SECONDS, type Railway, type SwingBridge, type TimetabledTrain } from '../sim';
import type { Vec2 } from './city';
import type { Network } from './network';
import { range, type Rng } from './random';

/**
 * Coasters up and down an estuary, through the swing span of the great
 * bridge, and the bridgeman who opens it for them.
 *
 * The trains come first. He has the working timetable, and the trains' bells
 * from the boxes either side: he only opens up when nothing's booked over
 * for long enough to open, pass the ship and shut again, and nothing's on
 * its way. A ship comes on slowly, ready to stop well short, till the span's
 * right round; then goes through, and he shuts it behind her.
 */

/** A ship's speed in the channel, m/s, and how gently she gathers and loses way, m/s². */
const SPEED = 3.5;
const WAY = 0.03;
/** Ships wait with their bows this far short of the bridge's middle, m; and the span's shut once their sterns are so far past. */
const HOLD = 110;
const PAST = 60;
/** He's asked for the span with the bows this far off, m: to be open in time for her not to stop. */
const ASKS = 520;
/** Open, the ship from a stand to clear, and shut again, with a margin for the signals to come off, s. */
const GAP = 2 * (SWING_SECONDS + BOLT_SECONDS) + 125 + 90;
/** A train coming within this is on its way, m; or one standing within this. */
const COMING = 6000;
const STANDING = 1500;
/** Ships come and go only this far from the observer, m: beyond the fog. Further, where the observer can see further. */
const OUT_OF_SIGHT = 520;

export const SHIP = { length: 48, beam: 8.6, depth: 4.8, draught: 3.2, aft: true, mast: 17 } as const;

export interface Ship {
  /** Which, counting from the day's first: they differ. */
  number: number;
  /** 1 down the channel, from its head to the sea; -1 up it. */
  way: 1 | -1;
  /** Her middle, along the channel, m. */
  s: number;
  speed: number;
}

/** When each train of the day is booked over a place on the main, by chainage: in order, s. */
export function bookedPast(network: Network, day: TimetabledTrain[], chainage: number): number[] {
  const out: number[] = [];
  const along = (at: Parameters<Network['track']['poseAt']>[0]) => {
    const p = network.track.poseAt(at);
    return network.terrain.line.locate(p.x, p.z)?.c;
  };
  for (const t of day) {
    const points: Array<{ t: number; c: number }> = [];
    const add = (time: number | undefined, c: number | undefined) => {
      if (time !== undefined && c !== undefined) points.push({ t: time, c });
    };
    add(t.enters.time, along(t.enters.at));
    for (const call of t.calls) {
      if (!call.at) continue;
      const c = along(call.at);
      add(call.pass ?? call.arrive, c);
      add(call.depart, c);
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      if ((a.c - chainage) * (b.c - chainage) < 0) out.push(a.t + ((b.t - a.t) * (chainage - a.c)) / (b.c - a.c));
    }
  }
  return out.sort((a, b) => a - b);
}

export class Shipping {
  /** The ship in the channel, if there is one. */
  ship: Ship | null = null;
  /** How many have been through. */
  passed = 0;
  private readonly at: number[];
  private readonly length: number;
  private readonly bridgeAt: number;
  private readonly channel: Vec2[];
  private readonly pivot: number;
  private next: number;
  private count = 0;
  private cleared = false;

  constructor(
    private readonly network: Network,
    private readonly railway: Railway,
    readonly bridge: SwingBridge,
    private readonly booked: number[],
    private readonly rng: Rng,
    now: number,
  ) {
    const great = network.river!.great!;
    this.channel = great.channel;
    this.pivot = great.swing.pivot;
    this.at = [0];
    for (let i = 1; i < this.channel.length; i++) this.at.push(this.at[i - 1]! + Math.hypot(this.channel[i]!.x - this.channel[i - 1]!.x, this.channel[i]!.z - this.channel[i - 1]!.z));
    this.length = this.at.at(-1)!;
    this.bridgeAt = this.at[great.under]!;
    this.next = now + range(rng, 60, 900);
  }

  /** Her place in the world, and her head. */
  pose(ship: Ship): { x: number; z: number; heading: number } {
    const p = this.point(ship.s);
    // Off the chord between her ends, so she comes round bends smoothly.
    const a = this.point(ship.s - (ship.way * SHIP.length) / 2);
    const b = this.point(ship.s + (ship.way * SHIP.length) / 2);
    return { ...p, heading: Math.atan2(b.z - a.z, b.x - a.x) };
  }

  update(dt: number, now: number, observer: (Vec2 & { sight?: number }) | null): void {
    const hidden = (p: Vec2) => !observer || Math.hypot(p.x - observer.x, p.z - observer.z) > Math.max(OUT_OF_SIGHT, observer.sight ?? 0);
    if (!this.ship) {
      this.bridge.wanted = false;
      if (now < this.next) return;
      const way = this.count % 2 === 0 ? 1 : -1;
      const s = way === 1 ? SHIP.length / 2 : this.length - SHIP.length / 2;
      if (!hidden(this.point(s))) return;
      this.ship = { number: this.count++, way, s, speed: SPEED };
      this.cleared = false;
      return;
    }
    const { ship } = this;
    const end = ship.way === 1 ? this.length - SHIP.length / 2 - ship.s : ship.s - SHIP.length / 2;
    // From her bows to the bridge's middle: less than nothing once she's into it.
    const toGo = (this.bridgeAt - ship.s) * ship.way - SHIP.length / 2;
    const clear = toGo < -(SHIP.length + PAST);
    if (clear) {
      if (!this.cleared) this.passed++;
      this.cleared = true;
      this.bridge.wanted = false;
    } else if (toGo < ASKS && !this.bridge.wanted) this.bridge.wanted = this.free(now);
    // Thought better of, if he's not begun and something's come up.
    else if (this.bridge.state === 'shut' && this.bridge.wanted) this.bridge.wanted = this.free(now);

    // On at her speed, but ready to stop short of the bridge till it's right open; and at the end of the channel.
    const mayPass = clear || toGo < HOLD - 1 || this.bridge.state === 'open';
    const room = Math.max(0, mayPass ? end : Math.min(end, toGo - HOLD));
    const most = Math.min(SPEED, Math.sqrt(2 * WAY * room));
    ship.speed = Math.min(most, ship.speed + WAY * dt);
    ship.s += ship.way * ship.speed * dt;
    if (clear && end < 3 && hidden(this.point(ship.s))) {
      this.ship = null;
      this.next = now + range(this.rng, 35 * 60, 80 * 60);
    }
  }

  /** Whether the trains leave room to open it now: none booked over soon, and none on its way. */
  private free(now: number): boolean {
    const t = ((now % 86400) + 86400) % 86400;
    if (this.booked.some((b) => (((b - t) % 86400) + 86400) % 86400 < GAP)) return false;
    const line = this.network.terrain.line;
    return !this.railway.vehicles.some((v) => {
      if (!v.engine && Math.abs(v.velocity) < 0.5) return false;
      const p = this.railway.bodyPose(v);
      const f = line.locate(p.x, p.z);
      if (!f || Math.abs(f.t) > 3) return false;
      const off = this.pivot - f.c;
      if (Math.abs(v.velocity) < 0.5) return Math.abs(off) < STANDING;
      const east = Math.cos(p.heading - this.network.terrain.at(f.c).heading) * v.velocity > 0;
      return Math.abs(off) < COMING && (off > 0) === east;
    });
  }

  private point(s: number): Vec2 {
    const at = Math.min(this.length, Math.max(0, s));
    let lo = 0;
    let hi = this.at.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.at[m]! <= at) lo = m;
      else hi = m;
    }
    const t = (at - this.at[lo]!) / Math.max(1e-9, this.at[hi]! - this.at[lo]!);
    const a = this.channel[lo]!;
    const b = this.channel[hi]!;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
}
