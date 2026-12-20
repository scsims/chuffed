import * as THREE from 'three/webgpu';

/**
 * Hides fixed meshes that lie wholly beyond the fog, where they'd only be
 * drawn the colour of the sky. The fog closes in with rain and at night, so
 * what's hidden is worked out each frame from the fog's far distance.
 *
 * The renderer already skips what's outside the view; this skips what's
 * inside it but lost in the smog, which in a city seen from the footplate
 * is most of it. Only plain meshes are taken: instanced ones are chunked
 * and shown by distance on their own (see `Chunked`).
 */
export class FogCull {
  private readonly items: Array<{ mesh: THREE.Mesh; centre: THREE.Vector3; radius: number }> = [];

  /** Takes every plain mesh under `root`; their places must not change after. */
  add<T extends THREE.Object3D>(root: T): T {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
      const g = mesh.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const sphere = g.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
      this.items.push({ mesh, centre: sphere.center, radius: sphere.radius });
    });
    return root;
  }

  update(camera: THREE.Vector3, far: number): void {
    for (const it of this.items) it.mesh.visible = it.centre.distanceTo(camera) - it.radius < far;
  }
}
