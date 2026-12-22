import * as THREE from 'three/webgpu';
import { onCourse, RACE_GROUND, type Racecourse, type Terrain } from '../world';
import { Kit, paint } from './kit';

/** The circus, on the grass inside the racecourse: the big top on its king poles, the stable tents, and the living wagons drawn up behind. */

const CANVAS = paint(0xd9cba6, 0.95, 0, THREE.DoubleSide);
const RED = paint(0x9c2a20, 0.9, 0, THREE.DoubleSide);
const POLE = paint(0x4a3b2c, 0.9);
const WAGONS = [paint(0x2f4a3a, 0.6), paint(0x7a2a1c, 0.6), paint(0xb58a2c, 0.6)];
const ROOF = paint(0xd6d0bf, 0.8);

export function createCircus(r: Racecourse, terrain: Terrain): THREE.Group {
  const kit = new Kit();
  const radius = (r.depth - RACE_GROUND.stands - RACE_GROUND.margin) / 2;
  const across = -r.stands * (r.depth / 2 - RACE_GROUND.margin - radius);
  const frame = (u: number, v: number, turn = 0) => {
    const p = onCourse(r, u, v);
    return new THREE.Matrix4().makeRotationY(-r.angle + turn).setPosition(p.x, terrain.heightAt(p.x, p.z) + 0.1, p.z);
  };
  const u0 = -r.length * 0.12;

  // The big top: round ends, and a ridge between the two king poles; its walls, its eaves, and the canvas up to the poles.
  const m = frame(u0, across);
  const [half, round, eaves, top] = [9, 17, 3.6, 13];
  const sides = 32;
  /** Its edge at the eaves, `k` of the way round, and the pole that stretch is laced up to. */
  const edge = (k: number) => {
    const a = (k / sides) * 2 * Math.PI;
    const pole = Math.abs(Math.cos(a)) < 1e-6 ? 0 : Math.sign(Math.cos(a)) * half;
    return { x: pole + Math.cos(a) * round, z: Math.sin(a) * round, pole };
  };
  const tri = (mat: THREE.Material, pts: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.computeVertexNormals();
    kit.add(mat, g, m);
  };
  for (let i = 0; i < sides; i++) {
    const [p, q] = [edge(i), edge(i + 1)];
    const mat = i % 2 ? RED : CANVAS;
    // Slack between the eaves and the pole.
    const mid = (e: typeof p) => [e.pole + (e.x - e.pole) * 0.5, eaves + (top - eaves) * 0.4, e.z * 0.5] as const;
    const [pm, qm] = [mid(p), mid(q)];
    tri(mat, [p.x, eaves, p.z, ...pm, q.x, eaves, q.z, q.x, eaves, q.z, ...pm, ...qm]);
    tri(mat, [...pm, p.pole, top, 0, ...qm, ...qm, p.pole, top, 0, q.pole, top, 0]);
    tri(CANVAS, [p.x, 0, p.z, p.x, eaves, p.z, q.x, 0, q.z, q.x, 0, q.z, p.x, eaves, p.z, q.x, eaves, q.z]);
    if (i % 2 === 0) kit.bar(POLE, [p.x, eaves, p.z], [p.pole + (p.x - p.pole) * 1.22, 0, p.z * 1.22], 0.05, m);
  }
  for (const s of [-1, 1]) {
    kit.post(POLE, [s * half, 0, 0], 0.22, top + 3, 8, m);
    kit.box(s > 0 ? WAGONS[2]! : RED, [s * half + 1.1, top + 2.4, 0], [2, 1, 0.05], m);
  }
  // The way in, on the side by the stands, with its painted front.
  const side = r.stands;
  kit.box(RED, [0, 2.6, side * (round + 3)], [12, 5.2, 0.3], m);
  kit.box(CANVAS, [0, 1.5, side * (round + 3.2)], [3.4, 3, 0.3], m);
  kit.box(WAGONS[2]!, [0, 5.4, side * (round + 3)], [12.6, 0.5, 0.5], m);

  // The stable tents, for the horses and the elephants, on the railway's side.
  for (const u of [-20, 14]) {
    const t = frame(u0 + u, across - side * 30);
    const shape = new THREE.Shape([new THREE.Vector2(-4, 0), new THREE.Vector2(-4, 2.2), new THREE.Vector2(0, 4.6), new THREE.Vector2(4, 2.2), new THREE.Vector2(4, 0)]);
    kit.add(CANVAS, new THREE.ExtrudeGeometry(shape, { depth: 24, bevelEnabled: false }).translate(0, 0, -12).rotateY(Math.PI / 2), t);
  }
  // The living wagons, in a row at the end.
  for (let i = 0; i < 9; i++) {
    const w = frame(u0 - 46 - (i % 2) * 1.5, across - 26 + i * 6.5, 0.1 * ((i % 3) - 1));
    kit.box(WAGONS[i % 3]!, [0, 1.9, 0], [5.6, 2.1, 2.2], w);
    kit.box(ROOF, [0, 3.05, 0], [6, 0.2, 2.5], w);
    for (const x of [-1.9, 1.9]) for (const z of [-1, 1]) kit.add(POLE, new THREE.CylinderGeometry(0.45, 0.45, 0.12, 12).rotateX(Math.PI / 2).translate(x, 0.45, z), w);
  }
  const group = new THREE.Group();
  group.name = 'circus';
  kit.build(group);
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return group;
}
