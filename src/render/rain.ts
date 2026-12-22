import * as THREE from 'three/webgpu';
import { wind } from './wind';

/**
 * Falling rain as short streaks in a box that follows the camera. Drops
 * slant with the wind; any that leave the box wrap round to the other
 * side, so the rain never runs out.
 */

const BOX = { half: 40, height: 30 };

/** Where the camera is, for what falls about it: out in it, under the cab's roof, or down a tunnel. */
export type Shelter = 'open' | 'cab' | 'tunnel';
/** Whether a drop would fall inside the cab the camera's in. */
export const hiddenIndoors = (shelter: Shelter, x: number, z: number, camera: THREE.Vector3) => shelter === 'cab' && (x - camera.x) ** 2 + (z - camera.z) ** 2 < 6;

/** Keep a coordinate within half a box of the centre, wrapping round. */
export function wrap(value: number, centre: number, half = BOX.half): number {
  const rel = value - centre;
  return Math.abs(rel) <= half ? value : centre + (((rel + half) % (2 * half)) + 2 * half) % (2 * half) - half;
}

export class Rain {
  readonly lines: THREE.LineSegments;
  private readonly drops: Float32Array; // x, y, z per drop
  private readonly speed: Float32Array;
  private readonly positions: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.LineBasicMaterial;
  private intensity = 0;

  constructor(private readonly max = 2500) {
    this.drops = new Float32Array(max * 3);
    this.speed = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      this.drops[i * 3] = (Math.random() * 2 - 1) * BOX.half;
      this.drops[i * 3 + 1] = Math.random() * BOX.height;
      this.drops[i * 3 + 2] = (Math.random() * 2 - 1) * BOX.half;
      this.speed[i] = 7 + Math.random() * 3;
    }
    this.positions = new Float32Array(max * 6);
    this.geometry = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(this.positions, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', attr);
    this.material = new THREE.LineBasicMaterial({ color: 0xb8bcc0, transparent: true, opacity: 0.35, depthWrite: false });
    this.lines = new THREE.LineSegments(this.geometry, this.material);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }

  /** Dim the streaks with the light: 1 by day. */
  setLight(light: number): void {
    this.material.color.setHex(0xb8bcc0).multiplyScalar(0.25 + 0.75 * light);
  }

  /** 0 for none, about 0.3 for drizzle, 1 for steady rain. */
  setIntensity(intensity: number): void {
    this.intensity = intensity;
  }

  update(dt: number, around: THREE.Vector3, shelter: Shelter): void {
    this.lines.visible = this.intensity > 0.02 && shelter !== 'tunnel';
    if (!this.lines.visible) return;
    const count = Math.floor(this.max * this.intensity);
    // Drizzle falls slower and in shorter streaks.
    const fall = 0.55 + 0.45 * this.intensity;
    const streak = 0.12 + 0.35 * this.intensity;
    const d = this.drops;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const v = this.speed[i]! * fall;
      const y = wrap(d[i3 + 1]! - v * dt, around.y + 4, BOX.height / 2);
      // Drift with the wind, wrapping horizontally to stay round the camera.
      const x = wrap(d[i3]! + wind.x * dt, around.x);
      const z = wrap(d[i3 + 2]! + wind.z * dt, around.z);
      d[i3] = x;
      d[i3 + 1] = y;
      d[i3 + 2] = z;
      const p = i * 6;
      if (hiddenIndoors(shelter, x, z, around)) {
        this.positions.fill(-1000, p, p + 6);
        continue;
      }
      this.positions[p] = x;
      this.positions[p + 1] = y;
      this.positions[p + 2] = z;
      this.positions[p + 3] = x - (wind.x / v) * (streak + v * streak * 0.1);
      this.positions[p + 4] = y + v * streak * 0.1 + streak;
      this.positions[p + 5] = z - (wind.z / v) * (streak + v * streak * 0.1);
    }
    this.geometry.setDrawRange(0, count * 2);
    this.geometry.attributes.position!.needsUpdate = true;
    this.material.opacity = 0.2 + 0.2 * this.intensity;
  }
}
