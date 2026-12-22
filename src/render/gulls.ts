import * as THREE from 'three/webgpu';
import type { Shore } from '../world';

/**
 * Gulls along the shore near whoever's looking: a score of them wheeling
 * over the sea at the water's edge, gliding into the wind and now and then beating
 * their wings. They go with the watcher from place to place along it.
 */

const COUNT = 18;
/** They're only there within this of the shore, m, and by day. */
const NEAR = 450;

/** One wing from its root out, a bend at the wrist: mirrored for the other. */
function wing(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // x ahead, z out along the wing.
  const root = [0.13, 0, 0.03, -0.12, 0, 0.03];
  const wrist = [0.16, 0.09, 0.32, -0.04, 0.09, 0.3];
  const tip = [-0.14, 0.05, 0.68];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...root, ...wrist, ...tip], 3));
  // The wing tips are black.
  g.setAttribute('color', new THREE.Float32BufferAttribute([0.75, 0.76, 0.78, 0.8, 0.8, 0.8, 0.5, 0.52, 0.55, 0.72, 0.73, 0.74, 0.04, 0.04, 0.04], 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  g.computeVertexNormals();
  return g;
}

function body(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 7, 5).scale(0.24, 0.065, 0.065);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.82), 3));
  return g;
}

export class Gulls {
  readonly group = new THREE.Group();
  private readonly body: THREE.InstancedMesh;
  private readonly wings: [THREE.InstancedMesh, THREE.InstancedMesh];
  private t = 0;
  private readonly birds = Array.from({ length: COUNT }, (_, i) => {
    const r = (n: number) => (Math.sin(i * 91.7 + n * 47.3) * 43758.5453) % 1;
    const u = (n: number) => Math.abs(r(n));
    return { along: r(1) * 190, out: 6 + u(2) * 45, up: 4 + u(3) * 22, round: 9 + u(4) * 26, speed: (0.16 + 0.14 * u(5)) * (r(6) < 0 ? -1 : 1), phase: u(7) * 40 };
  });

  constructor(private readonly shore: Shore) {
    this.group.name = 'gulls';
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    const right = wing();
    const left = wing().scale(1, 1, -1);
    this.body = new THREE.InstancedMesh(body(), material, COUNT);
    this.wings = [new THREE.InstancedMesh(right, material, COUNT), new THREE.InstancedMesh(left, material, COUNT)];
    for (const m of [this.body, ...this.wings]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.group.visible = false;
  }

  private readonly m = new THREE.Matrix4();
  private readonly flap = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly at = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  update(dt: number, eye: THREE.Vector3, daylight: number): void {
    this.t += dt;
    this.group.visible = daylight > 0.35 && Math.abs(this.shore.from(eye.x, eye.z)) < NEAR;
    if (!this.group.visible) return;
    this.birds.forEach((b, i) => {
      // Each keeps to its own beat of the shore, 400 m long, and the watcher's always somewhere along one.
      const home = Math.round((eye.x - b.along) / 400) * 400 + b.along;
      const a = this.t * b.speed + b.phase;
      const x = home + Math.cos(a) * b.round * 1.6;
      // Out over the sea all the way round: never in over the line, nor into the cliffs.
      const reach = b.round * 1.6;
      let edge = -Infinity;
      for (let k = -4; k <= 4; k++) edge = Math.max(edge, this.shore.brink(home + (reach * k) / 4));
      const z = edge + b.out + (1 + Math.sin(a)) * b.round;
      const y = this.shore.level + b.up + 2 * Math.sin(this.t * 0.31 + b.phase);
      // Nose along the way it's going, banked into the turn.
      const way = Math.sign(b.speed);
      this.euler.set(way * 0.42, Math.atan2(-Math.cos(a) * way, -Math.sin(a) * 1.6 * way), 0);
      this.q.setFromEuler(this.euler);
      this.m.compose(this.at.set(x, y, z), this.q, this.one);
      this.body.setMatrixAt(i, this.m);
      const beating = Math.max(0, Math.sin(this.t * 0.5 + b.phase * 3)) ** 2;
      const lift = 0.12 + beating * 0.6 * Math.sin(this.t * 17 + b.phase);
      this.wings[0].setMatrixAt(i, this.flap.makeRotationX(-lift).premultiply(this.m));
      this.wings[1].setMatrixAt(i, this.flap.makeRotationX(lift).premultiply(this.m));
    });
    for (const m of [this.body, ...this.wings]) m.instanceMatrix.needsUpdate = true;
  }
}
