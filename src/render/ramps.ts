import * as THREE from 'three/webgpu';
import type { Ramp, Track } from '../sim';
import { freeze } from './freeze';
import { RAIL_TOP } from './trackMesh';

/** Its length, m, and how far its top stands over the rails, for the shoe to ride up on. */
const LENGTH = 12.2;
const PROUD = 0.09;
const SLOPE = 2.4;

/** The bar on edge, sloped down at both ends: x along the line, from the rails' tops up. */
function bar(): THREE.BufferGeometry {
  const half = LENGTH / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half, -0.05);
  shape.lineTo(half, -0.05);
  shape.lineTo(half, -0.03);
  shape.lineTo(half - SLOPE, PROUD);
  shape.lineTo(-half + SLOPE, PROUD);
  shape.lineTo(-half, -0.03);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }).translate(0, 0, -0.025);
}

/** The ramps of the Great Western's automatic train control: a steel bar on a longitudinal timber, between the rails just short of each distant signal. */
export function createRamps(ramps: readonly Ramp[], track: Track): THREE.Group {
  const g = new THREE.Group();
  g.name = 'train control ramps';
  const steel = new THREE.MeshStandardMaterial({ color: 0x7a7772, roughness: 0.35, metalness: 0.8 });
  const timber = new THREE.MeshStandardMaterial({ color: 0x2e2721, roughness: 0.9 });
  const parts = [new THREE.InstancedMesh(bar(), steel, ramps.length), new THREE.InstancedMesh(new THREE.BoxGeometry(LENGTH + 0.4, 0.12, 0.2).translate(0, -0.11, 0), timber, ramps.length)];
  const along = new THREE.Vector3();
  const m = new THREE.Matrix4();
  ramps.forEach(({ at }, i) => {
    const [from, to] = [-LENGTH / 2, LENGTH / 2].map((d) => track.poseAt(track.move(at, d).position));
    along.set(to!.x - from!.x, to!.y - from!.y, to!.z - from!.z).normalize();
    const right = new THREE.Vector3(-along.z, 0, along.x).normalize();
    m.makeBasis(along, new THREE.Vector3().crossVectors(right, along), right);
    m.setPosition((from!.x + to!.x) / 2, (from!.y + to!.y) / 2 + RAIL_TOP, (from!.z + to!.z) / 2);
    for (const p of parts) p.setMatrixAt(i, m);
  });
  for (const p of parts) p.receiveShadow = true;
  g.add(...parts);
  return freeze(g);
}
