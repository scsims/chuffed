import * as THREE from 'three/webgpu';
import { cameraViewMatrix, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Plant, Vegetation } from '../world';
import { Chunked, plainer } from './chunks';
import { inSeason, isBare, tuftColour, twigColour } from './season';

/**
 * Vegetation, instanced: grass and weed tufts as crossed cards of painted
 * blades, bushes as lumpy clumps, trees as a trunk under a few clumps of
 * leaves. Each instance is turned, sized and shaded a little differently,
 * and all of it is the dull, sooty green of a northern town.
 */

function bladesTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  let s = 3;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x0 = w * (0.15 + rnd() * 0.7);
    const top = h * (0.05 + rnd() * 0.5);
    const lean = (rnd() - 0.5) * w * 0.4;
    const g = 70 + rnd() * 60;
    ctx.strokeStyle = rnd() < 0.15 ? `rgb(${g + 40},${g + 25},${g * 0.5})` : `rgb(${g * 0.55},${g},${g * 0.4})`;
    ctx.lineWidth = 1.5 + rnd() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x0, h);
    ctx.quadraticCurveTo(x0 + lean * 0.2, (h + top) / 2, x0 + lean, top);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Two cards crossed, 1 m wide and 0.6 m high, standing on the ground. */
function tuftGeometry(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 0.6).translate(0, 0.3, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = mergeGeometries([a, b], false)!;
  // Normals straight up, so the cards light like the ground they stand in.
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

/** A lumpy clump about 1 m across, sitting on the ground; `plain`, for a little way off, the same lumps with a quarter of the faces. */
function clump(seed: number, lumps: number, plain = false): THREE.BufferGeometry {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < lumps; i++) {
    const r = 0.35 + rnd() * 0.25;
    parts.push(
      // (Its faces are flatter across: a touch bigger, to fill the same.)
      new THREE.IcosahedronGeometry(plain ? r * 1.08 : r, plain ? 0 : 1)
        .scale(1, 0.8, 1)
        .translate((rnd() - 0.5) * 0.7, r * 0.7 + rnd() * 0.35, (rnd() - 0.5) * 0.7)
        .toNonIndexed(),
    );
  }
  for (const p of parts) p.deleteAttribute('uv');
  return mergeGeometries(parts, false)!;
}

/** One lump as big as the whole of `shape`, for a distance. */
function lump(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  shape.computeBoundingBox();
  const box = shape.boundingBox!;
  const [size, middle] = [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())];
  return new THREE.IcosahedronGeometry(0.5, 0).scale(size.x, size.y, size.z).translate(middle.x, middle.y, middle.z).deleteAttribute('uv');
}

export function instances(geometry: THREE.BufferGeometry, material: THREE.Material, plants: Plant[], size: (p: Plant) => THREE.Vector3, colour: (p: Plant, c: THREE.Color) => void, name: string): THREE.InstancedMesh | null {
  if (plants.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, plants.length);
  mesh.name = name;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  plants.forEach((p, i) => {
    q.setFromAxisAngle(up, p.turn);
    m.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q, size(p));
    mesh.setMatrixAt(i, m);
    colour(p, c);
    mesh.setColorAt(i, c);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

/** A tree without its leaves, painted: the trunk dividing, and dividing again, out to the twigs. */
function twigsTexture(): THREE.CanvasTexture {
  const [w, h] = [256, 320];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.lineCap = 'round';
  const branch = (x: number, y: number, angle: number, length: number, width: number, left: number) => {
    const [x1, y1] = [x + Math.sin(angle) * length, y - Math.cos(angle) * length];
    const v = 175 + rnd() * 70;
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (left === 0) return;
    const forks = left > 4 ? 3 : 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < forks; i++) branch(x1, y1, angle * 0.95 + (i - (forks - 1) / 2) * (0.55 + rnd() * 0.3) + (rnd() - 0.5) * 0.3, length * (left > 5 ? 0.55 + rnd() * 0.12 : 0.66 + rnd() * 0.17), Math.max(1.3, width * 0.62), left - 1);
  };
  branch(w / 2, h, 0, h * 0.3, 11, 6);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A bare tree as three cards crossed, the size of a trunk and its crown. */
function bareGeometry(): THREE.BufferGeometry {
  const g = mergeGeometries([0, 1, 2].map((k) => new THREE.PlaneGeometry(6.2, 7.4).translate(0, 3.7, 0).rotateY((k * Math.PI) / 3)), false)!;
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}
export function twigsMaterial(): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ map: twigsTexture(), alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.95 });
  m.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize();
  return m;
}

