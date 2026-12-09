import type { Chimney } from '../world';
import type { ParticleSystem } from './particles';

/**
 * Smoke from the working mill chimneys: slow, heavy, coal-black plumes
 * that drift off on the wind and thicken the smog. Only the chimneys
 * nearest the camera smoke, to keep the particle count sensible; the fog
 * hides the rest.
 */

const NEAREST = 14;
const PUFFS_PER_SECOND = 1.6;
const RECHOOSE_SECONDS = 2;

export class CitySmoke {
  private nearest: Chimney[] = [];
  private choose = 0;
  private readonly owed = new Map<Chimney, number>();

  constructor(
    private readonly particles: ParticleSystem,
    private readonly chimneys: Chimney[],
  ) {}

  update(dt: number, camera: { x: number; z: number }): void {
    this.choose -= dt;
    if (this.choose <= 0) {
      this.choose = RECHOOSE_SECONDS;
      const d = (c: Chimney) => (c.x - camera.x) ** 2 + (c.z - camera.z) ** 2;
      this.nearest = this.chimneys
        .filter((c) => c.smoking)
        .sort((a, b) => d(a) - d(b))
        .slice(0, NEAREST);
    }
    for (const c of this.nearest) {
      let owed = (this.owed.get(c) ?? Math.random()) + dt * PUFFS_PER_SECOND;
      while (owed >= 1) {
        owed -= 1;
        const shade = 0.12 + Math.random() * 0.1;
        this.particles.spawn({
          x: c.x + (Math.random() - 0.5) * c.topRadius,
          y: c.height + 0.5,
          z: c.z + (Math.random() - 0.5) * c.topRadius,
          vx: (Math.random() - 0.5) * 0.6,
          vy: 1.8 + Math.random(),
          vz: (Math.random() - 0.5) * 0.6,
          size: c.topRadius * 2.2,
          endSize: 16 + Math.random() * 10,
          life: 16 + Math.random() * 8,
          alpha: 0.45,
          r: shade,
          g: shade * 0.95,
          b: shade * 0.9,
          drag: 0.25,
          buoyancy: 0.15,
        });
      }
      this.owed.set(c, owed);
    }
  }
}
