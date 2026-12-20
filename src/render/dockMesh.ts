import * as THREE from 'three/webgpu';
import { craneRoads, DOCK, dockToWorld, mulberry32, range, type Docks } from '../world';
import { narrowBoat } from './boatMesh';
import { Kit, M, paint } from './kit';

/**
 * The docks' furniture, in the docks' frame (x along the line, z south):
 *
 * - the rails the cranes travel on (the cranes are craneMesh's, the ships
 *   shipMesh's);
 * - goods stacked along the quayside under the cranes;
 * - the swing bridge carrying the quay road over the entrance channel (apart,
 *   to be turned);
 * - bollards, crane rails, the cobbled quay road, and lamps.
 *
 * Every part of one material is merged into one mesh.
 */

const rotY = (a: number) => new THREE.Matrix4().makeRotationY(a);
const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

export function createDocksMesh(docks: Docks, seed: number): { group: THREE.Group; span: THREE.Group } {
  const group = new THREE.Group();
  group.name = 'docks';
  group.position.set(docks.origin.x, 0, docks.origin.z);
  group.rotation.y = -docks.origin.heading;
  const kit = new Kit();
  const rng = mulberry32((seed ^ 0x2d0c5) >>> 0);
  const { basin, channel, roads } = docks;

  // ---- The cranes' rails along each quay ----
  for (const q of craneRoads(docks)) for (const side of [-1, 1]) kit.box(M.rail, [(q.x0 + q.x1) / 2, 0.06, q.z + side * q.half], [q.x1 - q.x0, 0.12, 0.16]);

  // ---- Bollards along the quay edges ----
  for (let x = basin.x0 + 6; x < basin.x1 - 4; x += 14) kit.post(M.black, [x, 0, basin.z0 - 0.7], 0.22, 0.6, 10);
  for (let x = basin.x0 + 6; x < channel.x0 - DOCK.corner - 2; x += 14) kit.post(M.black, [x, 0, basin.z1 + 0.7], 0.22, 0.6, 10);

  // And by the cut corner, to warp a ship round on.
  for (const t of [0.15, 0.5, 0.85]) kit.post(M.black, [channel.x0 - DOCK.corner * (1 - t) - 0.5, 0, basin.z1 + DOCK.corner * t + 0.5], 0.22, 0.6, 10);

  // ---- The narrow boats in off the canal, between the ships ----
  for (const b of docks.boats) narrowBoat(kit, at(b.x, docks.waterLevel, b.z).multiply(rotY(b.west ? Math.PI : 0)), b);

  // ---- What's waiting on the quayside, under the cranes ----
  const stack = (x: number, z: number) => {
    const kind = Math.floor(rng() * 4);
    if (kind === 0) {
      for (let i = 0; i < 3; i++) for (let j = 0, n = 1 + Math.floor(rng() * 2); j < n; j++) kit.box(GOODS.bale, [x + i * 0.72, 0.42 + j * 0.8, z], [0.66, 0.78, 0.95]);
    } else if (kind === 1) {
      for (let i = 0; i < 2; i++) kit.box(GOODS.crate, [x + i * 1.25, 0.5, z], [1.1, 0.9 + rng() * 0.3, 1.1]);
    } else if (kind === 2) {
      for (let j = 0; j < 5; j++) kit.box(GOODS.timber, [x + (j % 2) * 0.2, 0.15 + j * 0.2, z], [4.4, 0.17, 1.1]);
    } else {
      for (let i = 0; i < 5; i++) kit.add(GOODS.cask, new THREE.CylinderGeometry(0.34, 0.34, 0.9, 12).translate(x + (i % 3) * 0.74, 0.5, z - 0.35 + Math.floor(i / 3) * 0.7));
    }
  };
  for (let x = basin.x0 + 12; x < basin.x1 - 10; x += range(rng, 5, 12)) if (rng() < 0.75) stack(x, roads.warehouse - 2.9);
  for (let x = basin.x0 + 12; x < channel.x0 - 14; x += range(rng, 5, 12)) if (rng() < 0.75 && x < channel.x0 - DOCK.corner) stack(x, roads.south + 4.6);

  // ---- The quay road, the swing bridge, and lamps ----
  const road = docks.quayRoad;
  const { bridge } = docks;
  kit.box(M.setts, [(road.x0 + bridge.x0) / 2, 0.04, road.z], [bridge.x0 - road.x0, 0.08, road.width]);
  kit.box(M.setts, [(bridge.x1 + road.x1) / 2, 0.04, road.z], [road.x1 - bridge.x1, 0.08, road.width]);
  const span = swingBridge(kit, docks);

  for (let x = basin.x0 + 10; x < basin.x1 - 5; x += 30) kit.lampPost(x, basin.z0 - 1.6);
  for (let x = road.x0 + 8; x < bridge.x0 - 4; x += 30) kit.lampPost(x, road.z - road.width / 2 - 0.6);
  for (let x = basin.x0 - 20; x < road.x1; x += 40) if (x < channel.x0 - 40 || x > channel.x1 + 4) kit.lampPost(x, channel.z1 - 2.4);
  kit.lampPost(bridge.x0 - 1, road.z - road.width / 2 - 0.6);
  kit.lampPost(bridge.x1 + 1, road.z + road.width / 2 + 0.6);

  kit.build(group);
  return { group, span };
}

