import * as THREE from 'three/webgpu';
import type { Building, City, Material, Vec2 } from '../world';

/**
 * Turns a city plan into a few large meshes: every wall of one material in
 * one mesh, every slate roof in another, and so on, so thousands of
 * buildings cost a couple of dozen draw calls.
 *
 * Walls are textured with procedural facades: one canvas tile is one bay of
 * one storey (a window in its patch of brick or stone), repeated across the
 * wall in world units so windows line up with the floors. Each building gets
 * a slight tint so no two terraces are quite the same.
 */

export type V3 = [number, number, number];

/** Collects triangles for one material. */
export class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /** A flat quad a-b-c-d (anticlockwise seen from the front), with texture coordinates per corner. */
  quad(a: V3, b: V3, c: V3, d: V3, uv: [number, number, number, number], tint: number): void {
    const [u0, v0, u1, v1] = uv;
    this.tri(a, b, c, [u0, v0, u1, v0, u1, v1], tint);
    this.tri(a, c, d, [u0, v0, u1, v1, u0, v1], tint);
  }

  tri(a: V3, b: V3, c: V3, uv: number[], tint: number): void {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    n = n.map((x) => x / len);
    for (const p of [a, b, c]) {
      this.pos.push(...p);
      this.nrm.push(...n);
      this.col.push(tint, tint, tint);
    }
    this.uv.push(...uv);
  }

  /** Append a three.js geometry, transformed. */
  add(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, tint: number): void {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry).applyMatrix4(matrix);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const t = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
      this.col.push(tint, tint, tint);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// ---- Facade textures ---------------------------------------------------------

interface Facade {
  /** Base colour of the walling. */
  wall: string;
  /** Mortar or joint lines. */
  joint: string;
  /** Ashlar (big stone blocks) rather than brick. */
  ashlar: boolean;
  /** One bay: width and storey height, m. */
  bay: number;
  storey: number;
  /** Window as fractions of the tile. */
  window: { w: number; h: number; y: number; frame: string };
}

const FACADES: Record<Material, Facade> = {
  redBrick: { wall: '#8b4a33', joint: '#6f3a28', ashlar: false, bay: 2.5, storey: 3.3, window: { w: 0.44, h: 0.5, y: 0.25, frame: '#d8d2c2' } },
  sootyBrick: { wall: '#5b3a2f', joint: '#45291f', ashlar: false, bay: 3.5, storey: 3.5, window: { w: 0.5, h: 0.52, y: 0.22, frame: '#9b958a' } },
  millBrick: { wall: '#7e4532', joint: '#5f3122', ashlar: false, bay: 3.2, storey: 3.8, window: { w: 0.56, h: 0.6, y: 0.18, frame: '#b8b2a5' } },
  redSandstone: { wall: '#8f4f40', joint: '#7a4033', ashlar: true, bay: 3.5, storey: 3.5, window: { w: 0.42, h: 0.56, y: 0.22, frame: '#e2dccd' } },
  blondSandstone: { wall: '#b39a72', joint: '#988160', ashlar: true, bay: 3.5, storey: 3.5, window: { w: 0.42, h: 0.56, y: 0.22, frame: '#ece6d6' } },
  stone: { wall: '#7d766c', joint: '#665f56', ashlar: true, bay: 3.6, storey: 4, window: { w: 0.4, h: 0.58, y: 0.2, frame: '#d4cec0' } },
};

function facadeTexture(f: Facade, windows: boolean): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = f.wall;
  ctx.fillRect(0, 0, size, size);
  // Courses of brick or stone, with a little speckle of soot and weather.
  ctx.strokeStyle = f.joint;
  ctx.lineWidth = 1;
  const course = f.ashlar ? 16 : 6;
  for (let y = 0, row = 0; y < size; y += course, row++) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5);
    const unit = f.ashlar ? 32 : 14;
    for (let x = (row % 2) * (unit / 2); x < size; x += unit) {
      ctx.moveTo(x + 0.5, y);
      ctx.lineTo(x + 0.5, y + course);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,240,220'},${Math.random() * 0.08})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 4, 1 + Math.random() * 2);
  }
  if (windows) {
    const w = f.window.w * size;
    const h = f.window.h * size;
    const x = (size - w) / 2;
    // The tile's v runs up the wall; canvas y runs down.
    const y = size - (f.window.y * size + h);
    ctx.fillStyle = '#e9e3d4';
    ctx.fillRect(x - 3, y + h, w + 6, 4); // sill
    ctx.fillStyle = f.wall === FACADES.millBrick.wall ? '#3a3f42' : '#1d2124';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = f.window.frame;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w / 2, y + h);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 3, y - 5, w + 6, 5); // lintel shadow
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---- Building the meshes -----------------------------------------------------

