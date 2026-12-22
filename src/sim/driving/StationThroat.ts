import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import { SignalBox } from '../signalling/SignalBox';
import { Signalman } from '../signalling/Signalman';
import type { PointsId, PointsSetting, SegmentId, TrackPosition } from '../track/Track';

/**
 * The throat of a terminus where coaches are put away for the day: a
 * crossover from the Up road to the Down, and two carriage roads off the
 * Down main, joined at their far end. Its points are thrown by hand; the
 * station's man keeps the Up home and the Down starter at danger while
 * they're over or there's anything in the way, and won't have them moved in
 * front of a train.
 *
 * Distances are along the station from the buffer stops, m.
 */
export interface StationThroat {
  /** The centre line at the buffers, heading out. */
  origin: { x: number; z: number; heading: number };
  crossover: { up: PointsId; down: PointsId };
  /** Into the carriage roads, to road 1 or 2, and road 2 joined by road 1 at the far end. */
  carriages: { toe: PointsId; fan: PointsId; far: PointsId };
  bay: { toe: PointsId; fan: PointsId };
  /** Off the Up main to the shed, and its roads. */
  shed: { toe: PointsId; roads: PointsId[] };
  roads: { one: SegmentId; two: SegmentId; headshunt: SegmentId };
  platform: { down: SegmentId; up: SegmentId };
  x: { crossoverUp: number; carriages: number; fan: number; far: number; column: number; shedToe: number };
  signals: { upDistant: TrackPosition; upHome: TrackPosition; downStarter: TrackPosition };
  box: { x: number; z: number; heading: number };
}

const LEVER = { upDistant: 1, upHome: 2, downStarter: 3 } as const;
/** How far out along the Down main anything's in the way of a train leaving, from the starter, m; and how often he looks, s. */
const DOWN_CLEAR = 700;
const LOOK_EVERY = 0.25;
/** A train coming in under a clear home from this near it won't be stopped short, m. */
const COMING = 1300;
/** The throat's in hand while the player's engine's this near its middle, m. */
const REACH = 560;
const MIDDLE = 430;
/** The Down main's points matter to a train on it as far out as this, m. */
const DOWN_END = 900;

export class StationMan {
  readonly box: SignalBox;
  readonly signalman: Signalman;
  /** The player's engine, if she may work here: her own train's never in her way. */
  user: Vehicle | null = null;
  /** A train of the computer's at work here: the points are left to it. */
  busy = false;
  /** What he's done of his own accord, for the player to be told. */
  private news: string[] = [];
  private sinceLook = LOOK_EVERY;

  constructor(
    readonly railway: Railway,
    readonly throat: StationThroat,
    name: string,
  ) {
    const { signals } = throat;
    this.box = new SignalBox(railway, {
      name,
      levers: [
        { number: LEVER.upDistant, kind: 'distant', name: 'Up distant', requires: [{ lever: LEVER.upHome, state: 'reverse' }] },
        { number: LEVER.upHome, kind: 'stop', name: 'Up home' },
        { number: LEVER.downStarter, kind: 'stop', name: 'Down starter' },
      ],
      signals: [
        { lever: LEVER.upDistant, kind: 'distant', name: 'Up distant', at: signals.upDistant },
        { lever: LEVER.upHome, kind: 'stop', name: 'Up home', at: signals.upHome },
        { lever: LEVER.downStarter, kind: 'stop', name: 'Down starter', at: signals.downStarter },
      ],
    });
    this.signalman = new Signalman(this.box, []);
    this.look();
  }

  /** The hand points, in the order of their keys: from 1, the crossover, the carriage roads' three, and the shed's. */
  get points(): PointsId[] {
    const { crossover, carriages, shed } = this.throat;
    return [crossover.down, carriages.toe, carriages.fan, carriages.far, shed.toe, ...shed.roads];
  }

  has(id: PointsId): boolean {
    const { crossover, bay } = this.throat;
    return this.points.includes(id) || id === crossover.up || id === bay.toe || id === bay.fan;
  }

