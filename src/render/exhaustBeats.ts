import type { Vehicle } from '../sim';

/** One exhaust beat: its steam, kg, and how long before the end of the frame it fell, as a part of the frame. */
export interface Beat {
  steam: number;
  ago: number;
}

/**
 * Exhaust beats: two double-acting cylinders give four exhaust beats per
 * turn of the driving wheels. Each beat carries the steam the cylinders
 * used since the last one, so starting away gives a few big, slow chuffs
 * and running gives quick, light ones.
 */
export class ExhaustBeats {
  private lastBeat: number | null = null;
  private steamSinceBeat = 0;
  private lastPosition = 0;

  /** The beats that fell in this frame, oldest first. */
  update(loco: Vehicle, dt: number): Beat[] {
    const e = loco.engine;
    if (!e) return [];
    const beatsPerRev = 2 * e.spec.cylinders;
    // Beats follow the driving wheels, so a slip sends them racing.
    const position = (loco.wheelTravel / (Math.PI * loco.spec.wheelDiameter)) * beatsPerRev;
    const beat = Math.floor(position);
    this.steamSinceBeat += e.telemetry.exhaust * dt;
    if (this.lastBeat === null) this.lastBeat = beat;
    const crossed = Math.min(Math.abs(beat - this.lastBeat), 8);
    this.lastBeat = beat;
    const from = this.lastPosition;
    this.lastPosition = position;
    if (crossed === 0) return [];
    const each = this.steamSinceBeat / crossed;
    this.steamSinceBeat = 0;
    // Where in the frame each edge was crossed: at speed there's one nearly every frame, and started all on
    // the frame they'd come unevenly.
    const forward = position > from;
    return Array.from({ length: crossed }, (_, i) => {
      const edge = forward ? beat - (crossed - 1 - i) : beat + 1 + (crossed - 1 - i);
      const ago = position === from ? 0 : (position - edge) / (position - from);
      return { steam: each, ago: Math.min(1, Math.max(0, ago)) };
    });
  }
}
