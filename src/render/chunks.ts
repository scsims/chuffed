import * as THREE from 'three/webgpu';
import { QUALITY } from './quality';

/** The same things in another shape, for further off: 0 is in full, 1 plainer, 2 the plainest (see `showDetail`). */
export function plainer(full: THREE.InstancedMesh, shape: THREE.BufferGeometry, level: 1 | 2): THREE.InstancedMesh {
  const plain = new THREE.InstancedMesh(shape, full.material, full.count);
  plain.name = `${full.name}:${level === 1 ? 'plain' : 'far'}`;
  // (The very same places and colours: nothing more to hold.)
  plain.instanceMatrix = full.instanceMatrix;
  plain.instanceColor = full.instanceColor;
  plain.boundingSphere = full.boundingSphere;
  plain.castShadow = full.castShadow;
  plain.visible = false;
  full.userData.level = 0;
  plain.userData.level = level;
  return plain;
}

/** Draw what's in `group`, `d` m off, in the shape for that distance; what has only the one is left alone. */
export function showDetail(group: THREE.Object3D, d: number): void {
  const [close, middling] = QUALITY.plants as [number, number];
  const level = d < close ? 0 : d < middling ? 1 : 2;
  for (const o of group.children) if (o.userData.level !== undefined) o.visible = o.userData.level === level;
}

/**
 * Lots of small things (tufts of grass, parked carts) spread over the whole
 * city, split into square chunks so each chunk's instanced meshes can be
 * culled on their own: by the camera's view, and by distance, since
 * nothing past the fog can be seen anyway.
 */
export class Chunked {
  readonly group = new THREE.Group();
  private readonly chunks: Array<{ x: number; z: number; group: THREE.Group }> = [];

  /**
   * `build` makes the meshes for one chunk's share of `items`. Items are
   * placed by their x and z.
   */
  constructor(
    name: string,
    items: ReadonlyArray<{ x: number; z: number }>,
    build: (items: number[]) => THREE.Object3D[],
    private readonly size = 160,
    private readonly range = 620,
    /** Where the air's clear, they're shown out to this instead, m. */
    private readonly most = range,
  ) {
    this.group.name = name;
    const cells = new Map<string, number[]>();
    items.forEach((it, i) => {
      const k = `${Math.floor(it.x / size)},${Math.floor(it.z / size)}`;
      const list = cells.get(k);
      if (list) list.push(i);
      else cells.set(k, [i]);
    });
    for (const [k, list] of cells) {
      const [cx, cz] = k.split(',').map(Number) as [number, number];
      const group = new THREE.Group();
      group.add(...build(list));
      this.group.add(group);
      this.chunks.push({ x: (cx + 0.5) * size, z: (cz + 0.5) * size, group });
    }
  }

  /** Show only the chunks near enough to the camera to see, and in the detail for how far off they are. */
  update(camera: THREE.Vector3, fogFar = 0): void {
    const r2 = (fogFar > 0 ? Math.min(this.most, fogFar + this.size) : this.range) ** 2;
    for (const c of this.chunks) {
      const [dx, dz] = [Math.abs(c.x - camera.x), Math.abs(c.z - camera.z)];
      c.group.visible = dx * dx + dz * dz < r2;
      if (c.group.visible) showDetail(c.group, Math.hypot(Math.max(0, dx - this.size / 2), Math.max(0, dz - this.size / 2)));
    }
  }
}
