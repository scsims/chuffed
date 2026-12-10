import * as THREE from 'three/webgpu';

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

  /** Show only the chunks near enough to the camera to see. */
  update(camera: THREE.Vector3): void {
    const r2 = this.range * this.range;
    for (const c of this.chunks) c.group.visible = (c.x - camera.x) ** 2 + (c.z - camera.z) ** 2 < r2;
  }
}
