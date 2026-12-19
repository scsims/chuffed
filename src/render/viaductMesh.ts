import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARCH_PITCH, TRACK_SPACING, type Dale, type NetworkBranch, type Terrain } from '../world';
import { FACADES, facadeTexture } from './cityMesh';

/**
 * What the railway builds over the hills: the stone viaduct across the side
 * valley, arch after tall arch, following the line's curve and its climb;
 * and beside the line, its gradient posts and the board at the summit.
 */

const PIER = 2.5;
/** The stone over the arches' crowns, under the ballast, m. */
const CROWN = 1.2;
/** How far the piers widen towards their feet, m per m. */
const BATTER = 0.022;
/** From the line's centre to the parapets' faces, m. */
const HALF = TRACK_SPACING / 2 + 2.3;

function viaduct(dale: Dale, terrain: Terrain): { stone: THREE.BufferGeometry[]; dressed: THREE.BufferGeometry[] } {
  const stone: THREE.BufferGeometry[] = [];
  const dressed: THREE.BufferGeometry[] = [];
  const v = dale.plan.viaduct;
  const ground = (c: number) => {
    const p = dale.line.at(c);
    const at = (t: number) => terrain.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t);
    return Math.min(at(0), at(HALF), at(-HALF)) - p.y;
  };
  /** Lay pieces made about a chainage (x along the line, y over the formation, z to its right) along it, on its slope. */
  const lay = (c: number, out: THREE.BufferGeometry[], pieces: THREE.BufferGeometry[]) => {
    const p = dale.line.at(c);
    const slope = (dale.line.at(c + 5).y - dale.line.at(c - 5).y) / 10;
    const m = new THREE.Matrix4().makeRotationY(-p.heading).setPosition(p.x, p.y, p.z).multiply(new THREE.Matrix4().set(1, 0, 0, 0, slope, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
    for (const g of pieces) out.push((g.index ? g.toNonIndexed() : g).applyMatrix4(m));
  };
  const through = (shape: THREE.Shape, depth: number) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -depth / 2);
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);

  const p = ARCH_PITCH / 2;
  const r = (ARCH_PITCH - PIER) / 2;
  const spring = -CROWN - r;
  for (let n = 0; n < v.arches; n++) {
    const c = v.c0 + (n + 0.5) * ARCH_PITCH;
    const foot = Math.min(spring - 0.5, ground(c - p) - 1.5, ground(c + p) - 1.5, ground(c) - 1.5);
    const splay = (spring - foot) * BATTER;
    // One bay: half a pier either side, and the arch between.
    const bay = new THREE.Shape();
    bay.moveTo(-p, foot);
    bay.lineTo(-r + splay, foot);
    bay.lineTo(-r, spring);
    bay.absarc(0, spring, r, Math.PI, 0, true);
    bay.lineTo(r - splay, foot);
    bay.lineTo(p, foot);
    bay.lineTo(p, -0.04);
    bay.lineTo(-p, -0.04);
    bay.closePath();
    lay(c, stone, [through(bay, 2 * HALF)]);
    // The arch's ring of dressed stones, the piers' caps, and along the top a string course and the parapets.
    const ring = new THREE.Shape();
    ring.absarc(0, spring, r + 0.65, Math.PI, 0, true);
    ring.absarc(0, spring, r - 0.02, 0, Math.PI, false);
    ring.closePath();
    const trim: THREE.BufferGeometry[] = [through(ring, 2 * HALF + 0.14)];
    for (const side of [-1, 1]) {
      trim.push(box(0, -0.2, side * (HALF + 0.1), ARCH_PITCH + 0.06, 0.32, 0.36));
      trim.push(box(0, 1.2, side * (HALF - 0.2), ARCH_PITCH + 0.06, 0.18, 0.56));
      trim.push(box(side * (p - PIER / 4 - 0.1), spring, 0, PIER / 2 + 0.2, 0.4, 2 * HALF + 0.4));
      lay(c, stone, [box(0, 0.5, side * (HALF - 0.2), ARCH_PITCH + 0.06, 1.25, 0.4)]);
    }
    lay(c, dressed, trim);
  }
  // The abutments, let into the hillsides, their parapets ending in a pillar.
  for (const [c, out] of [
    [v.c0, -1],
    [v.c1, 1],
  ] as const) {
    lay(c + out * 2, stone, [box(0, -4, 0, 4, 7.9, 2 * HALF), ...[-1, 1].map((s) => box(0, 0.5, s * (HALF - 0.2), 4, 1.25, 0.4))]);
    lay(c + out * 4, dressed, [-1, 1].flatMap((s) => [box(0, 0.3, s * (HALF - 0.2), 0.9, 2.4, 0.9), box(0, 1.6, s * (HALF - 0.2), 1.1, 0.2, 1.1)]));
  }
  return { stone, dressed };
}

