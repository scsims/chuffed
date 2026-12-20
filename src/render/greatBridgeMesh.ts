import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRACK_SPACING, type Network, type RiverCrossing } from '../world';
import { FACADES, facadeTexture } from './cityMesh';

/** What the great bridge is drawn with: all that stands still, and the swing span, turning about its own middle. */
export interface GreatBridgeMesh {
  group: THREE.Group;
  span: THREE.Group;
}

/**
 * The great bridge over an estuary. Over each bank, a tall stone viaduct;
 * over the water, hog-backed steel trusses the trains run through, on stone
 * piers; and amid them the swing span for the ships, its two arms
 * hung from a tower over a round pivot pier, the bridgeman's cabin up on
 * top, with a timber jetty up and down stream that the span lies over when
 * it's swung. The span's apart, to be turned (see `turnSpan`).
 *
 * Laid out as the smaller bridge is: x by chainage from the middle of the
 * water, z to the right looking east, y up.
 */

/** From the centre line to each truss, m: clear of the trains on both lines. */
const TRUSS_HALF = TRACK_SPACING / 2 + 2.8;
/** Rails to the bottom chords, and the top chords' least height over the rails: clear of chimneys and signals' bracing, m. */
const BELOW = 1.4;
const CLEAR = 6.2;
/** The approach arches: their pitch, the piers between them, and the viaduct's half width, m. */
const ARCH = { pitch: 14, pier: 2.4, crown: 1.5, half: TRACK_SPACING / 2 + 2.3 };
const PIER = { thick: 4, beyond: 1.6 };

