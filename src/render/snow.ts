import * as THREE from 'three/webgpu';
import { float, instancedDynamicBufferAttribute, mul, smoothstep, uv, vec3 } from 'three/tsl';
import { airLight } from './lighting';
import { hiddenIndoors, wrap, type Shelter } from './rain';
import { wind } from './wind';

/** Falling snow: soft flakes in a box that follows the camera, wandering down on the wind. */
const HALF = 17;
const HEIGHT = 16;
/** None so close to the camera as to fill the view, m. */
const CLEAR = 1.8;

export class Snow {
  readonly mesh: THREE.Mesh;
  private readonly p: Float32Array;
  private readonly sway: Float32Array;
  private readonly at: THREE.InstancedBufferAttribute;
  private intensity = 0;
  private time = 0;

  constructor(private readonly max = 5000) {
    this.p = new Float32Array(max * 3);
    this.sway = new Float32Array(max);
    const sizes = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      this.p[i * 3] = (Math.random() * 2 - 1) * HALF;
      this.p[i * 3 + 1] = Math.random() * HEIGHT;
      this.p[i * 3 + 2] = (Math.random() * 2 - 1) * HALF;
      this.sway[i] = Math.random() * 6.28;
      sizes[i] = 0.03 + Math.random() * 0.05;
    }
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.at.setUsage(THREE.DynamicDrawUsage);
    const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    material.positionNode = instancedDynamicBufferAttribute(this.at, 'vec3');
    material.scaleNode = instancedDynamicBufferAttribute(new THREE.InstancedBufferAttribute(sizes, 1), 'float');
    material.colorNode = mul(vec3(0.92, 0.94, 0.96), airLight);
    material.opacityNode = mul(smoothstep(0.5, 0.2, uv().sub(0.5).length()), float(0.8));
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** 0 for none, 1 for a heavy fall. */
  setIntensity(intensity: number): void {
    this.intensity = intensity;
  }

  update(dt: number, around: THREE.Vector3, shelter: Shelter): void {
    this.mesh.visible = this.intensity > 0.02 && shelter !== 'tunnel';
    if (!this.mesh.visible) return;
    this.time += dt;
    const count = Math.floor(this.max * Math.min(1, this.intensity));
    const { p } = this;
    const out = this.at.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      const s = this.sway[i]! + this.time * 1.3;
      const x = (p[j] = wrap(p[j]! + (wind.x + Math.sin(s) * 0.5) * dt, around.x, HALF));
      const y = (p[j + 1] = wrap(p[j + 1]! - (1.1 + 0.5 * Math.sin(this.sway[i]!)) * dt, around.y, HEIGHT / 2));
      const z = (p[j + 2] = wrap(p[j + 2]! + (wind.z + Math.cos(s * 0.8) * 0.5) * dt, around.z, HALF));
      out[j] = x;
      out[j + 1] = hiddenIndoors(shelter, x, z, around) || (x - around.x) ** 2 + (y - around.y) ** 2 + (z - around.z) ** 2 < CLEAR ** 2 ? -1000 : y;
      out[j + 2] = z;
    }
    this.at.needsUpdate = true;
    this.mesh.count = count;
  }
}
