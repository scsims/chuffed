import { addPitch } from './pitches';
import { addCricket, addFair, addGame, addPool } from './leisure';
import { freeze } from './freeze';
import * as THREE from 'three/webgpu';
import { attribute, float, mix, step, vec3 } from 'three/tsl';
import { CANAL, type Allotments, type Building, type Canal, type CanalArm, type City, type Material, type Park, type Vec2 } from '../world';
import { signAtlas, signUV } from './signs';
import { createLamps, GASLIGHT, glowAtNight, windowGlow, type Lamp } from './lighting';
import { normalMap } from './surfaceDetail';
import { Chunked } from './chunks';
import { grimyColour } from './grime';
import { mulberry32 } from '../world/random';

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
const WHITE = [1, 1, 1] as const;

/** Collects triangles for one material. */
export class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly painted: number[] = [];
  /** The paint on the windows of what's added next, 0–1 (see `framePaint`); only facades with windows need one. */
  paint: number | null = null;
  /** The colour what's added next is washed, over its own: none, left white. */
  wash: readonly [number, number, number] = WHITE;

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
      this.col.push(tint * this.wash[0], tint * this.wash[1], tint * this.wash[2]);
      if (this.paint !== null) this.painted.push(this.paint);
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
      if (this.paint !== null) this.painted.push(this.paint);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.paint !== null) g.setAttribute('paint', new THREE.Float32BufferAttribute(this.painted, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ---- Facade textures ---------------------------------------------------------

export interface Facade {
  /** Base colour of the walling. */
  wall: string;
  /** Mortar or joint lines. */
  joint: string;
  /** Ashlar (big stone blocks) rather than brick. */
  ashlar: boolean;
  /** Rendered or limewashed over: no joints to be seen. */
  smooth?: true;
  /** One bay: width and storey height, m. */
  bay: number;
  storey: number;
  /** Window as fractions of the tile. */
  window: { w: number; h: number; y: number };
  /**
   * The glazing: panes across and up in each sash, and how many sashes
   * (two for a sliding sash window, one for a mill's iron casement). Panes
   * were small: crown and cylinder glass came no bigger, and plate glass was
   * dear.
   */
  glazing: { across: number; up: number; sashes: 1 | 2 };
}

export const FACADES: Record<Material, Facade> = {
  // Terraces: six-over-six sashes.
  redBrick: { wall: '#8b4a33', joint: '#6f5a4c', ashlar: false, bay: 2.5, storey: 3.3, window: { w: 0.44, h: 0.5, y: 0.25 }, glazing: { across: 3, up: 2, sashes: 2 } },
  // Warehouses and works offices: eight-over-eight.
  sootyBrick: { wall: '#5b3a2f', joint: '#4c3f37', ashlar: false, bay: 3.5, storey: 3.5, window: { w: 0.5, h: 0.52, y: 0.22 }, glazing: { across: 4, up: 2, sashes: 2 } },
  // Mills: a fine grid of small panes in cast iron.
  millBrick: { wall: '#7e4532', joint: '#655146', ashlar: false, bay: 3.2, storey: 3.8, window: { w: 0.56, h: 0.6, y: 0.18 }, glazing: { across: 6, up: 8, sashes: 1 } },
  // Tenements in sandstone, and the town's stone buildings: sashes of six or nine panes each.
  redSandstone: { wall: '#8f4f40', joint: '#7a4033', ashlar: true, bay: 3.5, storey: 3.5, window: { w: 0.42, h: 0.56, y: 0.22 }, glazing: { across: 3, up: 2, sashes: 2 } },
  blondSandstone: { wall: '#b39a72', joint: '#988160', ashlar: true, bay: 3.5, storey: 3.5, window: { w: 0.42, h: 0.56, y: 0.22 }, glazing: { across: 3, up: 2, sashes: 2 } },
  stone: { wall: '#7d766c', joint: '#665f56', ashlar: true, bay: 3.6, storey: 4, window: { w: 0.4, h: 0.58, y: 0.2 }, glazing: { across: 3, up: 3, sashes: 2 } },
  // Cottages and boarding houses: limewashed rubble and stucco, pale, for a colour to be washed over it.
  render: { wall: '#f3f1ec', joint: '#edeae3', ashlar: true, smooth: true, bay: 2.6, storey: 2.7, window: { w: 0.4, h: 0.5, y: 0.27 }, glazing: { across: 3, up: 2, sashes: 2 } },
};

/** The facade tile's size, px: one bay by one storey. */
const FACADE_PX = 256;

/** The colour of glass in a window by day: dark, the room behind unlit. */
const GLASS = '#1a1e21';
/** Works' glass, never cleaned: a dull grey-brown film over it. */
const GRUBBY_GLASS = '#2c2a26';

/** A wall tile and its relief, painted from the same plan. */
interface FacadePlan {
  /** Each brick or block: its rectangle (px) and how much lighter or darker it is. */
  units: Array<{ x: number; y: number; w: number; h: number; shade: number }>;
  /** Mortar's width, px. */
  joint: number;
}

function planWalling(f: Facade, seed: number): FacadePlan {
  const rng = mulberry32(seed);
  const size = FACADE_PX;
  // Brick courses of 75 mm and stretchers of 225 mm; ashlar courses of 30 cm.
  const courseM = f.ashlar ? 0.3 : 0.075;
  const unitM = f.ashlar ? 0.75 : 0.225;
  const courses = Math.max(1, Math.round(f.storey / courseM));
  const perRow = Math.max(1, Math.round(f.bay / unitM));
  const ch = size / courses;
  const uw = size / perRow;
  const units: FacadePlan['units'] = [];
  for (let row = 0; row < courses; row++) {
    const y = row * ch;
    // Ashlar blocks vary in length; bricks are laid in stretcher bond.
    let x = row % 2 ? -uw / 2 : 0;
    while (x < size) {
      const w = f.ashlar ? uw * (0.7 + rng() * 0.6) : uw;
      units.push({ x, y, w, h: ch, shade: ((rng() - 0.5) * (f.ashlar ? 0.12 : 0.22) + (rng() < 0.06 ? -0.18 : 0)) * (f.smooth ? 0.15 : 1) });
      x += w;
    }
  }
  return { units, joint: f.ashlar ? 1.2 : 1 };
}

/** The window's rectangle on the tile, px (canvas y runs down). */
function windowPx(f: Facade) {
  const size = FACADE_PX;
  const w = f.window.w * size;
  const h = f.window.h * size;
  return { x: (size - w) / 2, y: size - (f.window.y * size + h), w, h };
}

/** Glazing bars and the frame, stroked: for the colour tile and the relief alike. */
function strokeGlazing(ctx: CanvasRenderingContext2D, f: Facade, bar: number, frame: number, meeting: number): void {
  const { x, y, w, h } = windowPx(f);
  const { across, up, sashes } = f.glazing;
  ctx.lineWidth = frame;
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath();
  const sashH = h / sashes;
  for (let sIdx = 0; sIdx < sashes; sIdx++) {
    const top = y + sIdx * sashH;
    for (let i = 1; i < up; i++) {
      ctx.moveTo(x, top + (sashH * i) / up);
      ctx.lineTo(x + w, top + (sashH * i) / up);
    }
  }
  for (let i = 1; i < across; i++) {
    ctx.moveTo(x + (w * i) / across, y);
    ctx.lineTo(x + (w * i) / across, y + h);
  }
  ctx.lineWidth = bar;
  ctx.stroke();
  // The meeting rails, where the two sashes overlap.
  if (sashes === 2) {
    ctx.beginPath();
    ctx.moveTo(x, y + sashH);
    ctx.lineTo(x + w, y + sashH);
    ctx.lineWidth = meeting;
    ctx.stroke();
  }
}

/** Where the window's paint is on the tile: white on the frame and glazing bars, black elsewhere. */
function frameMask(f: Facade): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FACADE_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, FACADE_PX, FACADE_PX);
  ctx.strokeStyle = '#fff';
  strokeGlazing(ctx, f, 2, 5, 4);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * What window frames were painted. At home mostly white lead gone cream with
 * the smoke, and the landlord's browns and greens; a firm used whatever
 * colour it had chosen for its gates and lorries, or red lead and grey on
 * iron casements, and did the lot with it.
 */
const HOME_PAINT = [0xd8d2c2, 0xcfc6ae, 0xe2dccd, 0xbfae86, 0x34543c, 0x5c3a26, 0x74302a, 0xd8d2c2, 0x2f4a60, 0x8a8468];
const WORKS_PAINT = [0x6a6e70, 0x35684a, 0x8c3f28, 0xcbbf9c, 0x3a5f80, 0x6b4a2e, 0x2a3032, 0x7f9c8a, 0x94302a, 0xa8a297, 0xa88a40, 0x4a7683];

/** A building's window paint, from its place in the list, 0–1. */
function framePaint(list: number[]): THREE.Node<'vec3'> {
  const k = (attribute('paint', 'float') as unknown as THREE.Node<'float'>).mul(list.length);
  const colour = (c: number) => {
    const v = new THREE.Color(c);
    return vec3(v.r, v.g, v.b);
  };
  let out = colour(list[0]!) as THREE.Node<'vec3'>;
  for (let i = 1; i < list.length; i++) out = mix(out, colour(list[i]!), step(float(i), k));
  return out;
}

const shadeHex = (hex: string, k: number) => {
  const c = new THREE.Color(hex);
  const f = 1 + k;
  return `rgb(${Math.min(255, c.r * 255 * f) | 0},${Math.min(255, c.g * 255 * f) | 0},${Math.min(255, c.b * 255 * f) | 0})`;
};

const facadeSeed = (f: Facade) => [...f.wall].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 17);