export function createGreatBridge(river: RiverCrossing, centreline: Network['centreline']): GreatBridgeMesh {
  const group = new THREE.Group();
  group.name = 'great bridge';
  const swing = river.great?.swing;
  const span = new THREE.Group();
  span.name = 'swing span';
  if (!swing) return { group, span };
  const mid = (river.w0 + river.w1) / 2;
  const at = centreline.reduce((a, p) => (Math.abs(p.chainage - mid) < Math.abs(a.chainage - mid) ? p : a));
  group.position.set(at.x + Math.cos(at.heading) * (mid - at.chainage), 0, at.z + Math.sin(at.heading) * (mid - at.chainage));
  group.rotation.y = -at.heading;
  span.position.copy(group.position);
  span.rotation.y = -at.heading;

  const masonry = facadeTexture(FACADES.stone, false).clone();
  masonry.wrapS = masonry.wrapT = THREE.RepeatWrapping;
  masonry.repeat.set(1 / FACADES.stone.bay, 1 / FACADES.stone.storey);
  masonry.needsUpdate = true;
  const stone: THREE.BufferGeometry[] = [];
  const timber: THREE.BufferGeometry[] = [];
  const parts = () => ({ steel: [] as THREE.BufferGeometry[], floor: [] as THREE.BufferGeometry[], cabin: [] as THREE.BufferGeometry[], glass: [] as THREE.BufferGeometry[] });
  const still = parts();
  const swung = parts();
  /** Which the steelwork's for, as it's drawn. */
  let to = still;

  const rail = river.height;
  const bed = river.waterLevel - 3;
  const bottom = rail - BELOW;
  const bearing = bottom - 0.3;
  const across = 2 * (TRUSS_HALF + PIER.beyond);

  const box = (out: THREE.BufferGeometry[], x: number, y: number, z: number, sx: number, sy: number, sz: number) => out.push(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z));
  /** Masonry in side view, extruded across the line: its texture runs in metres. */
  const mass = (shape: THREE.Shape, z: number, depth: number) => stone.push(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, z - depth / 2));
  const block = (x: number, y0: number, y1: number, z: number, sx: number, sz: number) =>
    mass(
      new THREE.Shape([new THREE.Vector2(x - sx / 2, y0), new THREE.Vector2(x + sx / 2, y0), new THREE.Vector2(x + sx / 2, y1), new THREE.Vector2(x - sx / 2, y1)]),
      z,
      sz,
    );
  const X = new THREE.Vector3(1, 0, 0);
  const bar = (a: [number, number, number], b: [number, number, number], t: number) => {
    const from = new THREE.Vector3(...a);
    const way = new THREE.Vector3(...b).sub(from);
    const len = way.length();
    to.steel.push(
      new THREE.BoxGeometry(len, t, t)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(X, way.normalize()))
        .translate(...from.addScaledVector(way, len / 2).toArray()),
    );
  };

  /** A through span from x0 to x1, its top chords at `height(t)` over the rails, t from 0 to 1 along it. */
  const truss = (x0: number, x1: number, height: (t: number) => number) => {
    const n = 2 * Math.max(3, Math.round((x1 - x0) / 13));
    const x = (i: number) => x0 + ((x1 - x0) * i) / n;
    const top = (i: number) => rail + height(i / n);
    box(to.floor, (x0 + x1) / 2, rail - 0.6, 0, x1 - x0, 0.5, 2 * TRUSS_HALF);
    for (const side of [-1, 1]) {
      const z = side * TRUSS_HALF;
      bar([x0, bottom, z], [x1, bottom, z], 0.6);
      // Raked end posts, the top chord between their heads, and braced panels, the diagonals falling to the middle.
      bar([x0, bottom, z], [x(1), top(1), z], 0.5);
      bar([x1, bottom, z], [x(n - 1), top(n - 1), z], 0.5);
      for (let i = 1; i < n; i++) {
        bar([x(i), bottom, z], [x(i), top(i), z], 0.3);
        if (i < n - 1) {
          bar([x(i), top(i), z], [x(i + 1), top(i + 1), z], 0.55);
          if (i < n / 2) bar([x(i), top(i), z], [x(i + 1), bottom, z], 0.22);
          else bar([x(i), bottom, z], [x(i + 1), top(i + 1), z], 0.22);
        }
      }
    }
    // Across overhead, strut to strut, with crossed bracing between.
    for (let i = 1; i < n; i++) {
      bar([x(i), top(i), -TRUSS_HALF], [x(i), top(i), TRUSS_HALF], 0.3);
      if (i === n - 1) continue;
      bar([x(i), top(i), -TRUSS_HALF], [x(i + 1), top(i + 1), TRUSS_HALF], 0.14);
      bar([x(i), top(i), TRUSS_HALF], [x(i + 1), top(i + 1), -TRUSS_HALF], 0.14);
    }
  };

  // The fixed spans, hog-backed, bank to swing span on either side.
  const west = [river.w0, ...river.piers.filter((c) => c <= swing.c0 + 0.01)];
  const east = [...river.piers.filter((c) => c >= swing.c1 - 0.01), river.w1];
  for (const line of [west, east]) for (let i = 0; i < line.length - 1; i++) truss(line[i]! - mid + 0.3, line[i + 1]! - mid - 0.3, (t) => CLEAR + 4.2 * Math.sin(Math.PI * t));
  // The swing span: its arms rising to the tower over the pivot.
  to = swung;
  truss(swing.c0 - mid + 0.3, swing.c1 - mid - 0.3, (t) => CLEAR + 5.5 * (1 - Math.abs(2 * t - 1)) ** 1.4);

  // The bridgeman's cabin atop the tower, glazed all round, with its gallery.
  const pivot = swing.pivot - mid;
  const head = rail + CLEAR + 5.5;
  box(to.floor, pivot, head + 0.35, 0, 6, 0.2, 6.5);
  box(to.cabin, pivot, head + 1, 0, 4, 1.1, 4.4);
  box(to.glass, pivot, head + 2.1, 0, 3.9, 1.1, 4.3);
  for (const x of [-1, 1]) for (const z of [-1, 1]) box(to.cabin, pivot + x * 1.95, head + 2.1, z * 2.15, 0.16, 1.1, 0.16);
  to.steel.push(new THREE.ConeGeometry(3.6, 1.3, 4).rotateY(Math.PI / 4).translate(pivot, head + 3.3, 0));
  for (const s of [-1, 1]) {
    bar([pivot - 3, head + 1.4, s * 3.2], [pivot + 3, head + 1.4, s * 3.2], 0.07);
    bar([pivot + s * 3, head + 1.4, -3.2], [pivot + s * 3, head + 1.4, 3.2], 0.07);
  }

  to = still;

  // The piers: a plinth to above high water, cutwaters up and down stream, and the shaft to the bearings.
  for (const c of river.piers) {
    const x = c - mid;
    const plinth = river.waterLevel + 2.6;
    block(x, bed, plinth, 0, PIER.thick + 1.4, across + 1.4);
    block(x, plinth, bearing, 0, PIER.thick, across);
    block(x, bearing - 0.7, bearing, 0, PIER.thick + 0.8, across + 0.8);
    for (const side of [-1, 1]) {
      const r = (PIER.thick + 1.4) / Math.SQRT2;
      stone.push(new THREE.CylinderGeometry(r, r, plinth - bed, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.3).translate(x, (bed + plinth) / 2, (side * (across + 1.4)) / 2));
    }
  }
  // The pivot pier, round, and on it the ring the span turns on.
  const ring = 1.5;
  stone.push(new THREE.CylinderGeometry(5.6, 6, bottom - ring - bed, 28, 1).translate(pivot, (bottom - ring + bed) / 2, 0));
  to.steel.push(new THREE.CylinderGeometry(4.8, 4.8, ring, 28, 1).translate(pivot, bottom - ring / 2, 0));
  // The jetty the span swings over: piles either side, walings along them and a walkway.
  const reach = (swing.c1 - swing.c0) / 2 + 3;
  const decking = river.waterLevel + 3.2;
  for (const way of [-1, 1]) {
    for (const x of [-4, 4]) {
      for (let z = 8; z <= reach; z += 4) box(timber, pivot + x, (bed + decking) / 2, way * z, 0.4, decking - bed, 0.4);
      for (const y of [river.waterLevel + 0.9, decking - 0.3]) box(timber, pivot + x * 1.07, y, way * ((reach + 7) / 2), 0.2, 0.35, reach - 6);
    }
    box(timber, pivot, decking, way * ((reach + 5) / 2), 8.4, 0.15, reach - 5);
  }

  // The viaducts over the banks: tall round arches, one pierced wall of masonry, with parapets and refuges' string course.
  for (const [a, b] of [
    [river.c0, river.w0],
    [river.w1, river.c1],
  ] as const) {
    const x0 = a - mid;
    const x1 = b - mid;
    const n = Math.max(1, Math.round((x1 - x0 - ARCH.pier) / ARCH.pitch));
    const pitch = (x1 - x0 - ARCH.pier) / n;
    const r = (pitch - ARCH.pier) / 2;
    const spring = rail - ARCH.crown - r;
    const shape = new THREE.Shape([new THREE.Vector2(x0, -2.5), new THREE.Vector2(x1, -2.5), new THREE.Vector2(x1, rail), new THREE.Vector2(x0, rail)]);
    for (let i = 0; i < n; i++) {
      const c = x0 + ARCH.pier / 2 + (i + 0.5) * pitch;
      const hole = new THREE.Path();
      hole.moveTo(c - r, -2);
      hole.lineTo(c - r, spring);
      hole.absarc(c, spring, r, Math.PI, 0, true);
      hole.lineTo(c + r, -2);
      hole.closePath();
      shape.holes.push(hole);
    }
    mass(shape, 0, 2 * ARCH.half);
    for (const side of [-1, 1]) {
      block((x0 + x1) / 2, rail, rail + 1, side * (ARCH.half - 0.22), x1 - x0, 0.45);
      block((x0 + x1) / 2, rail - 0.25, rail, side * (ARCH.half + 0.12), x1 - x0, 0.3);
    }
  }
  // The towers at the water's edge, the trusses' ends between them.
  for (const [c, way] of [
    [river.w0, -1],
    [river.w1, 1],
  ] as const) {
    const x = c - mid + way * 2.6;
    block(x, bed, rail - 0.4, 0, 6, across + 2);
    for (const side of [-1, 1]) {
      const z = side * (TRUSS_HALF + 1.9);
      block(x, rail - 0.4, rail + 7.5, z, 4.2, 2.6);
      block(x, rail + 7.5, rail + 8.1, z, 5, 3.4);
      stone.push(new THREE.ConeGeometry(2.6, 1.6, 4).rotateY(Math.PI / 4).scale(1.1, 1, 0.75).translate(x, rail + 8.9, z));
    }
  }

  const steelwork = new THREE.MeshStandardMaterial({ color: 0x4a2b26, roughness: 0.6, metalness: 0.35 });
  const decked = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.85, metalness: 0.2 });
  for (const [into, list, material, name] of [
    [group, stone, new THREE.MeshStandardMaterial({ map: masonry, color: 0x9a948a, roughness: 0.95 }), 'stone'],
    [group, still.steel, steelwork, 'trusses'],
    [group, still.floor, decked, 'floor'],
    [group, timber, new THREE.MeshStandardMaterial({ color: 0x3b3126, roughness: 0.95 }), 'jetty'],
    [span, swung.steel, steelwork, 'swing span'],
    [span, swung.floor, decked, 'swing span floor'],
    [span, swung.cabin, new THREE.MeshStandardMaterial({ color: 0xb7a987, roughness: 0.8 }), 'cabin'],
    [span, swung.glass, new THREE.MeshStandardMaterial({ color: 0x59646a, roughness: 0.25, metalness: 0.2 }), 'cabin glass'],
  ] as const) {
    const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `great bridge:${name}`;
    mesh.castShadow = mesh.receiveShadow = true;
    into.add(mesh);
  }
  return { group, span };
}

/**
 * Turns the swing span, and the track laid on it, about the pivot: `turn`
 * from 0, in line, to 1, square across and over its jetty. It starts and
 * stops gently.
 */
export function turnSpan(parts: Array<{ group: THREE.Object3D; from: number }>, turn: number, way = 1): void {
  const eased = turn * turn * (3 - 2 * turn);
  for (const { group, from } of parts) group.rotation.y = from + (way * eased * Math.PI) / 2;
}
