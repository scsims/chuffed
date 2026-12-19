import type { Chimney, Vent } from '../world';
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
  private nearest: Array<Chimney & { plume?: Vent['plume'] }> = [];
  private choose = 0;
  private readonly owed = new Map<Chimney, number>();

  private readonly sources: Array<Chimney & { plume?: Vent['plume'] }>;

  constructor(
    private readonly particles: ParticleSystem,
    chimneys: Chimney[],
    vents: Vent[] = [],
  ) {
    // Vents smoke like chimneys: cooling towers' steam, furnaces' fume.
    this.sources = [...chimneys, ...vents.map((v) => ({ x: v.x, z: v.z, height: v.y - 0.5, baseRadius: v.radius, topRadius: v.radius, smoking: true, plume: v.plume }))];
  }

  update(dt: number, camera: { x: number; z: number }): void {
    this.choose -= dt;
    if (this.choose <= 0) {
      this.choose = RECHOOSE_SECONDS;
      const d = (c: Chimney) => (c.x - camera.x) ** 2 + (c.z - camera.z) ** 2;
      this.nearest = this.sources
        .filter((c) => c.smoking)
        .sort((a, b) => d(a) - d(b))
        .slice(0, NEAREST);
    }
    for (const c of this.nearest) {
      const steam = c.plume === 'steam';
      let owed = (this.owed.get(c) ?? Math.random()) + dt * PUFFS_PER_SECOND * (steam ? 1.5 : 1);
      while (owed >= 1) {
        owed -= 1;
        if (steam) {
          // Clean white steam billowing from a cooling tower, rising fast and fading.
          const v = 0.78 + Math.random() * 0.12;
          this.particles.spawn({
            x: c.x + (Math.random() - 0.5) * c.topRadius,
            y: c.height + 0.5,
            z: c.z + (Math.random() - 0.5) * c.topRadius,
            vx: (Math.random() - 0.5) * 0.8,
            vy: 3 + Math.random() * 1.5,
            vz: (Math.random() - 0.5) * 0.8,
            size: c.topRadius * 1.4,
            endSize: c.topRadius * 3,
            life: 9 + Math.random() * 4,
            alpha: 0.5,
            r: v,
            g: v,
            b: v * 1.02,
            drag: 0.3,
            buoyancy: 0.3,
          });
          continue;
        }
        if (c.plume === 'stove') {
          // A thin grey wisp off a hut's stove.
          const v = 0.4 + Math.random() * 0.12;
          this.particles.spawn({
            x: c.x,
            y: c.height + 0.5,
            z: c.z,
            vx: (Math.random() - 0.5) * 0.15,
            vy: 0.7 + Math.random() * 0.3,
            vz: (Math.random() - 0.5) * 0.15,
            size: 0.22,
            endSize: 1.8 + Math.random(),
            life: 4 + Math.random() * 2,
            alpha: 0.3,
            r: v,
            g: v,
            b: v * 1.04,
            drag: 0.3,
            buoyancy: 0.12,
          });
          continue;
        }
        const shade = c.plume === 'fume' ? 0.3 + Math.random() * 0.08 : 0.12 + Math.random() * 0.1;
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
