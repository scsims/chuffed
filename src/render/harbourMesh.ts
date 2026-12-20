import * as THREE from 'three/webgpu';
import { HARBOUR, mulberry32, range, type Harbour, type Rng } from '../world';
import { Kit, M } from './kit';
import { hull } from './shipModel';
import { GASLIGHT, glowAtNight } from './lighting';

/**
 * The fishing harbour's furniture, in the harbour's frame (x along the
 * terminus, s out to sea; the group's z is s on the sea's side):
 *
 * - the two stone piers, a parapet along their seaward side and a white
 *   lighthouse on each head;
 * - the fish quay's setts, its bollards and lamps, and fish boxes stacked
 *   by the market;
 * - the steam drifters moored bows out along the quay: black hulls, a tall
 *   thin funnel, the wheelhouse aft of it, a foremast and a mizzen.
 */

const P = {
  pier: new THREE.MeshStandardMaterial({ color: 0x8a857b, roughness: 0.95 }),
  white: new THREE.MeshStandardMaterial({ color: 0xe4e0d4, roughness: 0.7 }),
  light: glowAtNight(new THREE.MeshStandardMaterial({ color: 0xe8dcb0, roughness: 0.3 }), GASLIGHT, 4),
  boxes: new THREE.MeshStandardMaterial({ color: 0x6b5a42, roughness: 0.9 }),
  varnish: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.6 }),
  sail: new THREE.MeshStandardMaterial({ color: 0x7a4a32, roughness: 0.9, side: THREE.DoubleSide }),
};

export function createHarbourMesh(harbour: Harbour, seed: number): THREE.Group {
  const H = HARBOUR;
  const group = new THREE.Group();
  group.name = 'harbour';
  const o = harbour.origin;
  group.position.set(o.x, 0, o.z);
  group.rotation.y = -o.heading;
  const kit = new Kit();
  const rng = mulberry32((seed ^ 0x4a7b0) >>> 0);
  /** Local z for s out to sea. */
  const Z = (s: number) => s * harbour.side;
  const foot = harbour.waterLevel - 3;

  // ---- The piers: out from the coast, their heads turned in to the mouth ----
  const wall = (x0: number, s0: number, x1: number, s1: number, width: number, top: number, bottom: number) => {
    const len = Math.hypot(x1 - x0, s1 - s0);
    const g = new THREE.BoxGeometry(len + width, top - bottom, width).rotateY(-Math.atan2(Z(s1) - Z(s0), x1 - x0));
    kit.add(P.pier, g.translate((x0 + x1) / 2, (top + bottom) / 2, (Z(s0) + Z(s1)) / 2));
  };
  const W = H.pierWidth;
  for (const [root, head] of [
    [H.quay.x0 - W / 2, H.mouth.x0],
    [H.quay.x1 + W / 2, H.mouth.x1],
  ] as const) {
    const outward = Math.sign(root - head);
    wall(root, H.coast - 10, root, H.pierEnd, W, 1.0, foot);
    wall(root, H.pierEnd, head, H.pierEnd, W, 1.0, foot);
    // The parapet on the sea's side.
    wall(root + outward * (W / 2 - 0.4), H.coast - 10, root + outward * (W / 2 - 0.4), H.pierEnd + W / 2 - 0.4, 0.8, 2.3, 1);
    wall(root, H.pierEnd + W / 2 - 0.4, head, H.pierEnd + W / 2 - 0.4, 0.8, 2.3, 1);
    // The light on its head.
    kit.post(P.white, [head, 1, Z(H.pierEnd)], 1.7, 8, 16, undefined, 1.3);
    kit.post(M.black, [head, 9, Z(H.pierEnd)], 1.45, 0.3, 16);
    kit.post(P.light, [head, 9.3, Z(H.pierEnd)], 0.9, 1.3, 12);
    kit.add(M.black, new THREE.ConeGeometry(1.2, 0.9, 12).translate(head, 11.05, Z(H.pierEnd)));
    kit.lamps.push({ x: head, y: 10, z: Z(H.pierEnd), ground: 1, pool: 10, halo: 4 });
    for (let s = H.coast; s < H.pierEnd - 5; s += 40) kit.lampPost(root - outward * (W / 2 - 0.8), Z(s), 4.2);
    // Steps cut in at the head: a dark notch, and bollards along the inner edge.
    for (let s = H.coast + 6; s < H.pierEnd; s += 12) kit.post(M.black, [root - outward * (W / 2 - 0.6), 1, Z(s)], 0.2, 0.55, 10);
  }

  // ---- The fish quay: setts from the station's ground to the edge, bollards, lamps, boxes ----
  const len = H.quay.x1 - H.quay.x0;
  kit.box(M.setts, [(H.quay.x0 + H.quay.x1) / 2, 0.03, Z((22 + H.quay.s) / 2)], [len, 0.06, H.quay.s - 22]);
  for (let x = H.quay.x0 + 5; x < H.quay.x1 - 2; x += 10) kit.post(M.black, [x, 0, Z(H.quay.s - 0.8)], 0.22, 0.6, 10);
  for (let x = H.quay.x0 + 15; x < H.quay.x1; x += 45) kit.lampPost(x, Z(H.quay.s - 3));
  // Boxes of the catch, stacked by the market.
  for (let x = 110; x < 230; x += range(rng, 4, 9)) {
    const n = 2 + Math.floor(rng() * 5);
    kit.box(P.boxes, [x, (n * 0.3) / 2, Z(H.quay.s - range(rng, 4, 8))], [0.9, n * 0.3, 0.6]);
  }

  // ---- The drifters ----
  const toLocal = (p: { x: number; z: number }) => {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    return { x: dx * Math.cos(o.heading) + dz * Math.sin(o.heading), z: -dx * Math.sin(o.heading) + dz * Math.cos(o.heading) };
  };
  for (const b of harbour.boats) {
    const p = toLocal(b);
    const m = new THREE.Matrix4().makeTranslation(p.x, harbour.waterLevel - 2.2, p.z).multiply(new THREE.Matrix4().makeRotationY(-(b.heading - o.heading)));
    drifter(kit, m, b.length, rng);
  }

  kit.build(group);
  return group;
}

