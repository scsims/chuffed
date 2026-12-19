import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Pose } from '../sim';
import { TIP_AXIS } from './vehicleMesh';

/**
 * A wagon tippler's cage: two great toothed rings the wagon stands within,
 * joined by girders, with a length of track through them and clamps over
 * the wagon's top. It turns about a line through the wagon's middle, wagon
 * and all, over the hopper beneath.
 */

const STEEL = new THREE.MeshStandardMaterial({ color: 0x4c4a46, roughness: 0.7, metalness: 0.5 });
const RAIL = new THREE.MeshStandardMaterial({ color: 0x6a5a4c, roughness: 0.6, metalness: 0.6 });
/** The rings' radius: clear of an engine on the next road, m. */
const RADIUS = 2;
/** From the middle to each ring, within the wagon's buffers, m. */
const HALF = 2.5;

export class TipplerCage {
  readonly group = new THREE.Group();
  private readonly cage = new THREE.Group();

  constructor(at: Pose) {
    this.group.position.set(at.x, at.y, at.z);
    this.group.rotation.y = -at.heading;
    this.cage.position.y = TIP_AXIS;
    const steel: THREE.BufferGeometry[] = [];
    const block = (into: THREE.BufferGeometry[], c: [number, number, number], size: [number, number, number]) => into.push(new THREE.BoxGeometry(...size).translate(...c));
    for (const x of [-HALF, HALF]) {
      steel.push(new THREE.TorusGeometry(RADIUS, 0.11, 6, 40).rotateY(Math.PI / 2).translate(x, 0, 0));
      // Its teeth, for the pinion that turns it.
      for (let i = 0; i < 36; i++) steel.push(new THREE.BoxGeometry(0.18, 0.1, 0.12).translate(0, RADIUS + 0.12, 0).rotateX((i / 36) * Math.PI * 2).translate(x, 0, 0));
    }
    // Girders ring to ring: under the track, at the sides, and the clamps over the top.
    for (const a of [0.55, 1.15, 1.75, -0.55, -1.15, -1.75, 2.5, -2.5]) steel.push(new THREE.BoxGeometry(2 * HALF, 0.16, 0.16).translate(0, RADIUS - 0.12, 0).rotateX(a));
    const rail: THREE.BufferGeometry[] = [];
    for (const z of [-0.75, 0.75]) block(rail, [0, -TIP_AXIS + 0.24, z], [2 * HALF + 0.4, 0.16, 0.08]);
    this.cage.add(new THREE.Mesh(mergeGeometries(steel)!, STEEL), new THREE.Mesh(mergeGeometries(rail)!, RAIL));
    for (const m of this.cage.children) m.castShadow = true;
    this.group.add(this.cage);
  }

  /** Turned as far as the wagon in it. */
  update(angle: number): void {
    this.cage.rotation.x = -angle;
  }
}