  /** How far along the station a vehicle's middle is, and how far to the right of its centre line, m. */
  along(v: Vehicle): { x: number; z: number } {
    const { origin } = this.throat;
    const p = this.railway.bodyPose(v);
    const dx = p.x - origin.x;
    const dz = p.z - origin.z;
    return { x: dx * Math.cos(origin.heading) + dz * Math.sin(origin.heading), z: dz * Math.cos(origin.heading) - dx * Math.sin(origin.heading) };
  }

  /** The player's engine is near enough to work the points. */
  get inReach(): boolean {
    if (!this.user) return false;
    const { x, z } = this.along(this.user);
    return Math.hypot(x - MIDDLE, z) < REACH;
  }

  /** Too far off to work them, he says so. */
  notHere(): { ok: boolean; text: string } {
    return { ok: false, text: `${this.box.name}'s own man works those: he'll see to them for you when your engine's there` };
  }

  /** Throw some points over, or a crossover's two ends together, for a train (`mine`: the player's, if not said). */
  work(id: PointsId, mine = this.user ? this.railway.coupledSet(this.user) : []): { ok: boolean; text: string } {
    const { crossover, carriages, bay, shed } = this.throat;
    const track = this.railway.track;
    const ids = id === crossover.up || id === crossover.down ? [crossover.up, crossover.down] : [id];
    const name = ids.length > 1 ? 'The crossover' : id;
    const to: PointsSetting = track.points(ids[0]!).setting === 'normal' ? 'reverse' : 'normal';
    if (ids.some((p) => this.railway.pointsOccupied(p))) return { ok: false, text: `Can't move ${ids.length > 1 ? 'the crossover' : id}: there's something on it` };
    const onDown = [crossover.down, carriages.toe, bay.toe].includes(ids.at(-1)!);
    const onUp = [crossover.up, shed.toe].includes(ids[0]!);
    if (to === 'reverse') {
      const other = (onDown && this.leaving(mine)) || (onUp && this.comingIn(mine));
      if (other) return { ok: false, text: `${name}'s kept straight for ${other.label}` };
    }
    // The signals over them to danger first.
    if (to === 'reverse' && onUp) this.show(LEVER.upHome, false);
    if (to === 'reverse' && onDown) this.show(LEVER.downStarter, false);
    for (const p of ids) track.setPoints(p, to);
    this.look();
    const road = id === carriages.fan ? ` for Carriage road ${to === 'reverse' ? 2 : 1}` : '';
    return { ok: true, text: ids.length > 1 ? `The crossover's set ${to === 'reverse' ? 'to cross over' : 'straight'}` : `${id} thrown to ${to}${road}` };
  }

  /** Set some points for a train of the computer's, if they can be just now: true once they all lie so. */
  set(lie: Array<[PointsId, PointsSetting]>, mine: Vehicle[]): boolean {
    const track = this.railway.track;
    for (const [id, to] of lie) if (track.points(id).setting !== to && !this.work(id, mine).ok) return false;
    return true;
  }

  /** Another train in the Down platform to go out, or on its way by the points. */
  leaving(mine: Vehicle[]): Vehicle | undefined {
    const ours = new Set(mine);
    return this.railway.vehicles.find((v) => {
      if (!v.engine || ours.has(v)) return false;
      const { x, z } = this.along(v);
      return x > 0 && x < DOWN_END && Math.abs(z - this.offset('down')) < 0.6;
    });
  }

  /** Another train coming in, too near a clear home to be stopped, or by it and not yet in the platform. */
  private comingIn(mine: Vehicle[]): Vehicle | undefined {
    const ours = new Set(mine);
    const home = this.throat.signals.upHome;
    const off = this.box.lever(LEVER.upHome).state === 'reverse';
    const moving = (v: Vehicle) => v.engine !== null && !ours.has(v) && Math.abs(v.velocity) > 0.1;
    let found: Vehicle | undefined;
    if (off) {
      this.railway.track.walk(home.seg, home.s, (-home.dir) as 1 | -1, COMING, (span) => {
        found ??= this.railway.on(span.seg).find((v) => moving(v) && v.position.s >= Math.min(span.from, span.to) && v.position.s <= Math.max(span.from, span.to));
        return found !== undefined;
      });
    }
    return found ?? this.railway.vehicles.find((v) => {
      if (!moving(v)) return false;
      const { x, z } = this.along(v);
      return x > 0 && x < this.throat.x.shedToe + 60 && Math.abs(z - this.offset('up')) < 0.6;
    });
  }

