import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoadVehicle, RoadVehicleKind } from '../world';
import { Chunked } from './chunks';

/**
 * Road vehicles, instanced: each kind is a handful of parts per material
 * (its paint, black ironwork, bare wood, wheels, the horse, the load),
 * merged, and drawn once for every vehicle of that kind. Paint and the
 * horse's coat vary per vehicle.
 *
 * Models are in their own frame: x forward, z to the right, y up, the
 * origin on the ground under the middle.
 */

type Slot = 'paint' | 'black' | 'wood' | 'wheel' | 'horse' | 'load' | 'glass' | 'tilt';

/** Period paints: carters' greens, maroons, blues and browns, and a few in black. */
const PAINTS = [0x243a28, 0x481816, 0x1c2638, 0x463224, 0x1d1c1b, 0x544522, 0x2f4048, 0x5e211a];
/** Horses: bay, chestnut, black, grey, dun. */
const COATS = [0x4a2a18, 0x6b3a1e, 0x1a1614, 0x8a8680, 0x7a6448];

const MATERIALS: Record<Slot, THREE.MeshStandardMaterial> = {
  paint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.1 }),
  black: new THREE.MeshStandardMaterial({ color: 0x1a1918, roughness: 0.7, metalness: 0.2 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x5c4a36, roughness: 0.9 }),
  wheel: new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.75, metalness: 0.2 }),
  horse: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
  load: new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.95 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x3a4248, roughness: 0.2, metalness: 0.4 }),
  tilt: new THREE.MeshStandardMaterial({ color: 0x4a4a3c, roughness: 0.95 }),
};

type Parts = Partial<Record<Slot, THREE.BufferGeometry[]>>;

const box = (l: number, h: number, w: number, x: number, y: number, z: number) => new THREE.BoxGeometry(l, h, w).translate(x, y, z);
const cylX = (r: number, l: number, x: number, y: number, z: number, n = 10) => new THREE.CylinderGeometry(r, r, l, n).rotateZ(Math.PI / 2).translate(x, y, z);
/** A wheel on the ground at (x, ±z): a tyre and a hub, its axle across. */
const wheel = (r: number, x: number, z: number, width = 0.12) => new THREE.CylinderGeometry(r, r, width, 16).rotateX(Math.PI / 2).translate(x, r, z);
const hub = (r: number, x: number, z: number) => new THREE.CylinderGeometry(r * 0.25, r * 0.25, 0.2, 8).rotateX(Math.PI / 2).translate(x, r, z);

function add(p: Parts, slot: Slot, ...g: THREE.BufferGeometry[]): void {
  (p[slot] ??= []).push(...g);
}

/** A horse standing in shafts, its middle at x, facing +x. */
function horse(p: Parts, x: number): void {
  const body = new THREE.CapsuleGeometry(0.33, 1.0, 4, 10).rotateZ(Math.PI / 2).translate(x, 1.3, 0);
  const neck = new THREE.CylinderGeometry(0.16, 0.26, 0.85, 8).rotateZ(-0.75).translate(x + 0.85, 1.72, 0);
  const head = new THREE.BoxGeometry(0.55, 0.24, 0.22).rotateZ(-0.5).translate(x + 1.22, 1.98, 0);
  const legs = [-0.5, 0.5].flatMap((dx) => [-0.17, 0.17].map((dz) => new THREE.CylinderGeometry(0.06, 0.05, 1.05, 6).translate(x + dx, 0.53, dz)));
  const tail = new THREE.CylinderGeometry(0.05, 0.09, 0.7, 6).rotateZ(0.35).translate(x - 0.82, 1.05, 0);
  add(p, 'horse', body, neck, head, ...legs, tail);
  // The collar and harness, and the shafts back to the vehicle.
  add(p, 'black', new THREE.TorusGeometry(0.26, 0.07, 6, 12).rotateY(Math.PI / 2).rotateZ(-0.6).translate(x + 0.62, 1.55, 0));
  add(p, 'black', box(0.12, 0.05, 0.72, x, 1.62, 0));
}

function shafts(p: Parts, from: number, to: number, y: number): void {
  for (const z of [-0.4, 0.4]) add(p, 'wood', cylX(0.035, to - from, (from + to) / 2, y, z, 6));
}