type Part = 'slate' | 'flatRoof' | 'glass' | 'pavement' | 'gasholder' | 'water' | 'towpath';
type Key = `${Material}` | `${Material}:plain` | Part;

const PART_COLOURS: Record<Part, number> = {
  slate: 0x3b3e44,
  flatRoof: 0x34302c,
  glass: 0x5b6670,
  pavement: 0x6c665c,
  gasholder: 0x4f5a52,
  water: 0x27302b,
  towpath: 0x5e584d,
};

const ROOF_PITCH = Math.tan((35 * Math.PI) / 180);

export function createCityMesh(city: City): THREE.Group {
  const builders = new Map<Key, MeshBuilder>();
  const b = (k: Key) => {
    let m = builders.get(k);
    if (!m) builders.set(k, (m = new MeshBuilder()));
    return m;
  };

  for (const block of city.blocks) addBlock(b('pavement'), block.corners);
  for (const bldg of city.buildings) addBuilding(b, bldg);
  for (const c of city.chimneys) {
    const g = new THREE.CylinderGeometry(c.topRadius, c.baseRadius, c.height, 14, 1, true);
    b('sootyBrick:plain').add(g, new THREE.Matrix4().makeTranslation(c.x, c.height / 2, c.z), 0.85);
    const cap = new THREE.CylinderGeometry(c.topRadius * 1.25, c.topRadius * 1.25, 1.2, 14, 1, true);
    b('sootyBrick:plain').add(cap, new THREE.Matrix4().makeTranslation(c.x, c.height - 0.6, c.z), 0.6);
    g.dispose();
    cap.dispose();
  }
  for (const g of city.gasholders) addGasholder(b, g);
  addCanal(b, city.canal.path, city.canal.width);

  const group = new THREE.Group();
  group.name = 'city';
  const textures = new Map<string, THREE.Texture>();
  for (const [key, builder] of builders) {
    if (builder.empty) continue;
    let material: THREE.Material;
    if (key in PART_COLOURS) {
      const part = key as Part;
      material = new THREE.MeshStandardMaterial({
        color: PART_COLOURS[part],
        vertexColors: true,
        roughness: part === 'water' ? 0.15 : part === 'glass' ? 0.3 : 0.95,
        metalness: part === 'gasholder' ? 0.3 : 0,
        side: THREE.DoubleSide,
      });
    } else {
      const [mat, plain] = key.split(':') as [Material, string | undefined];
      const tk = `${mat}:${plain ? 'plain' : 'windows'}`;
      let map = textures.get(tk);
      if (!map) textures.set(tk, (map = facadeTexture(FACADES[mat], !plain)));
      material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    }
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.name = `city:${key}`;
    group.add(mesh);
  }
  return group;
}

function addBlock(m: MeshBuilder, corners: [Vec2, Vec2, Vec2, Vec2]): void {
  const y = 0.12;
  const [a, b, c, d] = corners.map((p) => [p.x, y, p.z] as V3) as [V3, V3, V3, V3];
  // Corners run anticlockwise seen from below; flip for an upward face.
  m.quad(a, d, c, b, [0, 0, 1, 1], 1);
  // Kerbs.
  const ring = [a, b, c, d];
  for (let i = 0; i < 4; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % 4]!;
    m.quad([p[0], 0, p[2]], [q[0], 0, q[2]], q, p, [0, 0, 1, 1], 0.8);
  }
}

/** A point in a building's own frame (x along, z across, y up) to world. */
function framer(bldg: Building): (x: number, y: number, z: number) => V3 {
  const c = Math.cos(bldg.angle);
  const s = Math.sin(bldg.angle);
  return (x, y, z) => [bldg.x + x * c - z * s, y, bldg.z + x * s + z * c];
}

function tintOf(bldg: Building): number {
  return 0.82 + 0.3 * bldg.tint;
}