  private offset(line: 'down' | 'up'): number {
    const track = this.railway.track;
    const { origin, platform } = this.throat;
    const p = track.poseAt({ seg: platform[line], s: 1, dir: 1 });
    return (p.z - origin.z) * Math.cos(origin.heading) - (p.x - origin.x) * Math.sin(origin.heading);
  }

  update(dt: number): void {
    this.sinceLook += dt;
    if (this.sinceLook < LOOK_EVERY) return;
    this.sinceLook = 0;
    // Everything put straight again once nobody's working here.
    if (!this.inReach && !this.busy) {
      const track = this.railway.track;
      for (const id of [...this.points, this.throat.crossover.up, this.throat.bay.toe, this.throat.bay.fan]) {
        if (track.points(id).setting !== 'normal' && !this.railway.pointsOccupied(id)) track.setPoints(id, 'normal');
      }
    }
    this.waitedFor();
    this.look();
  }

  drainNews(): string[] {
    return this.news.splice(0);
  }

  /** A train waiting in the Down platform while the player stands about with the points over: put straight for it. */
  private waitedFor(): void {
    const { crossover, carriages } = this.throat;
    const over = [crossover.down, carriages.toe].filter((id) => this.railway.track.points(id).setting !== 'normal');
    if (!this.user || this.busy || !over.length || Math.abs(this.user.velocity) > 0.05) return;
    const mine = this.railway.coupledSet(this.user);
    const other = this.leaving(mine);
    if (!other) return;
    let moved = false;
    for (const id of over) if (this.work(id, mine).ok) moved = true;
    if (moved) this.news.push(`The station's man puts the points straight for ${other.label} to go`);
  }

  /** The signals as they should be: off only with the road set and nothing on it. */
  private look(): void {
    const { crossover, carriages, bay, shed, signals } = this.throat;
    const straight = (ids: PointsId[]) => ids.every((id) => this.railway.track.points(id).setting === 'normal');
    this.show(LEVER.upHome, straight([crossover.up, crossover.down, shed.toe]) && this.free(signals.upHome, Infinity));
    this.show(LEVER.downStarter, straight([crossover.up, crossover.down, carriages.toe, bay.toe]) && this.free(signals.downStarter, DOWN_CLEAR));
  }

  /** Nothing on the line beyond a signal, for so far. */
  private free(at: TrackPosition, length: number): boolean {
    let clear = true;
    this.railway.track.walk(at.seg, at.s, at.dir, Math.min(length, 2000), (span) => {
      const lo = Math.min(span.from, span.to);
      const hi = Math.max(span.from, span.to);
      if (this.railway.on(span.seg).some((v) => v.position.s + v.halfLength > lo && v.position.s - v.halfLength < hi)) clear = false;
      return !clear;
    });
    return clear;
  }

  private show(lever: number, off: boolean): void {
    const to = off ? 'reverse' : 'normal';
    if (lever === LEVER.upHome && !off) this.box.pull(LEVER.upDistant, 'normal');
    // Put back only behind a whole train: his mate does that as it goes by.
    if (this.box.lever(lever).state !== to && (off || !this.passing(lever))) this.box.pull(lever, to);
    if (lever === LEVER.upHome && off) this.box.pull(LEVER.upDistant, 'reverse');
  }

  /** A train part-way by a signal. */
  private passing(lever: number): boolean {
    const { at } = this.box.signal(lever);
    return this.railway.on(at.seg).some((v) => v.velocity !== 0 && Math.abs(v.position.s - at.s) <= v.halfLength);
  }
}