const BUILDERS: Record<RoadVehicleKind, () => Parts> = {
  /** A two-wheeled coal cart, tipped back on its shafts as horses stood, sacks of coal aboard. */
  coalCart() {
    const p: Parts = {};
    add(p, 'paint', box(1.8, 0.55, 1.4, -1.1, 1.1, 0), box(1.9, 0.06, 1.5, -1.1, 1.4, 0));
    add(p, 'black', box(1.8, 0.08, 1.2, -1.1, 0.82, 0));
    for (const z of [-0.78, 0.78]) add(p, 'wheel', wheel(0.68, -1.0, z), hub(0.68, -1.0, z));
    for (let i = 0; i < 6; i++) add(p, 'load', new THREE.CapsuleGeometry(0.2, 0.35, 3, 8).rotateZ(Math.PI / 2).translate(-1.6 + (i % 3) * 0.5, 1.55, i < 3 ? -0.3 : 0.3));
    shafts(p, -0.2, 1.6, 1.15);
    horse(p, 1.4);
    return p;
  },
  /** A brewer's or carrier's four-wheeled dray: a flat bed, barrels or crates, and a horse. */
  dray() {
    const p: Parts = {};
    add(p, 'paint', box(3.4, 0.16, 1.8, -1.4, 1.05, 0), box(0.1, 0.5, 1.8, -3.05, 1.35, 0));
    add(p, 'black', box(3.2, 0.12, 1.0, -1.4, 0.85, 0), box(0.5, 0.06, 0.9, -0.1, 1.55, 0));
    for (const z of [-0.95, 0.95]) add(p, 'wheel', wheel(0.62, -2.5, z), wheel(0.42, -0.4, z), hub(0.62, -2.5, z), hub(0.42, -0.4, z));
    for (let i = 0; i < 4; i++) add(p, 'wood', new THREE.CylinderGeometry(0.3, 0.3, 0.75, 12).rotateZ(Math.PI / 2).translate(-2.6 + i * 0.6, 1.45, i % 2 ? 0.35 : -0.35));
    add(p, 'wood', box(0.6, 0.6, 0.6, -2.3, 1.43, 0.45), box(0.6, 0.5, 0.6, -1.6, 1.38, -0.45));
    shafts(p, 0.1, 2.1, 1.05);
    horse(p, 1.9);
    return p;
  },
  /** A petrol lorry: bonnet and radiator, a cab with a roof, a dropside body. */
  lorry() {
    const p: Parts = {};
    add(p, 'black', box(5.6, 0.18, 0.9, 0, 0.72, 0), box(0.12, 0.72, 0.82, 2.72, 1.28, 0));
    add(p, 'paint', box(1.0, 0.68, 0.9, 2.2, 1.28, 0)); // bonnet
    add(p, 'paint', box(1.0, 1.3, 1.8, 1.2, 1.6, 0), box(1.3, 0.08, 1.9, 1.2, 2.3, 0)); // cab and roof
    add(p, 'glass', box(0.04, 0.5, 1.5, 1.72, 1.95, 0));
    add(p, 'paint', box(3.4, 0.1, 2.0, -1.2, 1.05, 0));
    for (const z of [-1, 1]) add(p, 'paint', box(3.4, 0.45, 0.06, -1.2, 1.32, z * 0.97));
    add(p, 'paint', box(0.06, 0.45, 2.0, -2.9, 1.32, 0));
    // Mudguards over the wheels, and a tarpaulin over the load.
    for (const z of [-0.85, 0.85]) {
      add(p, 'wheel', wheel(0.45, 2.0, z, 0.18), wheel(0.48, -1.9, z, 0.3), hub(0.45, 2.0, z), hub(0.48, -1.9, z));
      add(p, 'black', box(0.95, 0.04, 0.28, 2.0, 0.98, z * 1.03));
    }
    add(p, 'tilt', box(2.6, 0.55, 1.8, -1.3, 1.6, 0));
    return p;
  },
  /** An undertype steam wagon: the boiler in the cab at the front, its chimney through the roof. */
  steamWagon() {
    const p: Parts = {};
    add(p, 'black', box(5.8, 0.2, 0.9, 0, 0.75, 0));
    add(p, 'paint', box(1.3, 1.6, 2.0, 2.2, 1.75, 0), box(1.5, 0.08, 2.1, 2.15, 2.6, 0));
    add(p, 'black', new THREE.CylinderGeometry(0.3, 0.3, 1.2, 12).translate(2.45, 1.5, 0), new THREE.CylinderGeometry(0.09, 0.09, 1.1, 8).translate(2.45, 3.0, 0));
    add(p, 'glass', box(0.04, 0.55, 1.6, 2.86, 2.1, 0));
    add(p, 'wood', box(3.8, 0.12, 2.1, -1.0, 1.1, 0));
    for (const z of [-1, 1]) add(p, 'wood', box(3.8, 0.4, 0.06, -1.0, 1.36, z * 1.02));
    for (const z of [-0.88, 0.88]) add(p, 'wheel', wheel(0.5, 2.1, z, 0.2), wheel(0.5, -1.6, z, 0.32), hub(0.5, 2.1, z), hub(0.5, -1.6, z));
    for (let i = 0; i < 6; i++) add(p, 'wood', box(0.55, 0.5, 0.55, -2.4 + (i % 3) * 0.75, 1.42, i < 3 ? -0.4 : 0.4));
    return p;
  },
  /** A small delivery van, all box, a bonnet in front. */
  van() {
    const p: Parts = {};
    add(p, 'black', box(4.0, 0.15, 0.8, 0, 0.6, 0));
    add(p, 'paint', box(0.8, 0.6, 0.85, 1.7, 1.0, 0), box(3.0, 1.7, 1.7, -0.4, 1.55, 0), box(3.1, 0.08, 1.75, -0.4, 2.44, 0));
    add(p, 'glass', box(0.04, 0.45, 1.4, 1.11, 1.85, 0));
    for (const z of [-0.78, 0.78]) add(p, 'wheel', wheel(0.38, 1.5, z, 0.16), wheel(0.38, -1.4, z, 0.16), hub(0.38, 1.5, z), hub(0.38, -1.4, z));
    return p;
  },
  /** A coster's barrow: a shallow tray on two big wheels, handles to the front. */
  barrow() {
    const p: Parts = {};
    add(p, 'paint', box(1.6, 0.2, 0.95, -0.2, 0.85, 0));
    add(p, 'wood', box(1.5, 0.12, 0.85, -0.2, 0.98, 0));
    for (const z of [-0.55, 0.55]) add(p, 'wheel', wheel(0.55, -0.2, z, 0.06), hub(0.55, -0.2, z));
    for (const z of [-0.38, 0.38]) add(p, 'wood', cylX(0.03, 0.9, 1.0, 0.85, z, 6));
    for (const z of [-0.38, 0.38]) add(p, 'wood', new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6).translate(-0.85, 0.42, z));
    // A load of crates or sacks.
    add(p, 'load', box(0.5, 0.35, 0.5, -0.5, 1.2, 0.15), box(0.45, 0.3, 0.45, 0.05, 1.18, -0.15));
    return p;
  },
};

