import * as THREE from 'three/webgpu';
import type { Pose } from '../sim';
import { RAIL_TOP } from './trackMesh';

/**
 * A grey-box open wagon standing in for rolling stock, used to drive a
 * single track position around the yard. Local +x is the wagon's front.
 */
export function createWagonMarker(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(5.5, 1.4, 2.4),
    new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.9 }),
  );
  body.position.y = RAIL_TOP + 0.6 + 0.7;
  const under = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 0.6, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x1e1b18, roughness: 1 }),
  );
  under.position.y = RAIL_TOP + 0.35;
  // A white end panel marks the front.
  const front = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 1.2, 2.2),
    new THREE.MeshStandardMaterial({ color: 0xe8e2d0 }),
  );
  front.position.set(2.78, body.position.y, 0);
  g.add(body, under, front);
  return g;
}

export function placeOnTrack(obj: THREE.Object3D, pose: Pose): void {
  obj.position.set(pose.x, pose.y, pose.z);
  obj.rotation.y = -pose.heading;
}
