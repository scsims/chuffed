import * as THREE from 'three/webgpu';

/**
 * Falling rain as short streaks in a box that follows the camera. Drops
 * fall with a little wind; any that leave the box wrap round to the other
 * side, so the rain never runs out.
 */

const BOX = { half: 40, height: 30 };
const WIND = { x: 1.2, z: 0.7 };

/** Keep a coordinate within half a box of the centre, wrapping round. */
function wrap(value: number, centre: number): number {
  let rel = value - centre;
  if (rel > BOX.half) rel -= 2 * BOX.half;
  if (rel < -BOX.half) rel += 2 * BOX.half;
  return centre + rel;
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
    this.lines.visible = intensity > 0;
  }

  update(dt: number, around: THREE.Vector3): void {
    if (this.intensity <= 0) return;
    const count = Math.floor(this.max * this.intensity);
    // Drizzle falls slower and in shorter streaks.
    const fall = 0.55 + 0.45 * this.intensity;
    const streak = 0.12 + 0.35 * this.intensity;
    const d = this.drops;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const v = this.speed[i]! * fall;
      let y = d[i3 + 1]! - v * dt;
      if (y < 0) y += BOX.height;
      // Drift with the wind, wrapping horizontally to stay round the camera.
      const x = wrap(d[i3]! + WIND.x * dt, around.x);
      const z = wrap(d[i3 + 2]! + WIND.z * dt, around.z);
      d[i3] = x;
      d[i3 + 1] = y;
      d[i3 + 2] = z;
      const p = i * 6;
      this.positions[p] = x;
      this.positions[p + 1] = y;
      this.positions[p + 2] = z;
      this.positions[p + 3] = x - WIND.x * streak * 0.1;
      this.positions[p + 4] = y + v * streak * 0.1 + streak;
      this.positions[p + 5] = z - WIND.z * streak * 0.1;
    }
    this.geometry.setDrawRange(0, count * 2);
    this.geometry.attributes.position!.needsUpdate = true;
    this.material.opacity = 0.2 + 0.2 * this.intensity;
  }
}
