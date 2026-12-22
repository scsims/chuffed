import type * as THREE from 'three/webgpu';
import { COUNTRY_TILE, type Countryside, type Plant } from '../world';
import type { ParticleSystem } from './particles';
import { goldOf, isShedding } from './season';

/** Leaves coming down in autumn from the trees about the camera, and carried off on the wind. */
const WITHIN = 70;
const PER_SECOND = 9;

export class FallingLeaves {
  private near: Plant[] = [];
  private look = 0;
  private owed = 0;
  private readonly tiles = new Map<string, Plant[]>();

  /** `lineside`, the trees by the railway and in the towns; the country's own are asked for as they're come to. */
  constructor(private readonly particles: ParticleSystem, private readonly lineside: Plant[], private readonly side: Countryside) {
    this.lineside = lineside.filter(isShedding);
  }

  private tile(tx: number, tz: number): Plant[] {
    const key = `${tx},${tz}`;
    let trees = this.tiles.get(key);
    if (!trees) {
      trees = this.side.tile(tx, tz).trees.filter(isShedding);
      if (this.tiles.size > 24) this.tiles.delete(this.tiles.keys().next().value!);
      this.tiles.set(key, trees);
    }
    return trees;
  }

  update(dt: number, camera: THREE.Vector3, wind: number): void {
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 2;
      const close = (p: Plant) => Math.abs(p.x - camera.x) < WITHIN && Math.abs(p.z - camera.z) < WITHIN;
      const country = this.tile(Math.floor(camera.x / COUNTRY_TILE), Math.floor(camera.z / COUNTRY_TILE));
      this.near = [...this.lineside.filter(close), ...country.filter(close)];
    }
    this.owed = Math.min(5, this.owed + dt * PER_SECOND * Math.min(1, this.near.length / 12) * (0.5 + wind / 5));
    for (; this.owed >= 1; this.owed--) {
      const p = this.near[Math.floor(Math.random() * this.near.length)]!;
      const c = goldOf(p);
      const y = p.y ?? 0;
      this.particles.spawn({
        x: p.x + (Math.random() - 0.5) * 6 * p.scale, y: y + (4 + Math.random() * 4) * p.scale, z: p.z + (Math.random() - 0.5) * 6 * p.scale,
        vx: 0, vy: -0.4, vz: 0, size: 0.16, endSize: 0.15, life: 6 + Math.random() * 3, alpha: 1.4, r: c.r, g: c.g, b: c.b, drag: 0.9, buoyancy: -0.95, floor: y,
      });
    }
  }
}
