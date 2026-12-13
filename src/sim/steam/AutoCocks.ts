import type { SteamLocomotive } from './SteamLocomotive';

/** Stood this long, he opens them if she's gone off the boil below: cooler than this, or with this much of the water she can take. */
const STOOD = 25; // s
const COOL = 0.9;
const WET = 0.3;
/** Away again, he shuts them once she's turned her wheels this far with the cylinders dry; or at this speed anyway, m/s. */
const TURNS = 2;
const DRY = 0.1;
const WARM = 0.7;
const FAST = 5;

/**
 * A driver's way with the cylinder cocks, for the engines the player isn't
 * driving: open when she's stood long enough to cool, and shut a few turns
 * of the wheels after starting, when the water's out of her.
 */
export class AutoCocks {
  private stood = 0;
  private run = 0;

  /** `speed` is the surface speed of the driving wheels, m/s. */
  step(engine: SteamLocomotive, h: number, speed: number): void {
    const v = Math.abs(speed);
    if (v < 0.05) {
      this.stood += h;
      this.run = 0;
      if (this.stood > STOOD && (engine.cylinderWarmth < COOL || engine.cylinderWetness > WET)) engine.cylinderCocks = true;
      return;
    }
    this.stood = 0;
    this.run += v * h;
    if (!engine.cylinderCocks) {
      // Water gone over into them on the move: out with it.
      if (engine.waterlogged) engine.cylinderCocks = true;
      return;
    }
    const turned = this.run > TURNS * Math.PI * engine.driverDiameter;
    if (turned && engine.cylinderWetness < DRY && (engine.cylinderWarmth > WARM || v > FAST)) engine.cylinderCocks = false;
  }
}
