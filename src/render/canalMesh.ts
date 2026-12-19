import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CANAL, type Canal, type CanalArm, type CanalRailBridge } from '../world';
import { narrowBoat } from './boatMesh';
import { Kit } from './kit';
import { addLock } from './lockMesh';

/**
 * What's on and over the canals: the railway's bridges across them, riveted
 * plate girders either side of the tracks on a deck of troughs, the
 * ballast carried over; the narrow boats; and the lock up to the docks.
 */

const IRON = new THREE.MeshStandardMaterial({ color: 0x2c3133, roughness: 0.65, metalness: 0.4 });

/** The girders' depth below the rails and height above them, m. */
const GIRDER = { below: CANAL.railDeck, above: 1.1, thick: 0.35 };

export function createCanalFeatures(canals: readonly Canal[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'canals';
  const iron: THREE.BufferGeometry[] = [];
  const kit = new Kit();
  for (const c of canals) {
    for (const b of c.underRail) railBridge(b, iron);
    for (const b of c.boats) narrowBoat(kit, new THREE.Matrix4().makeRotationY(-b.angle).setPosition(b.x, CANAL.level, b.z), b);
    if ('lock' in c) addLock(kit, c as CanalArm);
  }
  if (iron.length) {
    const merged = mergeGeometries(iron.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    for (const g of iron) g.dispose();
    const mesh = new THREE.Mesh(merged, IRON);
    mesh.name = 'canal:rail bridges';
    group.add(mesh);
  }
  kit.build(group);
  return group;
}

/** A box at a place, turned to an angle about the vertical: x along it, z across. */
function placed(sx: number, sy: number, sz: number, x: number, y: number, z: number, at: { x: number; z: number; angle: number }): THREE.BufferGeometry {
  return new THREE.BoxGeometry(sx, sy, sz)
    .translate(x, y, z)
    .rotateY(-at.angle)
    .translate(at.x, 0, at.z);
}

function railBridge(b: CanalRailBridge, out: THREE.BufferGeometry[]): void {
  // The deck under the ballast, wall to wall.
  out.push(placed(b.length, GIRDER.below - 0.25, b.width, 0, -(GIRDER.below + 0.25) / 2, 0, b));
  for (const side of [-1, 1]) {
    const z = side * (b.width / 2 + GIRDER.thick / 2);
    // The web, and a flange top and bottom.
    out.push(placed(b.length, GIRDER.below + GIRDER.above, GIRDER.thick, 0, (GIRDER.above - GIRDER.below) / 2, z, b));
    for (const y of [-GIRDER.below, GIRDER.above]) out.push(placed(b.length, 0.12, 0.9, 0, y, z, b));
    // Stiffeners down the web, outside.
    for (let x = -b.length / 2 + 0.6; x <= b.length / 2 - 0.5; x += 1.6) out.push(placed(0.14, GIRDER.below + GIRDER.above, 0.25, x, (GIRDER.above - GIRDER.below) / 2, z + side * 0.25, b));
  }
}