export function facadeTexture(f: Facade, windows: boolean, grubby = false): THREE.CanvasTexture {
  const size = FACADE_PX;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const plan = planWalling(f, facadeSeed(f));
  ctx.fillStyle = f.joint;
  ctx.fillRect(0, 0, size, size);
  // Each brick or block its own shade, with the mortar showing round it.
  for (const u of plan.units) {
    ctx.fillStyle = shadeHex(f.wall, u.shade);
    for (const dx of [0, size]) ctx.fillRect(u.x + dx - (u.x + u.w > size ? size : 0), u.y + plan.joint / 2, u.w - plan.joint, u.h - plan.joint);
  }
  // Weathering on the face of the bricks.
  const rng = mulberry32(facadeSeed(f) ^ 0x5bd1e995);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${rng() < 0.6 ? '0,0,0' : '255,240,220'},${rng() * 0.08})`;
    ctx.fillRect(rng() * size, rng() * size, 1 + rng() * 4, 1 + rng() * 2);
  }
  if (windows) {
    const { x, y, w, h } = windowPx(f);
    // Stone lintel and sill.
    ctx.fillStyle = '#c9c2b2';
    ctx.fillRect(x - 6, y - 9, w + 12, 9);
    ctx.fillStyle = '#e0d9c9';
    ctx.fillRect(x - 5, y + h, w + 10, 7);
    // The reveal: the window stands back in the wall, its sides in shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x - 3, y, w + 6, h);
    ctx.fillStyle = grubby ? GRUBBY_GLASS : GLASS;
    ctx.fillRect(x, y, w, h);
    const { across, up, sashes } = f.glazing;
    const pw = w / across;
    const ph = h / (up * sashes);
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < up * sashes; j++) {
        const px = x + i * pw;
        const py = y + j * ph;
        if (grubby) {
          // Years of soot and dust, thickest in the corners where no rain or cloth reaches.
          for (const [cx, cy] of [[px, py], [px + pw, py], [px, py + ph], [px + pw, py + ph]] as const) {
            const r = Math.min(pw, ph) * (0.55 + rng() * 0.25);
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, 'rgba(104,94,78,1)');
            g.addColorStop(0.45, 'rgba(92,83,68,0.7)');
            g.addColorStop(1, 'rgba(80,72,60,0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, pw, ph);
          }
          // The odd pane broken and boarded, or painted over.
          if (rng() < 0.03) {
            ctx.fillStyle = rng() < 0.5 ? '#4a3c2c' : '#5d6a5c';
            ctx.fillRect(px, py, pw, ph);
          }
        } else {
          // A glint on some panes, from the sky.
          ctx.fillStyle = `rgba(150,160,170,${0.04 + rng() * 0.12})`;
          ctx.fillRect(px, py, pw, ph * (0.3 + rng() * 0.5));
        }
      }
    }
    // Dark, for the paint to go over (`framePaint`): from far off, a pale frame would show through it.
    ctx.strokeStyle = '#1c1a17';
    strokeGlazing(ctx, f, 2, 5, 4);
    // The lintel's shadow on the top of the frame.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 3, y, w + 6, 4);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The facade's relief, as a normal map: mortar raked back, the window set deep in its reveal, the sill and lintel proud. */
export function facadeRelief(f: Facade, windows: boolean): THREE.CanvasTexture {
  const size = FACADE_PX;
  const plan = planWalling(f, facadeSeed(f));
  return normalMap(size, size, f.ashlar ? 2.5 : 3, (ctx) => {
    ctx.fillStyle = 'rgb(70,70,70)';
    ctx.fillRect(0, 0, size, size);
    const rng = mulberry32(facadeSeed(f) ^ 0x2545f491);
    for (const u of plan.units) {
      const l = 165 + (rng() - 0.5) * 30;
      ctx.fillStyle = `rgb(${l},${l},${l})`;
      for (const dx of [0, size]) ctx.fillRect(u.x + dx - (u.x + u.w > size ? size : 0), u.y + plan.joint / 2, u.w - plan.joint, u.h - plan.joint);
    }
    if (windows) {
      const { x, y, w, h } = windowPx(f);
      ctx.fillStyle = 'rgb(220,220,220)';
      ctx.fillRect(x - 6, y - 9, w + 12, 9);
      ctx.fillStyle = 'rgb(240,240,240)';
      ctx.fillRect(x - 5, y + h, w + 10, 7);
      ctx.fillStyle = 'rgb(10,10,10)';
      ctx.fillRect(x - 3, y, w + 6, h);
      ctx.fillStyle = 'rgb(25,25,25)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgb(90,90,90)';
      strokeGlazing(ctx, f, 2, 5, 4);
    }
  });
}

/**
 * The material for walls of a facade: its tile and relief, tinted per
 * building, dirtied with soot and streaks, and (in town, with windows) some
 * of its windows lit at night.
 */
export function facadeMaterial(material: Material, windows: boolean, lit: boolean, works = false): THREE.MeshStandardNodeMaterial {
  const f = FACADES[material];
  const map = facadeTexture(f, windows, works);
  const m = new THREE.MeshStandardNodeMaterial({ map, normalMap: facadeRelief(f, windows), vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  const w = f.window;
  const rect = windows ? { x0: (1 - w.w) / 2, x1: (1 + w.w) / 2, y0: w.y, y1: w.y + w.h } : null;
  // Soot, rain streaks, stains under the sills and damp at the foot.
  m.colorNode = grimyColour(map, rect, rect && lit ? { mask: frameMask(f), colour: framePaint(works ? WORKS_PAINT : HOME_PAINT) } : undefined, f.smooth ? 0.28 : 1);
  if (rect && lit) m.emissiveNode = windowGlow(map, rect, works ? { across: f.glazing.across, up: f.glazing.up * f.glazing.sashes } : undefined);
  return m;
}

// ---- Building the meshes -----------------------------------------------------

type Part = 'slate' | 'flatRoof' | 'glass' | 'pavement' | 'gasholder' | 'tank' | 'water' | 'towpath' | 'setts' | 'sign' | 'grass' | 'chalk' | 'paintwork' | 'pool' | 'gravel' | 'allotment' | 'shed' | 'railings' | 'bandstand' | 'headstone';
export type Key = `${Material}` | `${Material}:plain` | `${Material}:works` | Part;

const PART_COLOURS: Record<Part, number> = {
  slate: 0x3b3e44,
  flatRoof: 0x34302c,
  glass: 0x5b6670,
  pavement: 0xffffff,
  setts: 0xffffff,
  sign: 0xffffff,
  grass: 0x46552f,
  chalk: 0xd8d8cc,
  // Coloured as it's added.
  paintwork: 0xffffff,
  pool: 0x3f93a6,
  gravel: 0x6e6656,
  allotment: 0xffffff,
  shed: 0x3b2f24,
  railings: 0x1e2021,
  bandstand: 0x2f4a3a,
  gasholder: 0x4f5a52,
  tank: 0x5a4334,
  water: 0x27302b,
  towpath: 0x5e584d,
  // Weathered grey stone, sooted.
  headstone: 0x77756e,
};

const ROOF_PITCH = Math.tan((35 * Math.PI) / 180);

/**
 * Street surfaces, one 4 m tile each, colour and relief from the same
 * layout: granite setts in courses across the road, dark in the joints
 * and worn smooth on top; or the pavement's big York stone flags.
 */
const streetCache = new Map<string, { map: THREE.CanvasTexture; normal: THREE.CanvasTexture }>();
function streetTextures(kind: 'setts' | 'flags'): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const cached = streetCache.get(kind);
  if (cached) return cached;
  const size = 512;
  const ppm = size / STREET_TILE;
  // The layout: stones as rectangles, the same for colour and relief.
  let seed = kind === 'setts' ? 7 : 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const stones: Array<[number, number, number, number, number]> = [];
  const course = (kind === 'setts' ? 0.2 : 0.8) * ppm;
  for (let y = 0; y < size - 1; y += course) {
    let x = -rnd() * (kind === 'setts' ? 0.3 : 1.0) * ppm;
    while (x < size) {
      const len = (kind === 'setts' ? 0.22 + rnd() * 0.14 : 0.7 + rnd() * 0.6) * ppm;
      stones.push([x, y, len, course, rnd()]);
      x += len;
    }
  }
  const joint = kind === 'setts' ? 3 : 2;
  const paint = (ctx: CanvasRenderingContext2D, height: boolean) => {
    ctx.fillStyle = height ? 'rgb(40,40,40)' : kind === 'setts' ? '#2a2826' : '#3f3b36';
    ctx.fillRect(0, 0, size, size);
    for (const [x, y, w, h, r] of stones) {
      // Drawn twice across the seam so the tile wraps.
      for (const dx of [0, -size]) {
        if (height) {
          const g = ctx.createRadialGradient(x + dx + w / 2, y + h / 2, 0, x + dx + w / 2, y + h / 2, Math.max(w, h) * 0.7);
          g.addColorStop(0, 'rgb(225,225,225)');
          g.addColorStop(1, kind === 'setts' ? 'rgb(150,150,150)' : 'rgb(200,200,200)');
          ctx.fillStyle = g;
        } else {
          const v = kind === 'setts' ? 78 + r * 40 : 108 + r * 30;
          ctx.fillStyle = `rgb(${v + 4},${v + 1},${v - 4})`;
        }
        ctx.fillRect(x + dx + joint / 2, y + joint / 2, w - joint, h - joint);
      }
    }
    if (!height) {
      // Grime and puddle stains.
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = `rgba(20,18,15,${0.04 + rnd() * 0.1})`;
        ctx.beginPath();
        ctx.arc(rnd() * size, rnd() * size, 4 + rnd() * 30, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!, false);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const normal = normalMap(size, size, kind === 'setts' ? 6 : 3, (ctx) => paint(ctx, true));
  const t = { map, normal };
  streetCache.set(kind, t);
  return t;
}

/** What stands in one tile of the town: everything whose middle falls in it. */
interface TileContents {
  x: number;
  z: number;
  blocks: City['blocks'];
  buildings: Building[];
  chimneys: City['chimneys'];
  gasholders: City['gasholders'];
  tanks: City['tanks'];
  allotments: Allotments[];
  parks: Park[];
}

const tileOf = (x: number, z: number) => `${Math.floor(x / CITY_TILE)},${Math.floor(z / CITY_TILE)}`;
const middleOf = (c: Vec2[]): Vec2 => ({ x: c.reduce((s, p) => s + p.x, 0) / c.length, z: c.reduce((s, p) => s + p.z, 0) / c.length });

/** Sort the town into its tiles. */
function sortIntoTiles(city: City): Map<string, TileContents> {
  const tiles = new Map<string, TileContents>();
  const get = (p: Vec2) => {
    const key = tileOf(p.x, p.z);
    let t = tiles.get(key);
    if (!t) {
      const x = Math.floor(p.x / CITY_TILE) * CITY_TILE;
      const z = Math.floor(p.z / CITY_TILE) * CITY_TILE;
      tiles.set(key, (t = { x, z, blocks: [], buildings: [], chimneys: [], gasholders: [], tanks: [], allotments: [], parks: [] }));
    }
    return t;
  };
  for (const b of city.blocks) get(middleOf(b.corners)).blocks.push(b);
  for (const b of city.buildings) get(b).buildings.push(b);
  for (const c of city.chimneys) get(c).chimneys.push(c);
  for (const g of city.gasholders) get(g).gasholders.push(g);
  for (const t of city.tanks) get(t).tanks.push(t);
  for (const a of city.allotments) get(middleOf(a.corners)).allotments.push(a);
  for (const p of city.parks) get(middleOf(p.corners)).parks.push(p);
  return tiles;
}

/** One mesh per material: the materials shared between every tile. */
class CityMaterials {
  /** `treat`: something more to be done to each as it's made. */
  constructor(private readonly treat: (m: THREE.Material) => void = () => {}) {}
  private readonly materials = new Map<Key, THREE.Material>();
  get(key: Key): THREE.Material {
    let m = this.materials.get(key);
    if (!m) {
      this.materials.set(key, (m = cityMaterial(key)));
      if (key !== 'water' && key !== 'pool' && key !== 'glass' && key !== 'sign') this.treat(m);
    }
    return m;
  }
}

/** Meshes, one for each material, from a set of builders. */
function meshesOf(builders: Map<Key, MeshBuilder>, materials: CityMaterials, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const [key, builder] of builders) {
    if (builder.empty) continue;
    const mesh = new THREE.Mesh(builder.build(), materials.get(key));
    mesh.name = `${name}|${key}`;
    group.add(mesh);
  }
  return group;
}

/** Build one tile's meshes. */
function buildTile(t: TileContents, city: City, materials: CityMaterials, name: string): THREE.Group {
  const builders = new Map<Key, MeshBuilder>();
  const b = (k: Key) => {
    let m = builders.get(k);
    if (!m) builders.set(k, (m = new MeshBuilder()));
    return m;
  };
  for (const block of t.blocks) {
    addRoad(b('setts'), block.corners, block.road);
    addBlock(b('pavement'), block.corners);
    // Villas stand in gardens: grass inside the pavement.
    if (!block.bare && city.districts[block.district]?.kind === 'villas') {
      const g = insetGround(block.corners, 2.2, 0.14);
      b('grass').quad(g[0], g[3], g[2], g[1], [0, 0, 1, 1], 1);
    }
  }
  for (const bldg of t.buildings) addBuilding(b, bldg);
  for (const c of t.chimneys) {
    const g = new THREE.CylinderGeometry(c.topRadius, c.baseRadius, c.height, 14, 1, true);
    b('sootyBrick:plain').add(g, new THREE.Matrix4().makeTranslation(c.x, c.height / 2, c.z), 0.85);
    const cap = new THREE.CylinderGeometry(c.topRadius * 1.25, c.topRadius * 1.25, 1.2, 14, 1, true);
    b('sootyBrick:plain').add(cap, new THREE.Matrix4().makeTranslation(c.x, c.height - 0.6, c.z), 0.6);
    g.dispose();
    cap.dispose();
  }
  for (const g of t.gasholders) addGasholder(b, g);
  // Works tanks: iron vats on a brick plinth, a lid on top.
  for (const tk of t.tanks) {
    const plinth = new THREE.CylinderGeometry(tk.radius + 0.3, tk.radius + 0.3, 0.8, 20, 1, false);
    const vat = new THREE.CylinderGeometry(tk.radius, tk.radius, tk.height, 24, 1, false);
    const lid = new THREE.ConeGeometry(tk.radius + 0.1, 0.8, 24, 1, true);
    b('sootyBrick:plain').add(plinth, new THREE.Matrix4().makeTranslation(tk.x, 0.4, tk.z), 0.8);
    b('tank').add(vat, new THREE.Matrix4().makeTranslation(tk.x, 0.8 + tk.height / 2, tk.z), 1);
    b('tank').add(lid, new THREE.Matrix4().makeTranslation(tk.x, 0.8 + tk.height + 0.4, tk.z), 0.85);
    plinth.dispose();
    vat.dispose();
    lid.dispose();
  }
  for (const bldg of t.buildings) if (bldg.sign) addSign(b('sign'), bldg);
  for (const a of t.allotments) addAllotments(b, a);
  for (const p of t.parks) addPark(b, p);
  return meshesOf(builders, materials, name);
}

/** The canals, all of them: long ribbons, built at once. */
function buildCanal(city: City, materials: CityMaterials): THREE.Group {
  const builders = new Map<Key, MeshBuilder>();
  const b = (k: Key) => {
    let m = builders.get(k);
    if (!m) builders.set(k, (m = new MeshBuilder()));
    return m;
  };
  for (const canal of city.canals) addCanal(b, canal);
  return meshesOf(builders, materials, 'city:canal');
}

/** The whole town at once, tile by tile: one mesh per material in each tile. */
export function createCityMesh(city: City): THREE.Group {
  const materials = new CityMaterials();
  const group = new THREE.Group();
  group.name = 'city';
  for (const [key, t] of sortIntoTiles(city)) group.add(buildTile(t, city, materials, `city:${key}`));
  group.add(buildCanal(city, materials));
  return group;
}

/**
 * The town drawn only round the camera. Tiles within `keep` metres are
 * built, nearest first, a few milliseconds' worth each frame; tiles beyond
 * `drop` are taken out of the scene and kept in a cache of the last
 * `cacheSize`, for coming back to, before their geometry is let go. Each
 * frame, tiles lost in the fog are hidden.
 */
export class CityStreamer {
  readonly group = new THREE.Group();
  private readonly tiles: Map<string, TileContents>;
  private readonly materials: CityMaterials;
  private readonly shown = new Map<string, THREE.Group>();
  /** Dropped tiles, oldest first. */
  private readonly cache = new Map<string, THREE.Group>();
  /** How many tiles have been built, all told: for checking. */
  builds = 0;

  constructor(
    private readonly city: City,
    treat?: (m: THREE.Material) => void,
    private readonly keep = 700,
    private readonly drop = 900,
    private readonly cacheSize = 12,
  ) {
    this.group.name = 'city';
    this.materials = new CityMaterials(treat);
    this.tiles = sortIntoTiles(city);
    this.group.add(freeze(buildCanal(city, this.materials)));
  }

  /** How far a tile lies from a point, m: 0 within it. */
  private distance(t: TileContents, x: number, z: number): number {
    const dx = Math.max(t.x - x, 0, x - (t.x + CITY_TILE));
    const dz = Math.max(t.z - z, 0, z - (t.z + CITY_TILE));
    return Math.hypot(dx, dz);
  }

  /** Build every tile within reach of a point now: for the start, before the first frame. */
  async prime(x: number, z: number, breathe: () => Promise<void>): Promise<void> {
    const at = new THREE.Vector3(x, 0, z);
    do {
      this.update(at, Infinity, 25);
      await breathe();
    } while (this.waiting > 0);
  }

  /** How many tiles are in the scene, and how many are waiting to be built. */
  get stats(): { shown: number; cached: number; waiting: number } {
    return { shown: this.shown.size, cached: this.cache.size, waiting: this.waiting };
  }
  private waiting = 0;

  update(camera: THREE.Vector3, fogFar: number, budgetMs = 4): void {
    // Further out where the air's clearer: a village or a works across the fields, the edge of a town ahead.
    const keep = Number.isFinite(fogFar) ? Math.max(this.keep, fogFar + 240) : this.keep;
    const drop = keep + this.drop - this.keep;
    const want: Array<{ key: string; t: TileContents; d: number }> = [];
    for (const [key, t] of this.tiles) {
      const d = this.distance(t, camera.x, camera.z);
      const shown = this.shown.get(key);
      if (shown) {
        if (d > drop) this.retire(key, shown);
        // Buildings overhang their tile by a little: hide only what's well into the fog.
        else shown.visible = d - 40 < fogFar;
      } else if (d < keep) want.push({ key, t, d });
    }
    want.sort((a, b) => a.d - b.d);
    this.waiting = want.length;
    const start = performance.now();
    for (const { key, t, d } of want) {
      if (performance.now() - start > budgetMs) break;
      let g = this.cache.get(key);
      if (g) this.cache.delete(key);
      else {
        g = freeze(buildTile(t, this.city, this.materials, `city:${key}`));
        this.builds++;
      }
      g.visible = d - 40 < fogFar;
      this.group.add(g);
      this.shown.set(key, g);
      this.waiting--;
    }
  }

  private retire(key: string, g: THREE.Group): void {
    this.group.remove(g);
    this.shown.delete(key);
    this.cache.set(key, g);
    while (this.cache.size > this.cacheSize) {
      const [oldest, old] = this.cache.entries().next().value as [string, THREE.Group];
      this.cache.delete(oldest);
      old.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
  }
}


/** The city's tiles, metres square. */
const CITY_TILE = 320;

function cityMaterial(key: Key): THREE.Material {
  let material: THREE.Material;
  if (key === 'sign') {
    const atlas = signAtlas();
    material = glowAtNight(new THREE.MeshStandardMaterial({ map: atlas.map, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0xffc888, 0.3, atlas.lit);
  } else if (key === 'allotment') {
    material = new THREE.MeshStandardMaterial({ map: allotmentTexture(), vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  } else if (key === 'chalk') {
    // The lines on a pitch, over its grass.
    material = new THREE.MeshStandardMaterial({ color: PART_COLOURS.chalk, vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  } else if (key === 'gravel') {
    // Paths over grass.
    material = new THREE.MeshStandardMaterial({ color: PART_COLOURS.gravel, vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  } else if (key === 'grass') {
    material = new THREE.MeshStandardMaterial({ color: PART_COLOURS.grass, vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  } else if (key === 'setts' || key === 'pavement') {
    const t = key === 'setts' ? streetTextures('setts') : streetTextures('flags');
    material = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, vertexColors: true, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: key === 'setts' ? -1 : -2, polygonOffsetUnits: key === 'setts' ? -1 : -2 });
  } else if (key in PART_COLOURS) {
    const part = key as Part;
    material = new THREE.MeshStandardMaterial({
      color: PART_COLOURS[part],
      vertexColors: true,
      roughness: part === 'water' ? 0.15 : part === 'pool' ? 0.35 : part === 'paintwork' ? 0.6 : part === 'glass' ? 0.3 : 0.95,
      metalness: part === 'gasholder' || part === 'tank' ? 0.3 : 0,
      side: THREE.DoubleSide,
    });
  } else {
    const [mat, variant] = key.split(':') as [Material, string | undefined];
    const plain = variant === 'plain';
    // At night, some of the windows are lit.
    material = facadeMaterial(mat, !plain, true, variant === 'works');
  }
  return material;
}

/** Street lamps along the pavements, a little in from the kerb. */
const LAMP_SPACING = 32;
const LAMP_INSET = 0.6;
const LAMP_HEIGHT = 3.9;

/**
 * Gas lamps on every street corner and every so often between: iron posts
 * with a lantern on top, lit at dusk.
 */
/**
 * The street lamps. There are thousands, so the posts and lanterns come in
 * chunks drawn only within sight; their glows at night are always there.
 */
export function createStreetLamps(city: City): { group: THREE.Group; update(camera: THREE.Vector3): void } {
  const spots: Vec2[] = [];
  for (const block of city.blocks) {
    const c = block.corners;
    const cx = (c[0].x + c[1].x + c[2].x + c[3].x) / 4;
    const cz = (c[0].z + c[1].z + c[2].z + c[3].z) / 4;
    // Pull each point in towards the middle of the block.
    const inset = (p: Vec2): Vec2 => {
      const d = Math.hypot(cx - p.x, cz - p.z) || 1;
      return { x: p.x + ((cx - p.x) / d) * LAMP_INSET, z: p.z + ((cz - p.z) / d) * LAMP_INSET };
    };
    for (let i = 0; i < 4; i++) {
      const a = c[i]!;
      const b = c[(i + 1) % 4]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.round(len / LAMP_SPACING));
      for (let k = 0; k < n; k++) spots.push(inset({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
    }
  }

  const group = new THREE.Group();
  group.name = 'street lamps';
  const post = new THREE.CylinderGeometry(0.05, 0.08, LAMP_HEIGHT - 0.2, 6).translate(0, (LAMP_HEIGHT - 0.2) / 2, 0);
  const cap = new THREE.ConeGeometry(0.26, 0.22, 4).rotateY(Math.PI / 4).translate(0, LAMP_HEIGHT + 0.3, 0);
  const iron = new THREE.MeshStandardMaterial({ color: 0x22282a, roughness: 0.6, metalness: 0.3 });
  const lantern = glowAtNight(new THREE.MeshStandardMaterial({ color: 0xd9d2bc, roughness: 0.3 }), GASLIGHT, 1.5);
  const box = new THREE.BoxGeometry(0.3, 0.42, 0.3).translate(0, LAMP_HEIGHT, 0);
  const m = new THREE.Matrix4();
  const standards = new Chunked(
    'street lamps:standards',
    spots,
    (list) =>
      (
        [
          [post, iron],
          [cap, iron],
          [box, lantern],
        ] as const
      ).map(([geometry, material]) => {
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach((k, i) => mesh.setMatrixAt(i, m.makeTranslation(spots[k]!.x, 0.12, spots[k]!.z)));
        mesh.computeBoundingSphere();
        return mesh;
      }),
    200,
    520,
  );
  group.add(standards.group);
  group.add(createLamps(spots.map((p): Lamp => ({ x: p.x, y: LAMP_HEIGHT + 0.12, z: p.z, ground: 0.12, halo: 2, pool: 5 }))));
  return { group, update: (camera) => standards.update(camera) };
}

/** The streets' surfaces, for what's laid along them: setts, and flags. */
export const streetSurface = (kind: 'setts' | 'pavement'): THREE.Material => cityMaterial(kind);

/** Metres of street to one tile of the setts and flags textures. */
const STREET_TILE = 4;
/** A flat quad with its texture laid in world metres, so neighbours' tiles line up. */
export function worldQuad(m: MeshBuilder, a: V3, b: V3, c: V3, d: V3, tint: number): void {
  const uv = (p: V3) => [p[0] / STREET_TILE, p[2] / STREET_TILE];
  m.tri(a, b, c, [...uv(a), ...uv(b), ...uv(c)], tint);
  m.tri(a, c, d, [...uv(a), ...uv(c), ...uv(d)], tint);
}

/**
 * The carriageway round a block: setts laid out `margin` metres from its
 * kerb. Neighbouring blocks' roads overlap in the middle of the street,
 * level and laid to the same world grid, so the join doesn't show.
 */
function addRoad(m: MeshBuilder, corners: [Vec2, Vec2, Vec2, Vec2], margin: number): void {
  if (margin <= 0.2) return;
  const [a, b, , d] = corners;
  const lu = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const lv = Math.hypot(d.x - a.x, d.z - a.z) || 1;
  const u = { x: (b.x - a.x) / lu, z: (b.z - a.z) / lu };
  const v = { x: (d.x - a.x) / lv, z: (d.z - a.z) / lv };
  const y = 0.03;
  const out = (p: Vec2, su: number, sv: number): V3 => [p.x + (u.x * su + v.x * sv) * margin, y, p.z + (u.z * su + v.z * sv) * margin];
  const [c0, c1, c2, c3] = corners;
  worldQuad(m, out(c0, -1, -1), out(c3, -1, 1), out(c2, 1, 1), out(c1, 1, -1), 1);
}

function addBlock(m: MeshBuilder, corners: [Vec2, Vec2, Vec2, Vec2]): void {
  const y = 0.12;
  const [a, b, c, d] = corners.map((p) => [p.x, y, p.z] as V3) as [V3, V3, V3, V3];
  // Corners run anticlockwise seen from below; flip for an upward face.
  worldQuad(m, a, d, c, b, 1);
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

/** Places of work: grimy glass, and lit a floor at a time. */
const WORKS = new Set<Building['kind']>(['mill', 'warehouse', 'works', 'factory', 'maltings', 'retortHouse', 'engineHouse', 'brewhouse', 'store']);

function addBuilding(b: (k: Key) => MeshBuilder, bldg: Building): void {
  const P = framer(bldg);
  const f = FACADES[bldg.material];
  const plain = b(`${bldg.material}:plain`);
  // Kilns, sheds, depots and foundries have no rows of windows: they're lit from the roof.
  const walls = bldg.kind === 'kiln' || bldg.kind === 'shed' || bldg.kind === 'depot' || bldg.kind === 'foundry' ? plain : WORKS.has(bldg.kind) ? b(`${bldg.material}:works`) : b(bldg.material);
  const tint = tintOf(bldg);
  if (walls !== plain) walls.paint = bldg.paint ?? (bldg.tint * 37.7) % 1;
  // (Stone where there are no mills is as it was quarried, not black.)
  const wash = bldg.wash === undefined ? WHITE : bldg.material === 'render' ? washOf(bldg.wash) : bldg.material === 'stone' ? CLEAN_STONE : WHITE;
  plain.wash = walls.wash = wash;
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
  // Windows only in whole bays (stretched a little to fit) and whole
  // storeys, so none is cut off at a corner or by the eaves: above the last
  // storey that has room for its window, and in the gables, plain walling.
  const storeys = v(H);
  const whole = Math.floor(storeys);
  const top = storeys - whole >= f.window.y + f.window.h + 0.06 ? H : whole * f.storey;
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i]!;
    const [x1, z1] = corners[(i + 1) % 4]!;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const bays = Math.round(u(len));
    // A terrace's ends are blank gable walls.
    // A theatre has windows only at the front of house.
    const blankEnd = ((bldg.kind === 'terrace' || bldg.kind === 'cottage' || bldg.kind === 'boarding') && i % 2 === 1) || (bldg.kind === 'theatre' && i !== (bldg.sign ? 1 - bldg.sign.front : -1));
    if (walls === plain || bays < 1 || blankEnd || top <= 0) {
      plain.quad(P(x0, 0, z0), P(x1, 0, z1), P(x1, H, z1), P(x0, H, z0), [0, 0, u(len), v(H)], tint);
      continue;
    }
    walls.quad(P(x0, 0, z0), P(x1, 0, z1), P(x1, top, z1), P(x0, top, z0), [0, 0, bays, v(top)], tint);
    if (top < H) plain.quad(P(x0, top, z0), P(x1, top, z1), P(x1, H, z1), P(x0, H, z0), [0, v(top), bays, v(H)], tint);
  }

  const rise = Math.min(D * ROOF_PITCH, 6);
  const slate = b('slate');
  const eave = 0.3; // overhang
  switch (bldg.roof) {
    case 'pitched': {
      slate.quad(P(-L - eave, H, D + eave), P(L + eave, H, D + eave), P(L + eave, H + rise, 0), P(-L - eave, H + rise, 0), [0, 0, 1, 1], tint);
      slate.quad(P(L + eave, H, -D - eave), P(-L - eave, H, -D - eave), P(-L - eave, H + rise, 0), P(L + eave, H + rise, 0), [0, 0, 1, 1], tint);
      // Gables.
      plain.tri(P(-L, H, -D), P(-L, H, D), P(-L, H + rise, 0), [0, v(0), u(bldg.depth), v(0), u(D), v(rise)], tint);
      plain.tri(P(L, H, D), P(L, H, -D), P(L, H + rise, 0), [0, v(0), u(bldg.depth), v(0), u(D), v(rise)], tint);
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
    case 'monitor': {
      // A pitched roof with a glazed lantern along the ridge, to light and air a casting shop.
      slate.quad(P(-L - eave, H, D + eave), P(L + eave, H, D + eave), P(L + eave, H + rise, 0), P(-L - eave, H + rise, 0), [0, 0, 1, 1], tint);
      slate.quad(P(L + eave, H, -D - eave), P(-L - eave, H, -D - eave), P(-L - eave, H + rise, 0), P(L + eave, H + rise, 0), [0, 0, 1, 1], tint);
      plain.tri(P(-L, H, -D), P(-L, H, D), P(-L, H + rise, 0), [0, v(0), u(bldg.depth), v(0), u(D), v(rise)], tint);
      plain.tri(P(L, H, D), P(L, H, -D), P(L, H + rise, 0), [0, v(0), u(bldg.depth), v(0), u(D), v(rise)], tint);
      const w = Math.min(D * 0.35, 3);
      const ll = L * 0.85;
      const foot = H + rise * (1 - w / D);
      const top = H + rise + 1.2;
      const glass = b('glass');
      glass.quad(P(-ll, foot, w), P(ll, foot, w), P(ll, top, w), P(-ll, top, w), [0, 0, 1, 1], 1);
      glass.quad(P(ll, foot, -w), P(-ll, foot, -w), P(-ll, top, -w), P(ll, top, -w), [0, 0, 1, 1], 1);
      const cap = w * ROOF_PITCH + 0.4;
      slate.quad(P(-ll - 0.3, top, w + 0.3), P(ll + 0.3, top, w + 0.3), P(ll + 0.3, top + cap, 0), P(-ll - 0.3, top + cap, 0), [0, 0, 1, 1], tint);
      slate.quad(P(ll + 0.3, top, -w - 0.3), P(-ll - 0.3, top, -w - 0.3), P(-ll - 0.3, top + cap, 0), P(ll + 0.3, top + cap, 0), [0, 0, 1, 1], tint);
      for (const e of [-1, 1]) plain.quad(P(e * ll, foot, e * w), P(e * ll, foot, -e * w), P(e * ll, top, -e * w), P(e * ll, top, e * w), [0, 0, 1, 1], tint);
      break;
    }
    case 'ridged': {
      // Several pitched spans side by side across the depth, gables to the ends.
      const n = Math.max(2, bldg.spans ?? Math.round(bldg.depth / 12));
      const sd = bldg.depth / n;
      const r = Math.min((sd / 2) * ROOF_PITCH, 4);
      for (let k = 0; k < n; k++) {
        const z0 = -D + k * sd;
        const z1 = z0 + sd;
        const zm = (z0 + z1) / 2;
        const e0 = k === 0 ? eave : 0;
        const e1 = k === n - 1 ? eave : 0;
        slate.quad(P(-L - eave, H, z1 + e1), P(L + eave, H, z1 + e1), P(L + eave, H + r, zm), P(-L - eave, H + r, zm), [0, 0, 1, 1], tint);
        slate.quad(P(L + eave, H, z0 - e0), P(-L - eave, H, z0 - e0), P(-L - eave, H + r, zm), P(L + eave, H + r, zm), [0, 0, 1, 1], tint);
        plain.tri(P(-L, H, z0), P(-L, H, z1), P(-L, H + r, zm), [0, v(0), u(sd), v(0), u(sd / 2), v(r)], tint);
        plain.tri(P(L, H, z1), P(L, H, z0), P(L, H + r, zm), [0, v(0), u(sd), v(0), u(sd / 2), v(r)], tint);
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
        plain.tri(P(x0, H, D), P(x1, H, D), P(x1, H + r, D), [0, 0, u(w), 0, u(w), v(r)], tint);
        plain.tri(P(x1, H, -D), P(x0, H, -D), P(x1, H + r, -D), [0, 0, u(w), 0, 0, v(r)], tint);
      }
      break;
    }
  }

  // A malt kiln's cowl, on the peak of its pyramid roof.
  if (bldg.kind === 'kiln') {
    box(plain, P, 0, H + rise - 0.8, 0, 1.8, 2.6, 1.8, tint * 0.75);
    box(slate, P, 0, H + rise + 1.8, 0, 2.4, 0.5, 2.4, tint);
  }
  // A works' square stack against the back wall.
  if (bldg.stack) {
    const w = bldg.stack.size ?? 1.8;
    box(plain, P, bldg.stack.offset, 0, -D - w / 2, w, H + rise + bldg.stack.height, w, tint * 0.85);
  }
  // A warehouse's hoist: a timber lucam jutting from the top of the street front.
  if (bldg.lucam) {
    const lh = Math.min(H * 0.5, 7);
    box(b('shed'), P, bldg.lucam.offset, H - lh + 0.6, D + 0.75, 2.6, lh, 1.5, 1);
    box(slate, P, bldg.lucam.offset, H + 0.6, D + 0.55, 3, 0.25, 2.1, tint);
  }

  if (bldg.bays) addBays(walls, slate, bldg, bldg.bays, tint);

  // Chimney stacks along the ridge of houses and tenements.
  if (bldg.kind === 'terrace' || bldg.kind === 'tenement' || bldg.kind === 'pub' || bldg.kind === 'cottage' || bldg.kind === 'boarding' || (bldg.material === 'render' && bldg.kind === 'shop')) {
    const spacing = bldg.kind === 'terrace' ? 10 : bldg.kind === 'cottage' ? 5.5 : bldg.kind === 'boarding' ? 6.5 : 9;
    const n = Math.max(1, Math.floor(bldg.length / spacing));
    const sw = bldg.kind === 'terrace' || bldg.kind === 'cottage' ? 0.9 : 1.3;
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

const CLEAN_STONE = [2, 1.96, 1.88] as const;
const washes = new Map<number, readonly [number, number, number]>();
/** A wash's colour as the vertex colours have it. */
function washOf(hex: number): readonly [number, number, number] {
  let w = washes.get(hex);
  if (!w) {
    const c = new THREE.Color(hex);
    washes.set(hex, (w = [c.r, c.g, c.b]));
  }
  return w;
}

/** Bay windows, canted, from the ground to just under the eaves, each under its own little roof. */
function addBays(walls: MeshBuilder, slate: MeshBuilder, bldg: Building, bays: NonNullable<Building['bays']>, tint: number): void {
  const P = framer(bldg);
  const f = FACADES[bldg.material];
  const { count, front } = bays;
  const house = bldg.length / count;
  const floors = Math.max(1, Math.floor(bldg.height / f.storey) - (bldg.storeys > 3 ? 1 : 0));
  const top = floors * f.storey;
  const [wide, flat, out] = [2.9, 1.7, 0.95];
  // Anticlockwise seen from outside, whichever side it's on.
  const z = (o: number) => front * (bldg.depth / 2 + o);
  for (let k = 0; k < count; k++) {
    const x = -bldg.length / 2 + (k + (k % 2 ? 0.36 : 0.64)) * house;
    const ring: Array<[number, number]> = [[x - (front * wide) / 2, 0], [x - (front * flat) / 2, out], [x + (front * flat) / 2, out], [x + (front * wide) / 2, 0]];
    for (let i = 0; i < 3; i++) {
      const [x0, o0] = ring[i]!;
      const [x1, o1] = ring[i + 1]!;
      walls.quad(P(x0, 0, z(o0)), P(x1, 0, z(o1)), P(x1, top, z(o1)), P(x0, top, z(o0)), [0, 0, 1, floors], tint * 1.04);
      slate.tri(P(x0, top, z(o0)), P(x1, top, z(o1)), P(x, top + 0.8, z(0)), [0, 0, 1, 0, 0.5, 1], tint);
    }
  }
}

/**
 * A building's painted ground-floor front: a shop or pub across its whole
 * width, a public building's entrance in the middle, on the street side.
 */
function addSign(m: MeshBuilder, bldg: Building): void {
  const sign = bldg.sign!;
  const P = framer(bldg);
  const whole = sign.kind === 'shop' || sign.kind === 'pub';
  const half = whole ? bldg.length / 2 - 0.15 : Math.min(bldg.length / 2 - 0.5, sign.kind === 'cinema' ? 9 : sign.kind === 'theatre' ? 10 : 6);
  const height = sign.kind === 'cinema' || sign.kind === 'theatre' ? 5 : 3.6;
  const z = sign.front * (bldg.depth / 2 + 0.04);
  const [u0, v0, u1, v1] = signUV(sign.kind, sign.variant);
  // Facing out: seen from the street, left to right.
  const [xa, xb] = sign.front > 0 ? [-half, half] : [half, -half];
  const a = P(xa, 0, z);
  const b = P(xb, 0, z);
  const c = P(xb, height, z);
  const d = P(xa, height, z);
  m.tri(a, b, c, [u0, v0, u1, v0, u1, v1], 1);
  m.tri(a, c, d, [u0, v0, u1, v1, u0, v1], 1);
}

/** A point in an allotment or park's frame: x along `angle`, z across, from its centre. */
export function blockFramer(corners: [Vec2, Vec2, Vec2, Vec2], angle: number) {
  const cx = (corners[0].x + corners[2].x) / 2;
  const cz = (corners[0].z + corners[2].z) / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return (x: number, y: number, z: number): V3 => [cx + x * c - z * s, y, cz + x * s + z * c];
}

/** Ground inset from a block's kerb, at y: four corners pulled in towards the middle. */
function insetGround(corners: [Vec2, Vec2, Vec2, Vec2], inset: number, y: number): [V3, V3, V3, V3] {
  const cx = (corners[0].x + corners[2].x) / 2;
  const cz = (corners[0].z + corners[2].z) / 2;
  return corners.map((p) => {
    const d = Math.hypot(p.x - cx, p.z - cz) || 1;
    return [p.x + ((cx - p.x) / d) * inset * 1.41, y, p.z + ((cz - p.z) / d) * inset * 1.41] as V3;
  }) as [V3, V3, V3, V3];
}

/** Allotments: dug plots in rows, a shed at the end of most, a fence round. */
function addAllotments(b: (k: Key) => MeshBuilder, a: Allotments): void {
  const [p0, p1, p2, p3] = insetGround(a.corners, 1.2, 0.14);
  const along = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  const across = Math.hypot(p3[0] - p0[0], p3[2] - p0[2]);
  // Plot texture: one 9 m plot per tile, rows running across the block.
  b('allotment').quad(p0, p3, p2, p1, [0, 0, across / 9, along / 9], 1);
  for (const s of a.sheds) {
    const P = (x: number, y: number, z: number): V3 => [s.x + x * Math.cos(s.angle) - z * Math.sin(s.angle), y, s.z + x * Math.sin(s.angle) + z * Math.cos(s.angle)];
    box(b('shed'), P, 0, 0.14, 0, s.length, 1.9, s.depth, 0.8 + 0.4 * ((s.x * 7.3) % 1));
    // A felted pent roof, overhanging.
    b('flatRoof').quad(P(-s.length / 2 - 0.15, 2.15, s.depth / 2 + 0.15), P(s.length / 2 + 0.15, 2.15, s.depth / 2 + 0.15), P(s.length / 2 + 0.15, 2.0, -s.depth / 2 - 0.15), P(-s.length / 2 - 0.15, 2.0, -s.depth / 2 - 0.15), [0, 0, 1, 1], 1);
  }
  fence(b('shed'), [p0, p1, p2, p3], 1.1, 2.5);
}

/** Posts and rails round a ground's edge. */
function fence(m: MeshBuilder, ring: V3[], height: number, spacing: number): void {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const c = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(c[0] - a[0], c[2] - a[2]);
    const n = Math.max(1, Math.round(len / spacing));
    const at = (t: number, y: number): V3 => [a[0] + (c[0] - a[0]) * t, y, a[2] + (c[2] - a[2]) * t];
    const ux = ((c[0] - a[0]) / len) * 0.04;
    const uz = ((c[2] - a[2]) / len) * 0.04;
    for (let k = 0; k < n; k++) {
      const p = at(k / n, 0);
      m.quad([p[0] - ux, 0, p[2] - uz], [p[0] + ux, 0, p[2] + uz], [p[0] + ux, height, p[2] + uz], [p[0] - ux, height, p[2] - uz], [0, 0, 1, 1], 0.9);
    }
    for (const y of [height * 0.45, height * 0.9]) {
      m.quad(at(0, y - 0.04), at(1, y - 0.04), at(1, y + 0.04), at(0, y + 0.04), [0, 0, 1, 1], 0.9);
      m.quad(at(1, y - 0.04), at(0, y - 0.04), at(0, y + 0.04), at(1, y + 0.04), [0, 0, 1, 1], 0.9);
    }
  }
}

/** A recreation ground: grass with paths crossing, railings round, a bandstand in the middle. */
function addPark(b: (k: Key) => MeshBuilder, park: Park): void {
  if (park.paved) {
    addSquare(b, park);
    return;
  }
  if (park.pitch === 'cricket') {
    addCricket(b, park);
    return;
  }
  if (park.resort) {
    (park.resort === 'pool' ? addPool : addFair)(b, park);
    return;
  }
  if (park.pitch) {
    addPitch(b, park);
    return;
  }
  if (park.cemetery) {
    addCemetery(b, park);
    return;
  }
  const ring = insetGround(park.corners, 0.8, 0.14);
  b('grass').quad(ring[0], ring[3], ring[2], ring[1], [0, 0, 1, 1], 1);
  const P = blockFramer(park.corners, park.angle);
  const along = Math.hypot(ring[1][0] - ring[0][0], ring[1][2] - ring[0][2]) / 2;
  const across = Math.hypot(ring[3][0] - ring[0][0], ring[3][2] - ring[0][2]) / 2;
  const games = park.games ?? [];
  for (const g of games) addGame(b, park, g);
  // Gravel paths, edge to edge both ways, but for what's laid out across them.
  const reach = (side: 1 | -1) => Math.min(along, ...games.filter((g) => Math.sign(g.x) === side && Math.abs(g.z) < g.depth / 2 + 1.5).map((g) => Math.abs(g.x) - g.length / 2 - 1.6));
  const path = b('gravel');
  path.quad(P(-reach(-1), 0.16, -1.5), P(-reach(-1), 0.16, 1.5), P(reach(1), 0.16, 1.5), P(reach(1), 0.16, -1.5), [0, 0, 1, 1], 1);
  path.quad(P(-1.5, 0.16, -across), P(-1.5, 0.16, across), P(1.5, 0.16, across), P(1.5, 0.16, -across), [0, 0, 1, 1], 1);
  // The bandstand: an octagon on a plinth, iron columns, an ogee roof.
  const r = 4;
  const band = b('bandstand');
  const plinth = new THREE.CylinderGeometry(r + 0.3, r + 0.4, 0.9, 8).translate(0, 0.45, 0);
  const roof = new THREE.ConeGeometry(r + 0.6, 2.4, 8).translate(0, 4.6, 0);
  const finial = new THREE.ConeGeometry(0.25, 1, 8).translate(0, 6.2, 0);
  const at = new THREE.Matrix4().makeTranslation(park.bandstand.x, 0.14, park.bandstand.z);
  b('pavement').add(plinth, at, 0.9);
  band.add(roof, at, 1);
  band.add(finial, at, 1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const col = new THREE.CylinderGeometry(0.08, 0.1, 2.6, 6).translate(Math.cos(a) * (r - 0.2), 2.2, Math.sin(a) * (r - 0.2));
    band.add(col, at, 1);
    col.dispose();
  }
  for (const g of [plinth, roof, finial]) g.dispose();
  fence(b('railings'), ring, 1.2, 0.25);
}

/**
 * A cemetery: grass behind railings, a gravel path down the middle from
 * the gate, and headstones in rows either side, clear of the chapel by the
 * gate; here and there a taller monument.
 */
function addCemetery(b: (k: Key) => MeshBuilder, park: Park): void {
  const ring = insetGround(park.corners, 0.8, 0.14);
  b('grass').quad(ring[0], ring[3], ring[2], ring[1], [0, 0, 1, 1], 1);
  const P = blockFramer(park.corners, park.angle);
  const along = Math.hypot(ring[1][0] - ring[0][0], ring[1][2] - ring[0][2]) / 2;
  const across = Math.hypot(ring[3][0] - ring[0][0], ring[3][2] - ring[0][2]) / 2;
  b('gravel').quad(P(-along, 0.16, -1.5), P(-along, 0.16, 1.5), P(along, 0.16, 1.5), P(along, 0.16, -1.5), [0, 0, 1, 1], 1);
  const stone = new THREE.BoxGeometry(0.55, 0.7, 0.1);
  const tall = new THREE.BoxGeometry(0.5, 1.8, 0.5);
  let n = 0;
  for (let x = -along + 26; x < along - 3; x += 3) {
    for (const side of [-1, 1]) {
      for (let z = 4; z < across - 2.5; z += 2.2) {
        n++;
        // A grave every so often left empty, or long since sunk.
        if ((n * 2654435761) % 7 === 0) continue;
        const [px, , pz] = P(x, 0, side * z);
        const big = (n * 40503) % 23 === 0;
        const m = new THREE.Matrix4().makeTranslation(px, big ? 1.04 : 0.49, pz).multiply(new THREE.Matrix4().makeRotationY(-park.angle + Math.PI / 2 + ((n % 5) - 2) * 0.03));
        b('headstone').add(big ? tall : stone, m, 0.8 + ((n * 7) % 10) / 40);
      }
    }
  }
  stone.dispose();
  tall.dispose();
  fence(b('railings'), ring, 1.2, 0.25);
}

/**
 * A square before the station, flagged like the pavements round it: in the
 * middle, a monument, a stepped base and a tall column with a figure on
 * top, as every town put up to someone.
 */
function addSquare(b: (k: Key) => MeshBuilder, park: Park): void {
  const at = new THREE.Matrix4().makeTranslation(park.bandstand.x, 0.12, park.bandstand.z).multiply(new THREE.Matrix4().makeRotationY(-park.angle));
  const parts = [
    new THREE.BoxGeometry(7, 0.5, 7).translate(0, 0.25, 0),
    new THREE.BoxGeometry(5.4, 0.5, 5.4).translate(0, 0.75, 0),
    new THREE.BoxGeometry(2.6, 3.2, 2.6).translate(0, 2.6, 0),
    new THREE.BoxGeometry(3, 0.4, 3).translate(0, 4.4, 0),
  ];
  for (const g of parts) b('stone:plain').add(g, at, 0.95);
  const shaft = new THREE.CylinderGeometry(0.75, 0.9, 11, 12).translate(0, 10.1, 0);
  const capital = new THREE.BoxGeometry(2, 0.7, 2).translate(0, 15.95, 0);
  b('blondSandstone:plain').add(shaft, at, 1);
  b('blondSandstone:plain').add(capital, at, 1);
  // The figure, in bronze long gone dark.
  const body = new THREE.CylinderGeometry(0.42, 0.55, 2.2, 8).translate(0, 17.4, 0);
  const head = new THREE.SphereGeometry(0.3, 8, 6).translate(0, 18.75, 0);
  b('railings').add(body, at, 1);
  b('railings').add(head, at, 1);
  for (const g of [...parts, shaft, capital, body, head]) g.dispose();
}

/** A plot's worth of allotment, one 9 m tile: dug soil, rows of greens, a cinder path down one side. */
let allotmentMap: THREE.CanvasTexture | null = null;
function allotmentTexture(): THREE.CanvasTexture {
  if (allotmentMap) return allotmentMap;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3a2c20';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '20,14,10' : '90,70,50'},${Math.random() * 0.3})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 5, 2 + Math.random() * 3);
  }
  // Rows of cabbages, beans, potatoes: blobs of greens along each row.
  for (let y = 24; y < size - 10; y += 18) {
    const crop = Math.random();
    if (crop < 0.2) continue; // dug over
    for (let x = 6; x < size - 30; x += 8 + Math.random() * 4) {
      ctx.fillStyle = `hsl(${85 + crop * 40},${30 + crop * 20}%,${20 + Math.random() * 12}%)`;
      ctx.beginPath();
      ctx.arc(x, y + (Math.random() - 0.5) * 3, 3 + crop * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // The cinder path between plots, and a grass edge.
  ctx.fillStyle = '#4a4640';
  ctx.fillRect(size - 22, 0, 22, size);
  ctx.fillStyle = '#3d4a2a';
  ctx.fillRect(0, 0, size, 8);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  allotmentMap = t;
  return t;
}

/** A box in a building's frame: centred at (x, z), standing on y. */
export function box(m: MeshBuilder, P: (x: number, y: number, z: number) => V3, x: number, y: number, z: number, w: number, h: number, d: number, tint: number): void {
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

function addCanal(b: (k: Key) => MeshBuilder, canal: Canal): void {
  const { path, width, mouth } = canal;
  // An arm's towpaths run from the canal it leaves to its lock.
  const { from: first, to: last } = (canal as Partial<CanalArm>).wide ?? { from: 0, to: path.length - 1 };
  const tow = b('towpath');
  // Right of the way along at each point, mitred between its two lengths: (-dz, dx).
  const right = path.map((_, i) => {
    const a = path[Math.max(0, i - 1)]!;
    const c = path[Math.min(path.length - 1, i + 1)]!;
    const len = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    return { x: -(c.z - a.z) / len, z: (c.x - a.x) / len };
  });
  const at = (i: number, t: number, y: number): V3 => [path[i]!.x + right[i]!.x * t, y, path[i]!.z + right[i]!.z * t];
  // The water's let into the ground with the docks' (its walls with it): here, the towpaths down at the foot of the
  // walls, and their stone edges down into the water.
  const top = CANAL.level + CANAL.towpathAbove;
  const lo = CANAL.level - 1;
  for (let i = first; i < last; i++) {
    // Open on the right where an arm goes off.
    const open = mouth !== undefined && i >= mouth.from && i < mouth.to;
    for (const [from, to] of [
      [width / 2, width / 2 + CANAL.towpath],
      [-width / 2 - CANAL.towpath, -width / 2],
    ] as const) {
      if (open && from > 0) continue;
      tow.quad(at(i, to, top), at(i + 1, to, top), at(i + 1, from, top), at(i, from, top), [0, 0, 1, 1], 1);
    }
    for (const side of [-1, 1]) {
      if (open && side > 0) continue;
      const t = (side * width) / 2;
      const quad: [V3, V3, V3, V3] = [at(i, t, lo), at(i + 1, t, lo), at(i + 1, t, top), at(i, t, top)];
      // (Both faces: seen from the water, and from the far towpath.)
      tow.quad(...quad, [0, 0, 1, 1], 0.7);
      tow.quad(quad[1], quad[0], quad[3], quad[2], [0, 0, 1, 1], 0.7);
    }
  }
}
