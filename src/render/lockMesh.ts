import * as THREE from 'three/webgpu';
import { CANAL, type CanalArm } from '../world';
import { M, paint, type Kit, type V3 } from './kit';

/**
 * The lock from the canal's arm up into the docks, empty, its gates shut;
 * the lock-keeper's house by it; and the iron bridge that carries the
 * canal's own towpath over the arm's mouth.
 */

const STONE = paint(0x77716a, 0.9);
const OAK = paint(0x2f2a22, 0.85);
const WHITE = paint(0xd8d2c2, 0.7);
const BRICK = paint(0x5f3a2c, 0.9);
const SLATE = paint(0x33353a, 0.85);
const PLANK = paint(0x5c4d39, 0.9);

export function addLock(kit: Kit, arm: CanalArm): void {
  const { lock } = arm;
  // Along it from its foot, x; y up from the quay.
  const m = new THREE.Matrix4().makeRotationY(-lock.angle).setPosition(lock.x, 0, lock.z);
  const half = lock.width / 2;
  const N = lock.length;
  const low = CANAL.level;

  // The copings and bollards; and the sill under the top gate, dry with the lock empty.
  for (const side of [-1, 1]) {
    kit.box(STONE, [N / 2, 0.06, side * (half + 0.35)], [N + 0.6, 0.16, 0.8], m);
    for (let x = 3; x < N - 2; x += 8) kit.post(M.black, [x, 0.1, side * (half + 1)], 0.16, 0.5, 8, m);
  }
  const sill = lock.upper - 1.6;
  kit.box(STONE, [N - 0.9, (low - 0.5 + sill) / 2, 0], [1.8, sill - low + 0.5, lock.width], m);

  /** A gate leaf from its heel to its toe: frame and boards, a footboard with its rail, a paddle's rack, and the beam it's pushed by, out to `beam`. */
  const leaf = (heel: [number, number], toe: [number, number], foot: number, beam: [number, number]) => {
    const [dx, dz] = [toe[0] - heel[0], toe[1] - heel[1]];
    const len = Math.hypot(dx, dz);
    const g = m.clone().multiply(new THREE.Matrix4().makeRotationY(-Math.atan2(dz, dx)).setPosition(heel[0], 0, heel[1]));
    kit.box(OAK, [len / 2, (foot + 0.15) / 2, 0], [len, 0.15 - foot, 0.14], g);
    for (const x of [0.12, len - 0.12]) kit.box(OAK, [x, (foot + 0.3) / 2, 0], [0.26, 0.3 - foot, 0.3], g);
    for (let y = foot + 0.3; y < 0.2; y += 1.1) kit.box(OAK, [len / 2, y, 0], [len, 0.24, 0.36], g);
    kit.box(PLANK, [len / 2, 0.12, -0.32], [len, 0.07, 0.4], g);
    kit.bar(WHITE, [0.2, 1.1, -0.5], [len - 0.1, 1.1, -0.5], 0.05, g);
    for (const x of [0.2, len - 0.15]) kit.bar(WHITE, [x, 0.12, -0.5], [x, 1.1, -0.5], 0.05, g);
    kit.box(M.iron, [len * 0.6, 0.65, 0.05], [0.16, 1.1, 0.16], g);
    kit.box(M.iron, [len * 0.6, 1.3, 0.05], [0.05, 0.5, 0.05], g);
    const at = (t: number): V3 => [heel[0] + (beam[0] - heel[0]) * t, 0.95, heel[1] + (beam[1] - heel[1]) * t];
    kit.bar(OAK, at(0), at(0.82), 0.3, m);
    kit.bar(WHITE, at(0.82), at(1), 0.31, m);
    kit.bar(OAK, [heel[0], 0, heel[1]], [heel[0], 1.1, heel[1]], 0.3, m);
  };
  // The pair at the foot, mitred against the water above; and the single gate at the head.
  for (const side of [-1, 1]) leaf([1.2, side * (half + 0.05)], [2.1, 0], low - 0.4, [0.4, side * (half + 4.4)]);
  leaf([N - 0.1, -half - 0.05], [N - 0.1, half + 0.05], sill, [N - 0.1, -half - 4.6]);
  // Seen from the basin: timber in its frame, not the quay's wall.
  const gate = (top: number) => [(top + lock.upper - 1) / 2, top - lock.upper + 1] as const;
  const [y0, h0] = gate(0.05);
  kit.box(OAK, [N + 0.68, y0, 0], [0.12, h0, lock.width + 0.3], m);
  for (let k = 0; k <= 4; k++) {
    const [y1, h1] = gate(0.15);
    kit.box(OAK, [N + 0.78, y1, -half + (k * lock.width) / 4], [0.16, h1, 0.22], m);
  }

  // The lock-keeper's house, and a lamp.
  const [hx, hz] = [N / 2 + 1, half + 8.5];
  kit.box(BRICK, [hx, 1.45, hz], [7, 2.9, 5], m);
  const gable = new THREE.Shape([new THREE.Vector2(-2.8, 2.85), new THREE.Vector2(0, 4.7), new THREE.Vector2(2.8, 2.85)]);
  kit.add(SLATE, new THREE.ExtrudeGeometry(gable, { depth: 7.5, bevelEnabled: false }).rotateY(Math.PI / 2).translate(hx - 3.75, 0, hz), m);
  kit.box(BRICK, [hx + 2.6, 4.6, hz], [0.8, 1.9, 0.6], m);
  kit.box(OAK, [hx, 1.05, hz - 2.52], [0.95, 2.1, 0.06], m);
  for (const x of [-2.2, 2.2]) {
    kit.box(WHITE, [hx + x, 1.6, hz - 2.51], [1.15, 1.25, 0.05], m);
    kit.box(M.glass, [hx + x, 1.6, hz - 2.54], [0.95, 1.05, 0.05], m);
  }
  const lamp = new THREE.Vector3(N / 2, 0, -half - 1.8).applyMatrix4(m);
  kit.lampPost(lamp.x, lamp.z, 3.8);

  roving(kit, arm);
}

