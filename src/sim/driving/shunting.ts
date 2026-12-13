import type { Track, TrackPosition } from '../track/Track';
import type { Vehicle } from '../rolling/Vehicle';
import { AutoCocks } from '../steam/AutoCocks';

/**
 * A shunting driver's hands on an engine: a steady crawl one way or the
 * other, or stood with the brake on. Opens up more to get a heavy cut on
 * the move.
 */
export class ShuntingHands {
  /** How far short of the speed he wants he opens the regulator, m/s: stood still, at any less than the slowest creep, or he'd stand there for ever. */
  static short(v: number): number {
    return Math.abs(v) < 0.1 ? 0.1 : 0.3;
  }
  private stalled = 0;
  constructor(readonly engine: Vehicle) {
    engine.autoCocks ??= new AutoCocks();
  }

  /** Regulator and reverser for a speed along the engine's front (negative: setting back), or the brake. */
  drive(speed: number, dt: number): void {
    const c = this.engine.controls!;
    const v = this.engine.velocity;
    const short = Math.sign(speed) * (speed - v);
    const open = short > ShuntingHands.short(v);
    this.stalled = Math.abs(v) < 0.1 && open ? this.stalled + dt : 0;
    c.reverser = Math.sign(speed) * (this.stalled > 0 || Math.abs(v) < 0.5 ? 1 : 0.75);
    c.regulator = open ? Math.min(1, Math.min(0.5, 0.15 + short * 0.2) + this.stalled * 0.05) : 0;
    c.brake = short < -0.4 ? Math.min(1, 0.3 + Math.abs(v) * 0.3) : 0;
  }

  stand(): void {
    const c = this.engine.controls!;
    c.regulator = 0;
    c.brake = Math.min(1, 0.4 + Math.abs(this.engine.velocity) * 0.3);
  }

  get stopped(): boolean {
    return Math.abs(this.engine.velocity) < 0.05;
  }
}

/** Shunting speed, m/s, slowing for the last few metres and creeping the last two. */
export function easing(left: number, top = 1.8): number {
  return Math.min(top, Math.max(left < 2 ? 0.3 : 0.5, 0.2 * left));
}

/** How far a point is beyond a position, along the way it faces (negative: in rear of it), m. */
export function beyond(track: Track, from: TrackPosition, at: TrackPosition): number {
  const e = track.poseAt(from);
  const p = track.poseAt(at);
  return (p.x - e.x) * Math.cos(e.heading) + (p.z - e.z) * Math.sin(e.heading);
}
