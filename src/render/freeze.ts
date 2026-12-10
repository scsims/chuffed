import type * as THREE from 'three/webgpu';

/**
 * Scenery that never moves: work out its matrices once, then have three.js
 * leave it out of every frame's matrix update. Without this the renderer
 * walks the whole city, all its trees and every parked cart each frame,
 * recomputing matrices that can't have changed. Showing and hiding parts
 * still works; moving them doesn't.
 */
export function freeze<T extends THREE.Object3D>(o: T): T {
  o.updateMatrixWorld(true);
  o.traverse((x) => {
    x.matrixAutoUpdate = false;
    x.matrixWorldAutoUpdate = false;
  });
  return o;
}