/** The towpath's bridge over the arm's mouth: an iron span between two brick ramps. */
function roving(kit: Kit, { roving: b }: CanalArm): void {
  const m = new THREE.Matrix4().makeRotationY(-b.angle).setPosition(b.x, 0, b.z);
  const tow = CANAL.level + CANAL.towpathAbove;
  const top = CANAL.level + 2.5;
  const flat = b.span / 2;
  const foot = flat + 9;
  const W = 1.9;
  const level = (x: number) => (Math.abs(x) <= flat ? top : tow + ((top - tow) * (foot - Math.abs(x))) / (foot - flat));
  for (let x = -foot; x < foot - 0.01; x += 1) {
    const [a, c] = [level(x), level(x + 1)];
    const mid = (a + c) / 2;
    const g = m.clone().multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(c - a, 1)).setPosition(x + 0.5, mid, 0));
    kit.box(PLANK, [0, 0.05, 0], [1.04, 0.1, W], g);
    for (const side of [-1, 1]) {
      const z = side * (W / 2);
      kit.box(M.bridge, [0, -0.1, z], [1.05, 0.5, 0.1], g);
      for (const [y, t] of [[1.1, 0.07], [0.6, 0.04]] as const) kit.box(M.bridge, [0, y, z], [1.05, t, t], g);
      kit.bar(M.bridge, [x + 0.5, mid, z], [x + 0.5, mid + 1.1, z], 0.05, m);
      if (Math.abs(x + 0.5) > flat) kit.box(BRICK, [x + 0.5, (tow + mid) / 2 - 0.1, side * (W / 2 - 0.16)], [1, Math.max(0.1, mid - tow), 0.22], m);
    }
  }
}