/** Bark and leaves, and a trunk, crown and bush to dress them on: shared by the town's trees and the country's. */
export function treeKit(): Record<'bark' | 'leaves' | 'twigs', THREE.Material> & Record<'bare' | 'trunk' | 'crown' | 'bush' | 'plainCrown' | 'plainBush' | 'farCrown' | 'farBush', THREE.BufferGeometry> {
  const crown = clump(9, 8).scale(3.2, 3.4, 3.2).translate(0, 3.6, 0);
  const bush = clump(5, 6);
  return {
    bark: new THREE.MeshStandardMaterial({ color: 0x3a332c, roughness: 0.95 }),
    leaves: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
    twigs: twigsMaterial(),
    bare: bareGeometry(),
    trunk: new THREE.CylinderGeometry(0.1, 0.16, 4, 6).translate(0, 2, 0),
    crown,
    bush,
    plainCrown: clump(9, 8, true).scale(3.2, 3.4, 3.2).translate(0, 3.6, 0),
    plainBush: clump(5, 6, true),
    farCrown: lump(crown),
    farBush: lump(bush),
  };
}

export function createVegetation(v: Vegetation): Chunked[] {
  const grass = new THREE.MeshStandardNodeMaterial({ map: bladesTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95 });
  // Lit from above whichever side of a card is seen (the back of one would be turned to the ground, and black).
  grass.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize();
  const { leaves, bark, bush, plainBush, farBush, trunk, crown, plainCrown, farCrown, bare, twigs } = treeKit();
  const tuft = tuftGeometry();
  const inAll = (full: THREE.InstancedMesh | null, plain: THREE.BufferGeometry, far: THREE.BufferGeometry) => (full ? [full, plainer(full, plain, 1), plainer(full, far, 2)] : []);
  const pick = (plants: Plant[]) => (list: number[]) => list.map((i) => plants[i]!);
  const tree = (p: Plant) => new THREE.Vector3(p.scale, p.scale * 1.4, p.scale);
  return [
    new Chunked('vegetation:grass', v.grass, (list) => [
      instances(tuft, grass, pick(v.grass)(list), (p) => new THREE.Vector3(p.scale, p.scale, p.scale), tuftColour, 'vegetation:grass')!,
    ], 160, 260),
    new Chunked('vegetation:bushes', v.bushes, (list) => inAll(
      instances(bush, leaves, pick(v.bushes)(list), (p) => new THREE.Vector3(1.4 * p.scale, 1.1 * p.scale, 1.4 * p.scale), (p, c) => inSeason(p, c.setHSL(0.24 + p.shade * 0.08, 0.3, 0.16 + p.shade * 0.08), true), 'vegetation:bushes'), plainBush, farBush), 100, 620),
    new Chunked('vegetation:trees', v.trees, (list) => [
      instances(trunk, bark, pick(v.trees)(list), tree, (_, c) => c.setRGB(1, 1, 1), 'vegetation:trunks')!,
      ...inAll(instances(crown, leaves, pick(v.trees)(list).filter((p) => !isBare(p)), tree, (p, c) => inSeason(p, c.setHSL(0.22 + p.shade * 0.1, 0.32, 0.17 + p.shade * 0.08)), 'vegetation:crowns'), plainCrown, farCrown),
      instances(bare, twigs, pick(v.trees)(list).filter(isBare), tree, twigColour, 'vegetation:bare'),
    ].filter((m) => m !== null), 160, 620, 1200),
  ];
}
