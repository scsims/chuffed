import * as THREE from 'three/webgpu';
import { HARBOUR, mulberry32, range, type Harbour } from '../world';
import { Kit, M } from './kit';
import { MeshBuilder, streetSurface, worldQuad, type V3 } from './cityMesh';
import { moorCraft } from './craftMesh';
import { GASLIGHT, glowAtNight } from './lighting';

/**
 * The fishing harbour's furniture, in the harbour's frame (x along the
 * terminus, s out to sea; the group's z is s on the sea's side):
 *
 * - the two stone piers, a parapet along their seaward side and a white
 *   lighthouse on each head;
 * - the fish quay's setts, its bollards and lamps, and fish boxes stacked
 *   by the market;
 * - the fleet (see `craftMesh.ts`), moored bows out along the quay and about
 *   the harbour.
 */

const P = {
  pier: new THREE.MeshStandardMaterial({ color: 0x8a857b, roughness: 0.95 }),
  white: new THREE.MeshStandardMaterial({ color: 0xe4e0d4, roughness: 0.7 }),
  light: glowAtNight(new THREE.MeshStandardMaterial({ color: 0xe8dcb0, roughness: 0.3 }), GASLIGHT, 4),
  boxes: new THREE.MeshStandardMaterial({ color: 0x6b5a42, roughness: 0.9 }),
};

/** `siding`: there's a line along the quay, that its lamps and boxes keep clear of. */
export function createHarbourMesh(harbour: Harbour, seed: number, siding = false): THREE.Group {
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
  kit.box(M.setts, [(H.quay.x0 + H.quay.x1) / 2, 0.025, Z((22 + H.quay.s) / 2)], [len, 0.05, H.quay.s - 22]);
  for (let x = H.quay.x0 + 5; x < H.quay.x1 - 2; x += 10) kit.post(M.black, [x, 0, Z(H.quay.s - 0.8)], 0.22, 0.6, 10);
  for (let x = H.quay.x0 + 15; x < H.quay.x1; x += 45) kit.lampPost(x, Z(H.quay.s - (siding ? 1.2 : 3)));
  // Boxes of the catch, stacked by the market.
  for (let x = 110; x < 230; x += range(rng, 4, 9)) {
    const n = 2 + Math.floor(rng() * 5);
    kit.box(P.boxes, [x, (n * 0.3) / 2, Z(H.quay.s - (siding ? 5.7 + range(rng, 4, 8) / 20 : range(rng, 4, 8)))], [0.9, n * 0.3, 0.6]);
  }

  kit.build(group);
  // ---- The fleet, where it lies in the world ----
  const fleet = new Kit();
  for (const b of harbour.boats) moorCraft(fleet, b, harbour.waterLevel);
  const boats = new THREE.Group();
  fleet.build(boats);
  const all = new THREE.Group();
  all.name = 'harbour';
  // The quay's paving, laid to the same courses as the streets'.
  const paving = new MeshBuilder();
  const corners = harbour.quay.map((p): V3 => [p.x, 0.06, p.z]);
  const [a, b, c, d] = (harbour.side > 0 ? [...corners].reverse() : corners) as [V3, V3, V3, V3];
  worldQuad(paving, a, b, c, d, 0.92);
  const setts = new THREE.Mesh(paving.build(), streetSurface('setts'));
  setts.receiveShadow = true;
  all.add(group, boats, setts);
  return all;
}