/** Each kind's merged geometry per material, built once. */
const kindGeometry = new Map<RoadVehicleKind, Array<[Slot, THREE.BufferGeometry]>>();
function geometryOf(kind: RoadVehicleKind): Array<[Slot, THREE.BufferGeometry]> {
  let out = kindGeometry.get(kind);
  if (out) return out;
  out = [];
  for (const [slot, geometries] of Object.entries(BUILDERS[kind]()) as Array<[Slot, THREE.BufferGeometry[]]>) {
    const flat = geometries.map((g) => {
      const f = g.index ? g.toNonIndexed() : g;
      // Merging needs the same attributes everywhere.
      for (const name of Object.keys(f.attributes)) if (name !== 'position' && name !== 'normal') f.deleteAttribute(name);
      return f;
    });
    const merged = mergeGeometries(flat, false);
    for (const g of [...geometries, ...flat]) g.dispose();
    if (merged) out.push([slot, merged]);
  }
  kindGeometry.set(kind, out);
  return out;
}

export function createRoadVehicles(vehicles: readonly RoadVehicle[]): Chunked {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const colour = new THREE.Color();
  return new Chunked('road vehicles', vehicles, (indices) => {
    const byKind = new Map<RoadVehicleKind, RoadVehicle[]>();
    for (const i of indices) {
      const v = vehicles[i]!;
      const list = byKind.get(v.kind);
      if (list) list.push(v);
      else byKind.set(v.kind, [v]);
    }
    const meshes: THREE.Object3D[] = [];
    for (const [kind, list] of byKind) {
      for (const [slot, geometry] of geometryOf(kind)) {
        const mesh = new THREE.InstancedMesh(geometry, MATERIALS[slot], list.length);
        mesh.name = `road vehicles:${kind}:${slot}`;
        list.forEach((v, i) => {
          q.setFromAxisAngle(up, -v.angle);
          m.compose(new THREE.Vector3(v.x, 0, v.z), q, one);
          mesh.setMatrixAt(i, m);
          if (slot === 'paint') mesh.setColorAt(i, colour.setHex(PAINTS[Math.floor(v.paint * PAINTS.length)]!));
          if (slot === 'horse') mesh.setColorAt(i, colour.setHex(COATS[Math.floor(v.coat * COATS.length)]!));
        });
        mesh.computeBoundingSphere();
        meshes.push(mesh);
      }
    }
    return meshes;
  }, 160, 420);
}
