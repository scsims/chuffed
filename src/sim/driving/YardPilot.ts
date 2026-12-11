import { AutoFireman } from '../steam/AutoFireman';
import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import { JINTY } from '../rolling/stock';
import type { SegmentId } from '../track/Track';
import { easing, ShuntingHands } from './shunting';

/**
 * A small yard's pilot: a tank engine that stands at the buffer end of the
 * headshunt, facing the yard. When a goods leaves wagons in the headshunt
 * it buffers up to them and pushes them through the ladder into whichever
 * road has most room, and stands there behind them till the headshunt is
 * clear to go back. A goods wanting the yard asks first: to put wagons off,
 * the pilot must be home, at the buffers; to wait in the headshunt, it must
 * be out of it, so it goes and stands on a road meanwhile.
 */

type Phase = 'home' | 'approach' | 'propel' | 'vacate' | 'parked' | 'returning';
export interface PilotYard {
  headshunt: SegmentId;
  /** The hand points: P0 (headshunt and exit), then the ladder's P1–P3. */
  ladder: string[];
  /** Road 1 to Road 4, their dead-end segments, laid from the ladder end. */
  roadSegments: SegmentId[];
}

/** He stands this far off the headshunt's buffers, m; and stops this short of wagons or buffers ahead on a road. */
const HOME_SHORT = 2;
const ROAD_SHORT = 2;
/** Wagons left standing this long, s, before he goes for them: their engine's away. */
const SETTLE = 10;
/** Room wanted on a road beyond what goes in, m. */
const SPARE = 4;

export class YardPilot {
  phase: Phase = 'home';
  readonly engine: Vehicle;
  private readonly hands: ShuntingHands;
  private cut: Vehicle[] = [];
  private still = 0;
  /** Held by a goods working in the yard: he keeps still. */
  private holder: object | null = null;
  /** A goods wants him out of the headshunt. */
  private wantedOut = false;

  constructor(
    readonly railway: Railway,
    readonly yard: PilotYard,
    label: string,
  ) {
    const track = railway.track;
    const seg = track.segment(yard.headshunt);
    const atA = track.isEndOfLine({ seg: yard.headshunt, end: 'A' });
    const half = JINTY.lengthOverBuffers / 2;
    // Facing the yard, away from the buffers.
    const s = atA ? HOME_SHORT + half : seg.length - HOME_SHORT - half;
    this.engine = railway.addVehicle(JINTY, { seg: yard.headshunt, s, dir: atA ? 1 : -1 }, label);
    this.engine.autoFireman = new AutoFireman();
    this.hands = new ShuntingHands(this.engine);
    this.hands.stand();
  }

  /**
   * A goods asks for the yard: `home` to put wagons off into the headshunt
   * (he must be at the buffers), otherwise to stand in it (he must be out of
   * it). True once it's theirs; till they release it he doesn't move.
   */
  claim(by: object, home: boolean): boolean {
    if (this.holder === by) return true;
    if (this.holder) return false;
    const still = this.hands.stopped;
    if (home ? this.phase === 'home' && still : this.phase === 'parked' && still) {
      this.holder = by;
      this.wantedOut = false;
      return true;
    }
    if (!home && this.phase === 'home') this.wantedOut = true;
    return false;
  }

  release(by: object): void {
    if (this.holder === by) this.holder = null;
  }

  update(dt: number): void {
    const c = this.engine.controls!;
    c.whistle = false;
    if (this.holder) {
      this.hands.stand();
      return;
    }
    const r = this.railway;
    switch (this.phase) {
      case 'home': {
        this.hands.stand();
        const cut = this.waiting();
        this.still = cut ? this.still + dt : 0;
        if (cut && this.still >= SETTLE && this.setFor(cut)) {
          this.cut = cut;
          this.phase = 'approach';
        } else if (!cut && this.wantedOut && this.headshuntEmpty() && this.setFor([])) {
          this.cut = [];
          this.phase = 'vacate';
        }
        return;
      }
      case 'approach': {
        const gap = r.neighbourAt(this.engine, 'front', 120)?.gap ?? Infinity;
        if (gap < 0.3 && r.couple(this.engine, 'front').ok) {
          this.phase = 'propel';
          return;
        }
        this.hands.drive(easing(Math.max(0, gap - 0.1), 1.2), dt);
        return;
      }
      case 'propel':
      case 'vacate': {
        // Into the road till the leading end is just short of what's there.
        const gap = this.aheadGap() - ROAD_SHORT;
        if (gap <= 0) {
          this.hands.stand();
          if (this.hands.stopped) {
            if (this.cut.length) r.uncouple(this.engine, 'front');
            this.cut = [];
            this.phase = 'parked';
          }
        } else this.hands.drive(easing(gap, 1.8), dt);
        return;
      }
      case 'parked':
        this.hands.stand();
        // Back home once the headshunt's clear and nobody wants him out of it.
        if (!this.wantedOut && this.headshuntEmpty() && !r.pointsOccupied(this.yard.ladder[0]!)) {
          r.track.setPoints(this.yard.ladder[0]!, 'normal');
          this.phase = 'returning';
        }
        return;
      case 'returning': {
        const gap = (r.neighbourAt(this.engine, 'rear', 400)?.gap ?? Infinity) - HOME_SHORT;
        if (gap <= 0) {
          this.hands.stand();
          if (this.hands.stopped) this.phase = 'home';
        } else this.hands.drive(-easing(gap, 1.8), dt);
        return;
      }
    }
  }

