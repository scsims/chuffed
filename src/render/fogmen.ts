import * as THREE from 'three/webgpu';
import type { SignalSpec, Track } from '../sim';
import { freeze } from './freeze';

/**
 * The fogmen: at each distant signal, a few yards short of it, a man in a
 * greatcoat and cap beside a brazier of hot coals, with a sheet-iron hut to
 * get into at his back. Only there when the fog's thick.
 */

const paint = (color: number, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
const COAT = paint(0x23262c);
const FACE = paint(0xb98a6c);
const IRON = paint(0x3a3430, 0.7);
const TARRED = paint(0x2b2824);
const COALS = new THREE.MeshStandardMaterial({ color: 0x40140a, emissive: 0xff5a1a, emissiveIntensity: 2.4, roughness: 1 });

/** From the rail's middle to the man, and back from the signal, m. */
const OUT = 2.9;
const SHORT_OF = 5;

function part(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

const SHAPES = {
  coat: new THREE.CylinderGeometry(0.17, 0.27, 1.05, 8),
  legs: new THREE.CylinderGeometry(0.13, 0.13, 0.5, 6),
  head: new THREE.SphereGeometry(0.12, 8, 6),
  cap: new THREE.CylinderGeometry(0.14, 0.13, 0.07, 8),
  arm: new THREE.CylinderGeometry(0.055, 0.06, 0.6, 6),
  basket: new THREE.CylinderGeometry(0.24, 0.18, 0.4, 8, 1, true),
  coals: new THREE.SphereGeometry(0.22, 8, 5),
  leg: new THREE.CylinderGeometry(0.02, 0.02, 0.35, 4),
  hut: new THREE.BoxGeometry(1, 1.8, 0.08),
  side: new THREE.BoxGeometry(0.06, 1.8, 0.8),
  roof: new THREE.BoxGeometry(1.15, 0.06, 1.05),
};

/** One post: x to the left of the line, z the way the trains go, the man at the middle. */
function createPost(): THREE.Group {
  const g = new THREE.Group();
  const arm = part(SHAPES.arm, COAT, -0.2, 1.05, 0.14);
  arm.rotation.x = -0.9;
  const roof = part(SHAPES.roof, TARRED, 0.95, 1.86, -0.6);
  roof.rotation.x = -0.12;
  g.add(
    part(SHAPES.legs, TARRED, 0, 0.25, 0), part(SHAPES.coat, COAT, 0, 0.92, 0), part(SHAPES.head, FACE, 0, 1.58, 0), part(SHAPES.cap, COAT, 0, 1.69, 0), arm,
    part(SHAPES.basket, IRON, 0.1, 0.52, 0.75), part(SHAPES.coals, COALS, 0.1, 0.6, 0.75),
    ...[0, 1, 2].map((i) => part(SHAPES.leg, IRON, 0.1 + 0.17 * Math.cos(i * 2.09), 0.17, 0.75 + 0.17 * Math.sin(i * 2.09))),
    part(SHAPES.hut, TARRED, 0.95, 0.9, -1), part(SHAPES.side, TARRED, 0.45, 0.9, -0.6), part(SHAPES.side, TARRED, 1.45, 0.9, -0.6), roof,
  );
  return g;
}

export class Fogmen {
  readonly group = new THREE.Group();
  private readonly posts: THREE.Group[];

  constructor(signals: readonly SignalSpec[], track: Track, ground: (x: number, z: number) => number) {
    this.group.name = 'fogmen';
    this.posts = signals.map(({ at }) => {
      const pose = track.poseAt(at);
      const forward = new THREE.Vector3(Math.cos(pose.heading), 0, Math.sin(pose.heading));
      const left = new THREE.Vector3(Math.sin(pose.heading), 0, -Math.cos(pose.heading));
      const post = createPost();
      post.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, new THREE.Vector3(0, 1, 0), forward));
      // Further back, if it's on a bridge or a viaduct, to where there's ground to stand on.
      let spot = { x: 0, y: 0, z: 0 };
      for (let back = SHORT_OF; back < 200; back += 10) {
        const p = track.poseAt(track.move({ ...at, dir: (-at.dir) as 1 | -1 }, back).position);
        // (Facing back: his side's the other hand.)
        const x = p.x - Math.sin(p.heading) * OUT;
        const z = p.z + Math.cos(p.heading) * OUT;
        spot = { x, y: Math.max(ground(x, z), p.y - 0.6), z };
        if (ground(x, z) > p.y - 1.5) break;
      }
      post.position.set(spot.x, spot.y, spot.z);
      post.visible = false;
      this.group.add(post);
      return post;
    });
    freeze(this.group);
  }

  /** `out`: whether they're called out; those beyond `far` from the camera aren't drawn. */
  update(out: boolean, camera: THREE.Vector3, far: number): void {
    this.group.visible = out;
    if (!out) return;
    for (const p of this.posts) p.visible = Math.hypot(p.position.x - camera.x, p.position.z - camera.z) < far;
  }
}