function addBuilding(b: (k: Key) => MeshBuilder, bldg: Building): void {
  const P = framer(bldg);
  const f = FACADES[bldg.material];
  const walls = b(bldg.material);
  const plain = b(`${bldg.material}:plain`);
  const tint = tintOf(bldg);
  const L = bldg.length / 2;
  const D = bldg.depth / 2;
  const H = bldg.height;
  const u = (len: number) => len / f.bay;
  const v = (h: number) => h / f.storey;

  // Four walls, each running anticlockwise round the outside.
  const corners: Array<[number, number]> = [
    [-L, D],
    [L, D],
    [L, -D],
    [-L, -D],
  ];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i]!;
    const [x1, z1] = corners[(i + 1) % 4]!;
    const len = Math.hypot(x1 - x0, z1 - z0);
    walls.quad(P(x0, 0, z0), P(x1, 0, z1), P(x1, H, z1), P(x0, H, z0), [0, 0, u(len), v(H)], tint);
  }

  const rise = Math.min(D * ROOF_PITCH, 6);
  const slate = b('slate');
  const eave = 0.3; // overhang
  switch (bldg.roof) {
    case 'pitched': {
      slate.quad(P(-L - eave, H, D + eave), P(L + eave, H, D + eave), P(L + eave, H + rise, 0), P(-L - eave, H + rise, 0), [0, 0, 1, 1], tint);
      slate.quad(P(L + eave, H, -D - eave), P(-L - eave, H, -D - eave), P(-L - eave, H + rise, 0), P(L + eave, H + rise, 0), [0, 0, 1, 1], tint);
      // Gables.
      walls.tri(P(-L, H, -D), P(-L, H, D), P(-L, H + rise, 0), [0, v(0), u(bldg.depth), v(0), u(D), v(rise)], tint);
      walls.tri(P(L, H, D), P(L, H, -D), P(L, H + rise, 0), [0, v(0), u(bldg.depth), v(0), u(D), v(rise)], tint);
      break;
    }
    case 'hipped': {
      const ridge = Math.max(0, L - D);
      slate.quad(P(-L, H, D), P(L, H, D), P(ridge, H + rise, 0), P(-ridge, H + rise, 0), [0, 0, 1, 1], tint);
      slate.quad(P(L, H, -D), P(-L, H, -D), P(-ridge, H + rise, 0), P(ridge, H + rise, 0), [0, 0, 1, 1], tint);
      slate.tri(P(L, H, D), P(L, H, -D), P(ridge, H + rise, 0), [0, 0, 1, 0, 0.5, 1], tint);
      slate.tri(P(-L, H, -D), P(-L, H, D), P(-ridge, H + rise, 0), [0, 0, 1, 0, 0.5, 1], tint);
      break;
    }
    case 'flat': {
      const parapet = 0.9;
      b('flatRoof').quad(P(-L, H, D), P(L, H, D), P(L, H, -D), P(-L, H, -D), [0, 0, 1, 1], tint);
      // Parapet: the walls carry on a little above the roof.
      for (let i = 0; i < 4; i++) {
        const [x0, z0] = corners[i]!;
        const [x1, z1] = corners[(i + 1) % 4]!;
        const len = Math.hypot(x1 - x0, z1 - z0);
        plain.quad(P(x0, H, z0), P(x1, H, z1), P(x1, H + parapet, z1), P(x0, H + parapet, z0), [0, 0, u(len), v(parapet)], tint);
      }
      // Water tank or stair tower on a mill roof.
      if (bldg.kind === 'mill') {
        const tx = -L + 6;
        box(plain, P, tx, H, 0, 6, 5, Math.min(8, bldg.depth - 2), tint);
      }
      break;
    }
    case 'sawtooth': {
      // North lights: each tooth a slate slope rising to a glazed face.
      const teeth = Math.max(1, Math.round(bldg.length / 8));
      const w = bldg.length / teeth;
      const r = 3;
      const glass = b('glass');
      for (let i = 0; i < teeth; i++) {
        const x0 = -L + i * w;
        const x1 = x0 + w;
        slate.quad(P(x0, H, -D), P(x0, H, D), P(x1, H + r, D), P(x1, H + r, -D), [0, 0, 1, 1], tint);
        glass.quad(P(x1, H, D), P(x1, H, -D), P(x1, H + r, -D), P(x1, H + r, D), [0, 0, 1, 1], 1);
        walls.tri(P(x0, H, D), P(x1, H, D), P(x1, H + r, D), [0, 0, u(w), 0, u(w), v(r)], tint);
        walls.tri(P(x1, H, -D), P(x0, H, -D), P(x1, H + r, -D), [0, 0, u(w), 0, 0, v(r)], tint);
      }
      break;
    }
  }

  // Chimney stacks along the ridge of houses and tenements.
  if (bldg.kind === 'terrace' || bldg.kind === 'tenement' || bldg.kind === 'pub') {
    const spacing = bldg.kind === 'terrace' ? 10 : 9;
    const n = Math.max(1, Math.floor(bldg.length / spacing));
    const sw = bldg.kind === 'terrace' ? 0.9 : 1.3;
    for (let i = 0; i < n; i++) {
      const x = -L + (i + 0.5) * (bldg.length / n);
      box(plain, P, x, H + rise - 0.6, 0, sw, 2.2, 1.4, tint * 0.8);
    }
  }

  if (bldg.tower) {
    const t = bldg.tower;
    const s = t.size / 2;
    // Square tower rising from the ground, across the full depth of the building.
    box(plain, P, t.offset, 0, 0, t.size, t.height, t.size, tint);
    if (t.spire) {
      const tall = bldg.kind === 'church' ? t.size * 2.4 : t.size * 0.9;
      const top = P(t.offset, t.height + tall, 0);
      const ring: Array<[number, number]> = [
        [-s, s],
        [s, s],
        [s, -s],
        [-s, -s],
      ];
      for (let i = 0; i < 4; i++) {
        const [x0, z0] = ring[i]!;
        const [x1, z1] = ring[(i + 1) % 4]!;
        slate.tri(P(t.offset + x0, t.height, z0), P(t.offset + x1, t.height, z1), top, [0, 0, 1, 0, 0.5, 1], tint);
      }
    } else {
      b('flatRoof').quad(P(t.offset - s, t.height, s), P(t.offset + s, t.height, s), P(t.offset + s, t.height, -s), P(t.offset - s, t.height, -s), [0, 0, 1, 1], tint);
    }
  }
}

