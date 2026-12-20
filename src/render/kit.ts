import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLamps, GASLIGHT, glowAtNight, OIL, type Lamp } from './lighting';

/** The waterside's paints, and a kit for building its furniture out of simple pieces, merged by material. */

export type V3 = [number, number, number];

export const paint = (color: number, roughness = 0.75, metalness = 0, side: THREE.Side = THREE.FrontSide) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, side });

export const M = {
  crane: paint(0x2c2e30, 0.6, 0.35),
  craneHouse: paint(0x5c605f, 0.7, 0.2),
  iron: paint(0x24282a, 0.6, 0.3),
  rail: paint(0x6d6a64, 0.4, 0.7),
  setts: paint(0x4e4b46, 0.9),
  hullBlack: paint(0x19191a, 0.55, 0.1, THREE.DoubleSide),
  hullRed: paint(0x6a2318, 0.7, 0, THREE.DoubleSide),
  bootTop: paint(0xcfcabd, 0.6, 0, THREE.DoubleSide),
  deck: paint(0x5e5040, 0.85, 0, THREE.DoubleSide),
  house: paint(0xcfc4a6, 0.7),
  hatch: paint(0x3a3f35, 0.9),
  mast: paint(0x8a6a3e, 0.6),
  black: paint(0x111111, 0.6),
  lifeboat: paint(0xe3ded2, 0.6),
  bridge: paint(0x3e4a4c, 0.55, 0.4),
  glass: glowAtNight(paint(0x1d2224, 0.2, 0.3), OIL, 0.35),
  lantern: glowAtNight(paint(0xd9d2bc, 0.3), GASLIGHT, 1.5),
};

/** Collects pieces by material, then merges each material's into one mesh. */
export class Kit {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  readonly lamps: Lamp[] = [];

  add(m: THREE.Material, g: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
    let geometry = g.index ? g.toNonIndexed() : g;
    if (geometry !== g) g.dispose();
    for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name) && !(name === 'color' && m.vertexColors)) geometry.deleteAttribute(name);
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
    geometry.clearGroups();
    if (matrix) geometry = geometry.applyMatrix4(matrix);
    let list = this.parts.get(m);
    if (!list) this.parts.set(m, (list = []));
    list.push(geometry);
  }

  box(m: THREE.Material, at: V3, size: V3, matrix?: THREE.Matrix4): void {
    this.add(m, new THREE.BoxGeometry(...size).translate(...at), matrix);
  }

  /** A square bar from a to b. */
  bar(m: THREE.Material, a: V3, b: V3, thick: number, matrix?: THREE.Matrix4): void {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const g = new THREE.BoxGeometry(thick, thick, d.length());
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    this.add(m, g, matrix);
  }

  /** An upright cylinder standing on `at`. */
  post(m: THREE.Material, at: V3, radius: number, height: number, segments = 10, matrix?: THREE.Matrix4, top = radius): void {
    this.add(m, new THREE.CylinderGeometry(top, radius, height, segments).translate(at[0], at[1] + height / 2, at[2]), matrix);
  }

  /** A lamp post with its lantern, its light falling on the quay. */
  lampPost(x: number, z: number, height = 4.6): void {
    this.post(M.iron, [x, 0, z], 0.09, height, 6, undefined, 0.055);
    this.box(M.lantern, [x, height + 0.2, z], [0.32, 0.42, 0.32]);
    this.add(M.iron, new THREE.ConeGeometry(0.26, 0.22, 4).rotateY(Math.PI / 4).translate(x, height + 0.52, z));
    this.lamps.push({ x, y: height + 0.2, z, ground: 0, pool: 6, halo: 2 });
  }

  build(group: THREE.Group): void {
    for (const [m, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, m);
      mesh.name = `docks:${(m as THREE.MeshStandardMaterial).color?.getHexString() ?? 'part'}`;
      group.add(mesh);
    }
    if (this.lamps.length > 0) group.add(createLamps(this.lamps));
  }
}