/** A steam drifter, its bow along +x. */
export function drifter(kit: Kit, m: THREE.Matrix4, length: number, rng: Rng): void {
  const beam = length * 0.22;
  const deckAt = hull(kit, m, { length, beam, depth: 3.4, draught: 2.2, aft: true });
  const xOf = (u: number) => (u - 0.5) * length;
  const D = (u: number) => deckAt(u) - 0.05;
  // The wheelhouse aft of the funnel, varnished; the casing round the engine.
  kit.box(M.house, [xOf(0.43), D(0.43) + 0.7, 0], [length * 0.16, 1.4, beam * 0.55], m);
  kit.box(P.varnish, [xOf(0.31), D(0.31) + 1.2, 0], [2.2, 2.4, 2.0], m);
  kit.box(M.glass, [xOf(0.31) + 1.11, D(0.31) + 1.8, 0], [0.02, 0.6, 1.7], m);
  // The funnel: tall and thin, raked a little.
  const funnel = new THREE.CylinderGeometry(0.42, 0.42, 5.2, 12).rotateZ(0.08).translate(xOf(0.46), D(0.46) + 1.4 + 2.6, 0);
  kit.add(M.black, funnel, m);
  // The foremast, and the mizzen with its sail set to keep her head to the wind.
  kit.post(M.mast, [xOf(0.82), D(0.82), 0], 0.13, range(rng, 7, 9), 8, m, 0.08);
  kit.post(M.mast, [xOf(0.08), D(0.08), 0], 0.11, 7, 8, m, 0.07);
  const sail = new THREE.BufferGeometry();
  const x0 = xOf(0.08);
  const y0 = D(0.08) + 1.2;
  sail.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, 0, x0 - 3.2, y0, 0, x0, y0 + 5.2, 0], 3));
  sail.computeVertexNormals();
  kit.add(P.sail, sail, m);
}