/** A painted board: black letters on white, iron-edged. */
function painted(lines: string[], w: number, h: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * h) / w);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e4dfcf';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#1c1b19';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
  ctx.fillStyle = '#1c1b19';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const row = (canvas.height - 24) / lines.length;
  lines.forEach((text, i) => {
    ctx.font = `bold ${Math.round(row * 0.78)}px "Gill Sans", "Gill Sans MT", sans-serif`;
    ctx.fillText(text, canvas.width / 2, 14 + row * (i + 0.5), canvas.width - 50);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.75 });
}

/** A gradient post's arm, and the summit's board, m. */
const ARM = { length: 0.95, height: 0.24 };
const BOARD = { width: 2.3, height: 0.85 };
/** The posts stand this far off the line's centre, m. */
const POST_OFF = 5.2;

/** The gradient posts at each change of gradient, and the summit's board. */
function boards(branch: NetworkBranch, dale: Dale, paint: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const faces = new Map<string, THREE.Material>();
  const face = (text: string) => faces.get(text) ?? faces.set(text, painted([text], ARM.length, ARM.height)).get(text)!;
  /** A frame beside the line: x along it, z to its right, y up from the ground. */
  const stand = (c: number, off: number) => {
    const p = dale.line.at(c);
    const g = new THREE.Group();
    g.position.set(p.x + Math.sin(p.heading) * off, p.y - 0.4, p.z - Math.cos(p.heading) * off);
    g.rotation.y = -p.heading;
    group.add(g);
    return g;
  };
  const box = (g: THREE.Object3D, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  for (const { c, before, after } of branch.grades) {
    const g = stand(c, POST_OFF);
    box(g, paint, 0, 0.75, 0, 0.16, 1.9, 0.16);
    // An arm each way along the line, telling what's beyond it: up, down or level.
    for (const [way, grade] of [
      [1, after],
      [-1, -before],
    ] as const) {
      const text = face(grade === 0 ? 'LEVEL' : String(Math.abs(grade)));
      const arm = box(g, [paint, paint, paint, paint, text, text], way * (ARM.length / 2 + 0.05), 1.5 + Math.sign(grade) * 0.16, 0, ARM.length, ARM.height, 0.05);
      arm.rotation.z = way * Math.sign(grade) * 0.32;
    }
  }
  const { summit, name } = dale.plan;
  const g = stand(summit, -6.4);
  const text = painted([name.toUpperCase(), 'SUMMIT'], BOARD.width, BOARD.height);
  for (const z of [-0.95, 0.95]) box(g, paint, 0, 1.1, z, 0.13, 2.6, 0.13);
  box(g, [text, text, paint, paint, paint, paint], 0, 2, 0, 0.16, BOARD.height, BOARD.width);
  group.name = 'lineside boards';
  return group;
}

/** The works on the branches' way over the hills. */
export function createHillWorks(terrain: Terrain, branches: NetworkBranch[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'hill works';
  const masonry = facadeTexture(FACADES.stone, false);
  masonry.repeat.set(1 / FACADES.stone.bay, 1 / FACADES.stone.storey);
  const walling = new THREE.MeshStandardMaterial({ map: masonry, color: 0xe2d9c8, roughness: 0.95 });
  const dressing = new THREE.MeshStandardMaterial({ color: 0x8d8676, roughness: 0.92 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xd9d4c5, roughness: 0.8 });
  terrain.dales.forEach(({ dale }, i) => {
    const { stone, dressed } = viaduct(dale, terrain);
    for (const [list, material, name] of [
      [stone, walling, 'viaduct'],
      [dressed, dressing, 'viaduct dressings'],
    ] as const) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = name;
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.add(boards(branches[i]!, dale, paint));
  });
  return group;
}
