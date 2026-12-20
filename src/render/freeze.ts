import type * as THREE from 'three/webgpu';

/**
 * Scenery that never moves: work out its matrices once, then have three.js
 * leave it out of every frame's matrix update. Without this the renderer
 * walks the whole city, all its trees and every parked cart each frame,
 * recomputing matrices that can't have changed. (Turning off three's own
 * updating isn't enough: it still goes through every part to ask.) Showing
 * and hiding parts still works; moving them doesn't.
 */
export function freeze<T extends THREE.Object3D>(o: T): T {
  o.updateMatrixWorld(true);
  o.traverse((x) => {
    x.matrixAutoUpdate = false;
    x.matrixWorldAutoUpdate = false;
  });
  o.updateMatrixWorld = () => {};
  return o;
}

/** Part of something frozen, that's been moved (or turned) after all: where it and what's on it are now. */
export function moved(o: THREE.Object3D): void {
  o.traverse((x) => {
    x.updateMatrix();
    x.matrixWorld.multiplyMatrices(x.parent!.matrixWorld, x.matrix);
  });
}
