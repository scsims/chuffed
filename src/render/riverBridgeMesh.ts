import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRACK_SPACING, type Network, type RiverCrossing } from '../world';

/**
 * The bridge carrying the line over the river in the open country: over the
 * water, wrought-iron lattice girders either side of the tracks, one to a
 * span, on stone piers with cutwaters pointing up and down stream and a
 * stone abutment at each bank. (The brick arches over the banks either side
 * are the viaduct's, drawn with the rest.)
 *
 * Laid out along the bridge's straight: x by chainage from the middle of
 * the water, z to the right looking east, y up.
 */

const STONE = new THREE.MeshStandardMaterial({ color: 0x6a6356, roughness: 0.92 });
const IRON = new THREE.MeshStandardMaterial({ color: 0x2a2f30, roughness: 0.6, metalness: 0.45 });
const FLOOR = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.85, metalness: 0.2 });

/** Across the deck to each girder's centre, m. */
const GIRDER_HALF = TRACK_SPACING / 2 + 2.6;
/** The girders' depth, from the bottom chord (under the floor) to the top chord, m. */
const BELOW = 1.3;
const ABOVE = 2.9;
/** The piers' thickness along the line, and how far they run beyond the girders across it, m. */
const PIER = { thick: 3.2, beyond: 1.2 };

export function createRiverBridge(river: RiverCrossing, centreline: Network['centreline']): THREE.Group {
  const mid = (river.w0 + river.w1) / 2;
  const at = centreline.reduce((a, p) => (Math.abs(p.chainage - mid) < Math.abs(a.chainage - mid) ? p : a));
  const group = new THREE.Group();
  group.name = 'river bridge';
  group.position.set(at.x + Math.cos(at.heading) * (mid - at.chainage), 0, at.z + Math.sin(at.heading) * (mid - at.chainage));
  group.rotation.y = -at.heading;

  const stone: THREE.BufferGeometry[] = [];
  const iron: THREE.BufferGeometry[] = [];
  const floor: THREE.BufferGeometry[] = [];
  const rail = river.height;
  const bed = river.waterLevel - 3;
  const underside = rail - 0.35 - BELOW;
  const box = (out: THREE.BufferGeometry[], x: number, y: number, z: number, sx: number, sy: number, sz: number) => out.push(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z));
  const bar = (ax: number, ay: number, bx: number, by: number, z: number, t: number) => {
    const g = new THREE.BoxGeometry(Math.hypot(bx - ax, by - ay), t, t).rotateZ(Math.atan2(by - ay, bx - ax));
    iron.push(g.translate((ax + bx) / 2, (ay + by) / 2, z));
  };

  // The spans, pier to pier.
  const ends = [river.w0, ...river.piers, river.w1].map((c) => c - mid);
  const across = GIRDER_HALF * 2 + 2 * PIER.beyond;
  for (let i = 0; i < ends.length - 1; i++) {
    const x0 = ends[i]! + (i === 0 ? -1.5 : PIER.thick / 2 - 0.6);
    const x1 = ends[i + 1]! + (i === ends.length - 2 ? 1.5 : -PIER.thick / 2 + 0.6);
    const bottom = rail - 0.35 - BELOW;
    const top = rail + ABOVE;
    // The floor: cross girders under the rails, plated over.
    box(floor, (x0 + x1) / 2, rail - 0.55, 0, x1 - x0, 0.4, GIRDER_HALF * 2);
    for (const side of [-1, 1]) {
      const z = side * GIRDER_HALF;
      bar(x0, bottom, x1, bottom, z, 0.4);
      bar(x0 + 1, top, x1 - 1, top, z, 0.4);
      // End posts raked in to the top chord.
      bar(x0, bottom, x0 + 1, top, z, 0.35);
      bar(x1, bottom, x1 - 1, top, z, 0.35);
      // The lattice: diagonals crossing each way, a post at each panel.
      const panels = Math.max(3, Math.round((x1 - x0 - 2) / 2.2));
      const step = (x1 - x0 - 2) / panels;
      for (let k = 0; k < panels; k++) {
        const a = x0 + 1 + k * step;
        const b = a + step;
        bar(a, bottom, b, top, z, 0.12);
        bar(a, top, b, bottom, z, 0.12);
        if (k > 0) bar(a, bottom, a, top, z, 0.16);
      }
      // A cornice of plating along the top chord's outside.
      box(iron, (x0 + x1) / 2, top + 0.25, z + side * 0.05, x1 - x0 - 2, 0.12, 0.6);
    }
  }

  // The piers in the water, with cutwaters up and down stream (north and south, across the line).
  for (const c of river.piers) {
    const x = c - mid;
    box(stone, x, (bed + underside) / 2, 0, PIER.thick, underside - bed, across);
    for (const side of [-1, 1]) {
      const cut = new THREE.CylinderGeometry(PIER.thick / Math.SQRT2, PIER.thick / Math.SQRT2, underside - 0.6 - bed, 4, 1).rotateY(Math.PI / 4);
      cut.scale(1, 1, 1.4);
      stone.push(cut.translate(x, (bed + underside - 0.6) / 2, side * (across / 2)));
      // Its cap, a step out under the girders' bearings.
      box(stone, x, underside + 0.2, 0, PIER.thick + 0.5, 0.4, across + 0.6);
    }
  }
  // The abutments at the water's edge, where the brick arches over the banks begin.
  for (const [c, dir] of [
    [river.w0, -1],
    [river.w1, 1],
  ] as const) {
    const x = c - mid + dir * 2;
    box(stone, x, (bed + rail - 0.35) / 2, 0, 4.5, rail - 0.35 - bed, across + 1.4);
  }

  for (const [list, material, name] of [
    [stone, STONE, 'stone'],
    [iron, IRON, 'girders'],
    [floor, FLOOR, 'floor'],
  ] as const) {
    const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `river bridge:${name}`;
    group.add(mesh);
  }
  return group;
}