  /** Wagons left in the headshunt with no engine, stood still: what he's to put away. */
  private waiting(): Vehicle[] | null {
    const link = this.railway.neighbourAt(this.engine, 'front', 100);
    if (!link?.b) return null;
    const set = this.railway.coupledSet(link.b);
    if (set.some((v) => v.engine || v === this.engine)) return null;
    if (set.some((v) => Math.abs(v.velocity) > 0.05 || v.position.seg !== this.yard.headshunt)) return null;
    return set;
  }

  private headshuntEmpty(): boolean {
    return this.railway.vehicles.every((v) => v === this.engine || !this.railway.occupiedSegments(v).includes(this.yard.headshunt));
  }

  /** The leading end's gap to what's ahead: the far end of the cut, or the engine's own front. */
  private aheadGap(): number {
    const r = this.railway;
    if (!this.cut.length) return r.neighbourAt(this.engine, 'front', 400)?.gap ?? Infinity;
    // The far wagon's free end: the one not coupled.
    const lead = this.farthest();
    const outer = r.couplingAt(lead, 'front') ? 'rear' : 'front';
    return r.neighbourAt(lead, outer, 400)?.gap ?? Infinity;
  }

  private farthest(): Vehicle {
    const p = this.railway.bodyPose(this.engine);
    let best = this.cut[0]!;
    let d = -1;
    for (const v of this.cut) {
      const q = this.railway.bodyPose(v);
      const e = Math.hypot(q.x - p.x, q.z - p.z);
      if (e > d) [best, d] = [v, e];
    }
    return best;
  }

  /** Sets the hand points from the headshunt into the road with most room for what's going in, if there's one with enough. */
  private setFor(cut: Vehicle[]): boolean {
    const r = this.railway;
    const track = r.track;
    const length = cut.reduce((s, v) => s + 2 * v.halfLength, 0) + 2 * this.engine.halfLength + SPARE + ROAD_SHORT;
    let best = -1;
    let room = length;
    this.yard.roadSegments.forEach((seg, k) => {
      const free = this.roomOn(seg);
      if (free >= room) [best, room] = [k, free];
    });
    if (best < 0) return false;
    const [p0, ...ladder] = this.yard.ladder;
    // Road 1 is straight through the ladder; Road k leaves it by the (5−k)th turnout.
    const settings: Array<[string, 'normal' | 'reverse']> = [[p0!, 'normal']];
    ladder.forEach((id, i) => {
      const road = ladder.length - i + 1; // P1 → Road 4, P2 → Road 3, P3 → Road 2
      if (best === 0) settings.push([id, 'normal']);
      else if (road === best + 1) settings.push([id, 'reverse']);
      else if (road > best + 1) settings.push([id, 'normal']);
    });
    if (settings.some(([id]) => r.pointsOccupied(id))) return false;
    for (const [id, s] of settings) track.setPoints(id, s);
    return true;
  }

  /** Clear length on a road from its ladder end up to the first vehicle or the buffers, m. */
  private roomOn(seg: SegmentId): number {
    const s = this.railway.track.segment(seg);
    let free = s.length;
    for (const v of this.railway.vehicles) if (v.position.seg === seg) free = Math.min(free, v.position.s - v.halfLength);
    return free;
  }
}

/** A pilot for each yard, by its headshunt, numbered as LMS 3F tanks. */
export function yardPilots(railway: Railway, yards: PilotYard[]): Map<SegmentId, YardPilot> {
  return new Map(yards.map((y, i) => [y.headshunt, new YardPilot(railway, y, `LMS ${7260 + ((i * 53) % 420)}`)]));
}