const GOODS = { bale: paint(0x9a8560, 0.95), crate: paint(0x80613c, 0.9), timber: paint(0xa88352, 0.9), cask: paint(0x5c4128, 0.8) };
// ---- The swing bridge ---------------------------------------------------------------

/**
 * A bobtailed swing bridge: two plate girders, deepest over the pivot on
 * the west bank, the long arm spanning the channel and the short tail
 * weighted over the land.
 */
function swingBridge(quay: Kit, docks: Docks): THREE.Group {
  const { bridge, channel, quayRoad, origin } = docks;
  const pivot = channel.x0 - DOCK.pivot;
  const kit = new Kit();
  const width = quayRoad.width + 1;
  const girder = new THREE.Shape();
  girder.moveTo(bridge.x0, -0.4);
  girder.lineTo(bridge.x1, -0.4);
  girder.lineTo(bridge.x1, 0.9);
  girder.lineTo(pivot + 2.5, 2.6);
  girder.lineTo(pivot - 2.5, 2.6);
  girder.lineTo(bridge.x0, 1.4);
  girder.closePath();
  for (const side of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(girder, { depth: 0.35, bevelEnabled: false });
    g.translate(0, 0, bridge.z + side * (width / 2) - 0.175);
    kit.add(M.bridge, g);
    // Stiffeners down the girder's face.
    for (let x = bridge.x0 + 1.5; x < bridge.x1; x += 2.5) kit.box(M.bridge, [x, 0.6, bridge.z + side * (width / 2 + 0.2)], [0.12, 1.6, 0.1]);
  }
  kit.box(M.bridge, [(bridge.x0 + bridge.x1) / 2, -0.12, bridge.z], [bridge.x1 - bridge.x0, 0.36, width - 0.4]);
  kit.box(M.setts, [(bridge.x0 + bridge.x1) / 2, 0.07, bridge.z], [bridge.x1 - bridge.x0, 0.04, width - 0.8]);
  // The turntable ring and the bridge-man's hut, clear of the tail as it swings.
  quay.post(M.iron, [pivot, -0.05, bridge.z], 3.4, 0.12, 24);
  const hut = pivot - 9;
  quay.box(M.house, [hut, 1.3, bridge.z - width / 2 - 2.2], [2.2, 2.6, 2.4]);
  quay.box(M.glass, [hut, 1.6, bridge.z - width / 2 - 0.98], [1.2, 0.8, 0.04]);
  quay.box(M.iron, [hut, 2.7, bridge.z - width / 2 - 2.2], [2.6, 0.2, 2.8]);
  // About its pivot.
  const about = new THREE.Group();
  kit.build(about);
  for (const o of about.children) (o as THREE.Mesh).geometry.translate(-pivot, 0, -bridge.z);
  const p = dockToWorld(docks, pivot, bridge.z);
  about.name = 'quay road span';
  about.position.set(p.x, 0, p.z);
  about.rotation.y = -origin.heading;
  return about;
}