/** A box in a building's frame: centred at (x, z), standing on y. */
function box(m: MeshBuilder, P: (x: number, y: number, z: number) => V3, x: number, y: number, z: number, w: number, h: number, d: number, tint: number): void {
  const a = w / 2;
  const c = d / 2;
  const ring: Array<[number, number]> = [
    [-a, c],
    [a, c],
    [a, -c],
    [-a, -c],
  ];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % 4]!;
    m.quad(P(x + x0, y, z + z0), P(x + x1, y, z + z1), P(x + x1, y + h, z + z1), P(x + x0, y + h, z + z0), [0, 0, Math.hypot(x1 - x0, z1 - z0) / 3, h / 3.5], tint);
  }
  m.quad(P(x - a, y + h, z + c), P(x + a, y + h, z + c), P(x + a, y + h, z - c), P(x - a, y + h, z - c), [0, 0, 1, 1], tint * 0.7);
}

function addGasholder(b: (k: Key) => MeshBuilder, g: { x: number; z: number; radius: number; height: number }): void {
  const tank = new THREE.CylinderGeometry(g.radius, g.radius, g.height, 40, 1, false);
  b('gasholder').add(tank, new THREE.Matrix4().makeTranslation(g.x, g.height / 2, g.z), 1);
  tank.dispose();
  // The guide frame: tall columns round the bell, tied at the top.
  const frame = b('gasholder');
  const n = 12;
  const r = g.radius + 1.2;
  const top = g.height + 6;
  const column = new THREE.BoxGeometry(0.6, top, 0.6);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    frame.add(column, new THREE.Matrix4().makeTranslation(g.x + Math.cos(a) * r, top / 2, g.z + Math.sin(a) * r), 0.75);
    const a2 = ((i + 1) / n) * Math.PI * 2;
    const x0 = g.x + Math.cos(a) * r;
    const z0 = g.z + Math.sin(a) * r;
    const x1 = g.x + Math.cos(a2) * r;
    const z1 = g.z + Math.sin(a2) * r;
    const girder = new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0), 0.5, 0.4);
    const m = new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).setPosition((x0 + x1) / 2, top - 0.25, (z0 + z1) / 2);
    frame.add(girder, m, 0.75);
    girder.dispose();
  }
  column.dispose();
}

function addCanal(b: (k: Key) => MeshBuilder, path: Vec2[], width: number): void {
  const water = b('water');
  const tow = b('towpath');
  const ribbon = (m: MeshBuilder, from: number, to: number, y: number, tint: number) => {
    for (let i = 0; i < path.length - 1; i++) {
      const p = path[i]!;
      const q = path[i + 1]!;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz);
      // Right of the direction of travel: (-dz, dx)/len.
      const rx = -dz / len;
      const rz = dx / len;
      m.quad(
        [p.x + rx * to, y, p.z + rz * to],
        [q.x + rx * to, y, q.z + rz * to],
        [q.x + rx * from, y, q.z + rz * from],
        [p.x + rx * from, y, p.z + rz * from],
        [0, 0, 1, 1],
        tint,
      );
    }
  };
  ribbon(water, -width / 2, width / 2, 0.03, 1);
  ribbon(tow, width / 2, width / 2 + 4, 0.1, 1);
  ribbon(tow, -width / 2 - 4, -width / 2, 0.1, 1);
}
