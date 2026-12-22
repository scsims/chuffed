import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, mul, texture } from 'three/tsl';
import { airLight } from './lighting';
import { wind } from './wind';

/**
 * Billboard particles for smoke and steam: one instanced draw, simulated on
 * the CPU (a few thousand at most), with per-particle position, size,
 * colour and opacity streamed to the GPU each frame.
 */

export interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Starting and final size (width of the billboard), m. */
  size: number;
  endSize: number;
  life: number; // s
  /** Peak opacity. */
  alpha: number;
  r: number;
  g: number;
  b: number;
  /** How quickly it slows to drift with the wind, 1/s. */
  drag: number;
  /** Upward acceleration of warm gas, m/s². */
  buoyancy: number;
  /** The ground under it, if it's low enough to matter: it spreads up from there as it grows, not down through it. */
  floor?: number;
}

function softDisc(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ParticleSystem {
  readonly mesh: THREE.Mesh;
  private readonly max: number;
  private count = 0;
  // Simulation state, structure of arrays.
  private readonly p: Float32Array;
  private readonly v: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly rgb: Float32Array;
  private readonly drag: Float32Array;
  private readonly buoyancy: Float32Array;
  private readonly floor: Float32Array;
  /** 1 out in the wind, 0 where there's none. */
  private readonly blown: Float32Array;
  /** Whether a place is out of the wind, down a tunnel. */
  still: ((x: number, y: number, z: number) => boolean) | null = null;
  // GPU attributes.
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly sizeAttr: THREE.InstancedBufferAttribute;
  private readonly colourAttr: THREE.InstancedBufferAttribute;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;

  constructor(max = 3000) {
    this.max = max;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.rgb = new Float32Array(max * 3);
    this.drag = new Float32Array(max);
    this.buoyancy = new Float32Array(max);
    this.floor = new Float32Array(max);
    this.blown = new Float32Array(max);

    this.posAttr = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.sizeAttr = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.colourAttr = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    for (const a of [this.posAttr, this.sizeAttr, this.colourAttr, this.alphaAttr]) a.setUsage(THREE.DynamicDrawUsage);

    const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    // Laid over the picture as usual, but taking from its alpha as much as they hide: what's behind them
    // isn't to have its ambient occlusion drawn over the smoke (see postprocess.ts).
    material.blending = THREE.CustomBlending;
    material.blendSrc = THREE.SrcAlphaFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendSrcAlpha = THREE.ZeroFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    const disc = softDisc();
    material.positionNode = instancedDynamicBufferAttribute(this.posAttr, 'vec3');
    material.scaleNode = instancedDynamicBufferAttribute(this.sizeAttr, 'float');
    // Smoke and steam are lit by the sky: grey by day, near black at night.
    material.colorNode = mul(instancedDynamicBufferAttribute(this.colourAttr, 'vec3'), airLight);
    material.opacityNode = mul(instancedDynamicBufferAttribute(this.alphaAttr, 'float'), texture(disc).a);

    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.count = 0;
  }

  get alive(): number {
    return this.count;
  }

  spawn(s: ParticleSpawn): void {
    if (this.count >= this.max) return;
    const i = this.count++;
    const i3 = i * 3;
    this.p[i3] = s.x;
    this.p[i3 + 1] = s.y;
    this.p[i3 + 2] = s.z;
    this.v[i3] = s.vx;
    this.v[i3 + 1] = s.vy;
    this.v[i3 + 2] = s.vz;
    this.age[i] = 0;
    this.life[i] = s.life;
    this.size0[i] = s.size;
    this.size1[i] = s.endSize;
    this.alpha0[i] = s.alpha;
    this.rgb[i3] = s.r;
    this.rgb[i3 + 1] = s.g;
    this.rgb[i3 + 2] = s.b;
    this.drag[i] = s.drag;
    this.buoyancy[i] = s.buoyancy;
    this.floor[i] = s.floor ?? -Infinity;
    this.blown[i] = this.still?.(s.x, s.y, s.z) ? 0 : 1;
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        this.kill(i);
        continue;
      }
      const i3 = i * 3;
      const k = Math.min(1, this.drag[i]! * dt);
      this.v[i3]! += (wind.x * this.blown[i]! - this.v[i3]!) * k;
      this.v[i3 + 1]! -= this.v[i3 + 1]! * k - this.buoyancy[i]! * dt;
      this.v[i3 + 2]! += (wind.z * this.blown[i]! - this.v[i3 + 2]!) * k;
      this.p[i3]! += this.v[i3]! * dt;
      this.p[i3 + 1]! += this.v[i3 + 1]! * dt;
      this.p[i3 + 2]! += this.v[i3 + 2]! * dt;
      i++;
    }

    const pos = this.posAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    const colour = this.colourAttr.array as Float32Array;
    const alpha = this.alphaAttr.array as Float32Array;
    for (let j = 0; j < this.count; j++) {
      const t = this.age[j]! / this.life[j]!;
      const j3 = j * 3;
      pos[j3] = this.p[j3]!;
      pos[j3 + 2] = this.p[j3 + 2]!;
      // Expands quickly at first, then slowly.
      size[j] = this.size0[j]! + (this.size1[j]! - this.size0[j]!) * Math.sqrt(t);
      pos[j3 + 1] = Math.max(this.p[j3 + 1]!, this.floor[j]! + 0.42 * size[j]!);
      colour[j3] = this.rgb[j3]!;
      colour[j3 + 1] = this.rgb[j3 + 1]!;
      colour[j3 + 2] = this.rgb[j3 + 2]!;
      // Fade in over the first tenth of life, out over the rest.
      alpha[j] = this.alpha0[j]! * Math.min(1, t * 10) * (1 - t) * (1 - t);
    }
    for (const a of [this.posAttr, this.sizeAttr, this.colourAttr, this.alphaAttr]) a.needsUpdate = true;
    this.mesh.count = this.count;
  }

  /** Remove particle i by moving the last one into its place. */
  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    const i3 = i * 3;
    const l3 = last * 3;
    for (const arr of [this.p, this.v, this.rgb]) {
      arr[i3] = arr[l3]!;
      arr[i3 + 1] = arr[l3 + 1]!;
      arr[i3 + 2] = arr[l3 + 2]!;
    }
    for (const arr of [this.age, this.life, this.size0, this.size1, this.alpha0, this.drag, this.buoyancy, this.floor, this.blown]) {
      arr[i] = arr[last]!;
    }
  }
}
