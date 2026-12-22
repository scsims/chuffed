import * as THREE from 'three/webgpu';
import { CRAFT, chance, cruiseAt, mulberry32, pick, range, type Craft, type CraftKind, type Cruise, type Rng } from '../world';
import { Kit, M, type V3 } from './kit';
import { haloSprite } from './lighting';

/**
 * The fishing boats, yachts and sailing traders (`src/world/craft.ts`): each
 * a planked hull lofted to the lines of her kind, with her own paint, deck
 * and rig. They share a few materials, the paint being in the vertices, so a
 * whole fleet is a handful of meshes.
 *
 * In a craft's own frame: x along (stern −, bow +), y up from the keel,
 * starboard +z.
 */

// ---- Surfaces -----------------------------------------------------------------

const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')!;
function tiling(ctx: CanvasRenderingContext2D): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Rows of planks to a tile of their texture, and how long the tile is, m. */
const STRAKES = 8;
const PLANK = 5;

/** Planking in pale greys, for the paint to colour: each plank shaded under its lap or seam, with streaks and scuffs. */
function planking(lap: number, deep: number): THREE.CanvasTexture {
  const [w, h] = [512, 256];
  const g = canvas(w, h);
  const rng = mulberry32(0x5ea + lap * 100);
  const row = h / STRAKES;
  for (let k = 0; k < STRAKES; k++) {
    const butt = rng() * w;
    for (const [x, len] of [[0, butt], [butt, w - butt]] as const) {
      const v = Math.round(222 + rng() * 26);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, k * row, len, row);
    }
    const shade = g.createLinearGradient(0, k * row, 0, k * row + row * lap);
    shade.addColorStop(0, `rgba(20,16,12,${deep})`);
    shade.addColorStop(1, 'rgba(20,16,12,0)');
    g.fillStyle = shade;
    g.fillRect(0, k * row, w, row * lap);
    g.fillStyle = 'rgba(20,16,12,0.35)';
    g.fillRect(butt, k * row, 1.5, row);
  }
  for (let i = 0; i < 130; i++) {
    g.fillStyle = `rgba(60,48,34,${0.03 + rng() * 0.09})`;
    g.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 8 + rng() * 60);
  }
  return tiling(g);
}

/** Canvas: cloths a couple of feet wide, seamed, patched here and there, with rows of reef points. */
function cloth(): THREE.CanvasTexture {
  const g = canvas(256, 256);
  const rng = mulberry32(0xc107);
  for (let k = 0; k < 4; k++) {
    const v = Math.round(240 + rng() * 14);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(k * 64, 0, 64, 256);
    g.fillStyle = 'rgba(30,22,14,0.22)';
    g.fillRect(k * 64, 0, 2, 256);
  }
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(50,36,20,${0.008 + rng() * 0.022})`;
    g.beginPath();
    g.ellipse(rng() * 256, rng() * 256, 10 + rng() * 40, 10 + rng() * 50, 0, 0, Math.PI * 2);
    g.fill();
  }
  return tiling(g);
}

let shared: ReturnType<typeof surfaces> | null = null;
/** Made when they're first wanted: they draw their textures. */
const S = () => (shared ??= surfaces());
function surfaces() {
  const tinted = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
  return {
    carvel: tinted({ map: planking(0.14, 0.3), roughness: 0.55 }),
    clinker: tinted({ map: planking(0.45, 0.6), roughness: 0.6 }),
    paint: tinted({ roughness: 0.65 }),
    cloth: tinted({ map: cloth(), roughness: 0.95 }),
    numbers: new THREE.MeshStandardMaterial({ map: numbers.texture(), roughness: 0.7, alphaTest: 0.35 }),
  };
}

/** Every boat's number, painted into one texture. */
const numbers = {
  COLUMNS: 8,
  ROWS: 32,
  next: 0,
  map: null as THREE.CanvasTexture | null,
  texture(): THREE.CanvasTexture {
    if (!this.map) {
      this.map = new THREE.CanvasTexture(canvas(1024, 1024).canvas);
      this.map.colorSpace = THREE.SRGBColorSpace;
      this.map.anisotropy = 8;
    }
    return this.map;
  },
  /** Letters a number in: where it's to be found, as u0, v0, u1, v1. */
  paint(text: string, colour: string): [number, number, number, number] {
    const t = this.texture();
    const k = this.next++ % (this.COLUMNS * this.ROWS);
    const [w, h] = [1024 / this.COLUMNS, 1024 / this.ROWS];
    const [x, y] = [(k % this.COLUMNS) * w, Math.floor(k / this.COLUMNS) * h];
    const g = (t.image as HTMLCanvasElement).getContext('2d')!;
    g.clearRect(x, y, w, h);
    g.fillStyle = colour;
    g.font = `bold ${h - 4}px "Arial Narrow", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x + w / 2, y + h / 2 + 1, w - 6);
    t.needsUpdate = true;
    return [x / 1024, 1 - (y + h) / 1024, (x + w) / 1024, 1 - y / 1024];
  },
};

/** Colours a piece, for the shared paints. */
function tint(g: THREE.BufferGeometry, colour: number): THREE.BufferGeometry {
  const c = new THREE.Color(colour);
  const n = g.getAttribute('position').count;
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
}

// ---- Hulls --------------------------------------------------------------------

interface Lines {
  length: number;
  beam: number;
  depth: number;
  draught: number;
  /** How much higher the deck is at the bow and the stern than amidships. */
  sheer: readonly [bow: number, stern: number];
  bulwark: number;
  /** How far the stem leans out ahead and the sternpost astern, deck over waterline. */
  rake: readonly [stem: number, stern: number];
  /** The stem hollowed in a clipper's curve. */
  clipper?: boolean;
  /** How broad the stern's cut off, for its beam; 0, she's pointed at both ends. */
  transom: number;
  /** The stern overhangs the water, from this far along her. */
  counter?: number;
  /** How full her bows are: higher is bluffer. */
  bluff: number;
  strakes: number;
  clinker?: boolean;
}

/** What she's painted: below the water, along it, her sides, the plank below her rail, and the rail. */
interface Livery {
  bottom: number;
  line: number;
  side: number;
  strake: number;
  rail: number;
  deck: number;
  /** A broad white band along her, as ships have their painted ports on. */
  band?: boolean;
}

const WIDEST = 0.46;
/** The band the ports are painted on, down from the rail, m. */
const PORTS = { head: 0.5, foot: 1.25 };

/** Her surface: where a point is, `u` of the way along (0 the stern) and at a height, and the half-breadth there. */
class Hull {
  constructor(readonly lines: Lines) {}

  /** The deck's height. */
  deck(u: number): number {
    const { depth, sheer } = this.lines;
    return depth + (u > WIDEST ? sheer[0] * ((u - WIDEST) / (1 - WIDEST)) ** 2 : sheer[1] * (1 - u / WIDEST) ** 2);
  }
  top(u: number): number {
    return this.deck(u) + this.lines.bulwark;
  }
  /** The bottom of her there: the keel, cut away under the stem, and under a counter. */
  keel(u: number): number {
    const { draught, counter } = this.lines;
    const fore = Math.max(0, (u - 0.86) / 0.14) ** 2 * draught * 0.6;
    return counter && u < counter ? Math.max(fore, (draught + 0.12 * this.lines.depth) * Math.sin(((1 - u / counter) * Math.PI) / 2) ** 0.7) : fore;
  }
  x(u: number, y: number): number {
    const { length, draught, rake, clipper } = this.lines;
    const h = Math.max(-0.5, (y - draught) / (this.top(u) - draught));
    const fore = Math.max(0, (u - 0.78) / 0.22) ** 2;
    const aft = Math.max(0, 1 - u / 0.2) ** 2;
    return (u - 0.5) * length + fore * rake[0] * (clipper && h > 0 ? h * h : h) - aft * rake[1] * h;
  }
  half(u: number, y: number): number {
    const { beam, transom, bluff } = this.lines;
    const s = Math.max(0, 1 - u / WIDEST);
    const k = Math.max(0, (u - WIDEST) / (1 - WIDEST));
    const plan = u < WIDEST ? (transom > 0 ? 1 - (1 - transom) * s ** 2.3 : Math.sqrt(Math.max(0, 1 - s ** 3.2))) : 1 - k ** bluff;
    const keel = this.keel(u);
    const t = Math.max(0, Math.min(1, (y - keel) / (this.top(u) - keel)));
    // Round amidships, and finer towards the ends.
    const ends = Math.max(k, s) ** 2;
    const section = Math.sin((Math.min(1, t / (0.62 + 0.38 * ends)) * Math.PI) / 2) ** (0.55 + 0.75 * ends);
    return (beam / 2) * plan * section;
  }
  /** A place on her side: at the deck or so far up from it. */
  side(u: number, up: number, side: number, inboard = 0): V3 {
    const y = this.deck(u) + up;
    return [this.x(u, y), y, side * Math.max(0, this.half(u, y) - inboard)];
  }
}

type Point = [V3, number, number];
/** A strip of surface from rows of points. */
function loft(rows: Point[][]): THREE.BufferGeometry {
  const n = rows[0]!.length;
  const flat = rows.flat();
  const index: number[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(flat.flatMap(([p]) => p), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(flat.flatMap(([, u, v]) => [u, v]), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Turns a piece of her side to face out from her, so it isn't seen from aboard. */
function outward(g: THREE.BufferGeometry, side: number): THREE.BufferGeometry {
  const n = g.getAttribute('normal');
  if (n.getZ(0) * side >= 0) return g;
  const i = g.getIndex()!;
  for (let k = 0; k < i.count; k += 3) {
    const a = i.getX(k);
    i.setX(k, i.getX(k + 1));
    i.setX(k + 1, a);
  }
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  return g;
}

/** Builds one craft out of her parts. What swings across as she goes about goes into `rig`, which may be a kit of its own. */
class Yard {
  /** How far her booms are let out, to starboard. */
  readonly reach: number;

  constructor(
    readonly kit: Kit,
    readonly rig: Kit,
    readonly m: THREE.Matrix4,
    readonly craft: Craft,
  ) {
    this.reach = craft.sails === 'set' ? 0.42 : 0;
  }

  // ---- Pieces ----

  put(g: THREE.BufferGeometry, colour: number, kit = this.kit): void {
    kit.add(S().paint, tint(g, colour), this.m);
  }
  box(colour: number, at: V3, size: V3): void {
    this.put(new THREE.BoxGeometry(...size).translate(...at), colour);
  }
  post(colour: number, at: V3, radius: number, height: number, top = radius, segments = 9): void {
    this.put(new THREE.CylinderGeometry(top, radius, height, segments).translate(at[0], at[1] + height / 2, at[2]), colour);
  }
  /** A round spar from a to b, tapering towards b. */
  spar(colour: number, a: V3, b: V3, radius: number, tip = radius * 0.65, kit = this.kit): void {
    const [va, vb] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const d = vb.clone().sub(va);
    const g = new THREE.CylinderGeometry(tip, radius, d.length(), 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    this.put(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), colour, kit);
  }
  rope(a: V3, b: V3, thick = 0.035, kit = this.kit): void {
    this.spar(ROPE, a, b, thick / 2, thick / 2, kit);
  }
  glass(at: V3, size: V3): void {
    this.kit.box(M.glass, at, size, this.m);
  }
  heap(colour: number, at: V3, size: V3): void {
    this.put(new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(size[0] / 2, size[1], size[2] / 2).translate(...at), colour);
  }
  /** A man in a jersey, standing on the deck there. */
  hand(at: V3, colour: number): void {
    this.put(new THREE.CylinderGeometry(0.15, 0.13, 0.82, 7).translate(at[0], at[1] + 0.41, at[2]), 0x2a2c33);
    this.put(new THREE.CylinderGeometry(0.17, 0.21, 0.62, 8).translate(at[0], at[1] + 1.12, at[2]), colour);
    this.put(new THREE.SphereGeometry(0.12, 8, 6).translate(at[0], at[1] + 1.56, at[2]), 0xc49a7c);
    this.put(new THREE.CylinderGeometry(0.13, 0.14, 0.09, 8).translate(at[0], at[1] + 1.66, at[2]), 0x23252c);
  }

  // ---- The hull ----

  hull(lines: Lines, paint: Livery): Hull {
    const hull = new Hull(lines);
    const { kit, m } = this;
    const planks = lines.clinker ? S().clinker : S().carvel;
    const N = paint.band ? 72 : lines.length > 18 ? 30 : lines.length > 7 ? 22 : 14;
    const us = Array.from({ length: N + 1 }, (_, i) => i / N - 0.06 * Math.sin((2 * Math.PI * i) / N));
    const { draught } = lines;
    const boot = Math.min(0.16, lines.depth * 0.08);
    const band = Math.min(0.3, lines.depth * 0.16);
    /** The planks run with the sheer: their rows are counted from the keel to the rail. */
    const v = (u: number, y: number) => -((y - hull.keel(u)) / (hull.top(u) - hull.keel(u))) * (lines.strakes / STRAKES);
    const bands: Array<[number, (u: number) => number, (u: number) => number, number]> = [
      [paint.bottom, () => 0, () => draught, 5],
      [paint.line, () => draught, () => draught + boot, 1],
      ...(paint.band
        ? ([
            [paint.side, () => draught + boot, (u) => hull.top(u) - PORTS.foot, 3],
            [WHITE, (u) => hull.top(u) - PORTS.foot, (u) => hull.top(u) - PORTS.head, 2],
            [paint.side, (u) => hull.top(u) - PORTS.head, (u) => hull.top(u) - band, 1],
          ] as Array<[number, (u: number) => number, (u: number) => number, number]>)
        : ([[paint.side, () => draught + boot, (u) => hull.top(u) - band, 4]] as Array<[number, (u: number) => number, (u: number) => number, number]>)),
      [paint.strake, (u) => hull.top(u) - band, (u) => hull.top(u), 1],
    ];
    const at = (u: number, y: number, side: number): V3 => [hull.x(u, y), y, side * hull.half(u, y)];
    for (const [colour, lo, hi, rows] of bands) {
      const heights = (u: number) => Array.from({ length: rows + 1 }, (_, j) => Math.max(hull.keel(u), lo(u) + ((hi(u) - lo(u)) * j) / rows));
      for (const side of [-1, 1]) {
        kit.add(planks, tint(loft(us.map((u) => heights(u).map((y): Point => [at(u, y, side), (u * lines.length) / PLANK, v(u, y)]))), colour), m);
      }
      if (lines.transom > 0) kit.add(planks, tint(loft(heights(0).map((y) => [-1, 0, 1].map((z): Point => [at(0, y, z), (z * hull.half(0, y)) / PLANK, v(0, y)]))), colour), m);
    }
    // The deck; in an open boat, the boards in her bottom.
    const open = lines.bulwark === 0;
    const floor = (u: number) => (open ? Math.max(draught + 0.04, hull.keel(u) + 0.05) : hull.deck(u));
    const deck = us.filter((u) => !open || u < 0.97);
    const wide = lines.length * 0.5;
    kit.add(S().carvel, tint(loft(deck.map((u) => [-1, 0, 1].map((z): Point => {
      const y = floor(u);
      const p = at(u, y, z);
      return [p, p[0] / PLANK, (p[2] / wide) * (lines.length / 5)];
    }))), paint.deck), m);
    // The rail along the top of her sides, and across the stern.
    for (let i = 1; i < us.length; i++) {
      const [a, b] = [us[i - 1]!, us[i]!];
      const wale = lines.length > 18 ? 0.16 : 0.08;
      for (const side of [-1, 1]) {
        const [p, q] = [at(a, hull.top(a), side), at(b, hull.top(b), side)];
        const g = new THREE.BoxGeometry(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) + 0.02, wale * 0.6, wale);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize()));
        this.put(g.translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2), paint.rail);
      }
    }
    if (lines.transom > 0) {
      const w = hull.half(0, hull.top(0));
      this.box(paint.rail, [hull.x(0, hull.top(0)), hull.top(0), 0], [0.1, 0.07, 2 * w]);
    }
    // The stem itself, standing a little proud.
    const stem = (y: number): V3 => [hull.x(1, y) + 0.04, y, 0];
    for (let k = 0; k < 4; k++) {
      const y = (j: number) => Math.max(hull.keel(1), draught * 0.7) + ((hull.top(1) + 0.08 - Math.max(hull.keel(1), draught * 0.7)) * j) / 4;
      this.kit.add(S().paint, tint(bar(stem(y(k)), stem(y(k + 1)), Math.min(0.18, lines.length * 0.01)), paint.rail), m);
    }
    return hull;
  }

  /** Her number, on each bow. */
  number(hull: Hull, colour = '#ece6d6'): void {
    if (!this.craft.number) return;
    const [u0, v0, u1, v1] = numbers.paint(this.craft.number, colour);
    const L = hull.lines.length;
    const wide = Math.min(2.6, 0.13 * L);
    const high = wide * 0.27;
    const u = 0.85;
    const mid = hull.top(u) - Math.min(0.3, hull.lines.depth * 0.16) - high * 0.65;
    for (const side of [-1, 1]) {
      const rows = [0, 0.5, 1].map((k) => {
        const q = u + ((k - 0.5) * wide) / L;
        return [1, 0].map((j): Point => {
          const y = mid + (j - 0.5) * high + (hull.top(q) - hull.top(u));
          // (Read from outside: forward is to the right on the starboard side, to the left on the port.)
          const s = side > 0 ? k : 1 - k;
          return [[hull.x(q, y), y, side * (hull.half(q, y) + 0.025)], u0 + (u1 - u0) * s, v0 + (v1 - v0) * j];
        });
      });
      this.kit.add(S().numbers, outward(loft(rows), side), this.m);
    }
  }

  // ---- The rig ----

  /** A place so far abaft a mast at a height, on a boom let out to leeward. */
  private out(mast: number, d: number, y: number, let_ = this.reach): V3 {
    return [mast - d * Math.cos(let_), y, d * Math.sin(let_)];
  }

  /** Cloth between four corners (two of them may be one), filled by the wind. */
  sail(corners: [V3, V3, V3, V3], belly: number, colour: number, ahead = 0): void {
    const n = 6;
    const [a, b, c, d] = corners.map((p) => new THREE.Vector3(...p)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const width = a.distanceTo(b);
    const height = a.distanceTo(d);
    const [p, q] = [new THREE.Vector3(), new THREE.Vector3()];
    const rows = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j): Point => {
        const [s, t] = [i / n, j / n];
        p.lerpVectors(a, b, s).lerp(q.lerpVectors(d, c, s), t);
        const full = belly * Math.sin(Math.PI * s ** 0.8) * Math.sin(Math.PI * (0.12 + 0.88 * t)) ** 0.8;
        return [[p.x + ahead * full, p.y, p.z + (1 - ahead) * full], (s * width) / 2.4, (t * height) / 4];
      }),
    );
    this.rig.add(S().cloth, tint(loft(rows), colour), this.m);
  }
  /** A sail rolled or bundled up, from a to b. */
  bundle(a: V3, b: V3, radius: number, colour: number, kit = this.rig): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = new THREE.CylinderGeometry(radius, radius, len, 8, 8);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      // Lumpy, gathered in at every tie and at the ends.
      const t = p.getY(i) / len + 0.5;
      const k = 0.72 + 0.28 * Math.abs(Math.sin(t * 8 * Math.PI * 0.5)) - 0.45 * Math.max(0, Math.abs(t - 0.5) * 2 - 0.8) * 5 * 0.5;
      p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
      uv.setXY(i, uv.getX(i), (t * len) / 4);
    }
    g.computeVertexNormals();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    kit.add(S().cloth, tint(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), colour), this.m);
  }

  /** A mast with its shrouds down to the rail either side. */
  mast(hull: Hull, u: number, height: number, radius: number, colour = SPAR, shrouds = 2): { x: number; y: number; head: number } {
    const x = (u - 0.5) * hull.lines.length;
    const y = hull.lines.bulwark === 0 ? hull.lines.draught : hull.deck(u);
    this.spar(colour, [x, y, 0], [x, y + height, 0], radius, radius * 0.5);
    this.post(0xd8d2c2, [x, y + height, 0], radius * 0.6, 0.05);
    for (const side of [-1, 1]) {
      for (let k = 0; k < shrouds; k++) this.rope([x, y + height * 0.8, 0], hull.side(u - (0.35 + k * 0.9) / hull.lines.length, hull.lines.bulwark, side));
    }
    return { x, y, head: y + height };
  }

  /** A boom sail with a gaff: set, hoisted loose to dry, or stowed along its boom. */
  gaffSail(mast: { x: number; y: number }, o: { foot: number; boom: number; hoist: number; gaff: number; colour: number; topsail?: number }): void {
    const { foot, boom, hoist, gaff, colour } = o;
    const y = mast.y + foot;
    const { sails } = this.craft;
    const at = (d: number, up: number) => this.out(mast.x, d, y + up);
    this.spar(SPAR, at(0.15, 0), at(boom, 0.25), boom * 0.012 + 0.04, undefined, this.rig);
    if (sails === 'stowed') {
      this.bundle(at(0.3, 0.22), at(boom * 0.95, 0.44), 0.1 + boom * 0.024, colour);
      this.spar(SPAR, at(0.2, 0.3 + boom * 0.03), at(gaff, 0.55 + boom * 0.03), gaff * 0.01 + 0.04, undefined, this.rig);
      this.rope(at(boom * 0.95, 0.25), [mast.x, y + hoist * 1.25, 0], 0.03, this.rig);
      return;
    }
    const peak = (d: number) => hoist + d * 0.95;
    this.spar(SPAR, at(0.1, hoist), at(gaff * 0.74, peak(gaff * 0.74)), gaff * 0.01 + 0.04, undefined, this.rig);
    // Hung to dry, the tack and clew are triced up, and it only stirs.
    const up = sails === 'drying' ? hoist * 0.16 : 0.12;
    this.sail([at(0.2, up), at(boom * (sails === 'drying' ? 0.8 : 0.96), 0.3 + up), at(gaff * 0.72, peak(gaff * 0.72) - 0.12), at(0.2, hoist - 0.1)], sails === 'drying' ? 0.18 : boom * 0.1, colour);
    if (o.topsail && sails === 'set') this.sail([at(0.15, hoist + 0.3), at(gaff * 0.7, peak(gaff * 0.7) + 0.25), at(0.25, o.topsail), at(0.15, o.topsail - 0.2)], gaff * 0.06, colour);
    this.rope([mast.x, y + hoist * 1.35, 0], at(gaff * 0.6, peak(gaff * 0.6)), 0.03, this.rig);
  }

  /** A working boat's lug: four-sided, hung from a yard that crosses the mast, with no boom. Stowed, yard and sail lie along the deck. */
  lugSail(mast: { x: number; y: number }, o: { foot: number; width: number; hoist: number; colour: number }): void {
    const { foot, width, hoist, colour } = o;
    const { sails } = this.craft;
    if (sails === 'stowed') {
      const side = this.craft.seed % 2 ? 0.45 : -0.45;
      const [a, b]: [V3, V3] = [[mast.x + width * 0.3, mast.y + 0.75, side], [mast.x - width * 0.75, mast.y + 0.95, side]];
      this.spar(SPAR, a, b, 0.07, 0.05);
      this.bundle([a[0] - 0.2, a[1] + 0.12, side], [b[0] + 0.2, b[1] + 0.12, side], 0.1 + width * 0.022, colour, this.kit);
      return;
    }
    const y = mast.y + foot;
    const set = sails === 'set';
    const at = (d: number, up: number, off = 0.1): V3 => {
      const [x, h, z] = this.out(mast.x, d, y + up);
      return [x, h, z + off];
    };
    const [fore, aft]: [V3, V3] = [at(-width * 0.2, hoist * 0.86), at(width * 0.72, hoist * 1.2)];
    this.spar(SPAR, fore, aft, 0.07, 0.05, this.rig);
    const lift = set ? 0 : hoist * 0.2;
    this.sail([at(-width * 0.22, lift * 0.6), at(width * (set ? 0.82 : 0.6), 0.25 + lift), aft, fore], set ? width * 0.11 : 0.2, colour);
    if (set) this.rope(at(width * 0.82, 0.25), [mast.x - width * 1.1, mast.y + 0.4, 0], 0.03, this.rig);
  }

  /** A headsail on a stay: between its tack, its head, and its clew let out to leeward. */
  jib(tack: V3, head: V3, clew: [number, number], colour: number): void {
    if (this.craft.sails === 'set') {
      const z = Math.abs(tack[0] - clew[0]) * 0.24;
      this.sail([tack, [clew[0], clew[1], z], head, head], Math.abs(tack[0] - clew[0]) * 0.12, colour);
    } else if (this.craft.sails === 'stowed') {
      // Dropped, and tied down along the foot of its stay.
      const t = 0.2;
      this.bundle([tack[0], tack[1] + 0.12, 0], [tack[0] + (clew[0] - tack[0]) * 0.8, tack[1] + (head[1] - tack[1]) * t * 0.25 + 0.12, 0], 0.12, colour, this.kit);
    }
  }

  /** Square sails on one mast, the lowest first: how high each yard is, and how long. */
  squares(x: number, yards: Array<{ y: number; width: number }>, foot: number, colour: number, brace = 0.5): void {
    const b = this.craft.sails === 'set' ? brace : 0.06;
    const end = (w: number, y: number, side: number, ahead = 0): V3 => [x + 0.35 + ahead + (side * w * Math.sin(b)) / 2, y, (-side * w * Math.cos(b)) / 2];
    yards.forEach(({ y, width }, i) => {
      for (const side of [-1, 1]) this.spar(SPAR, [x + 0.35, y, 0], end(width, y, side), 0.06 + width * 0.009, 0.06, this.rig);
      for (const side of [-1, 1]) this.rope(end(width, y, side), [x, y + width * 0.28, 0], 0.03, this.rig);
      if (this.craft.sails !== 'set') return this.bundle(end(width * 0.92, y + 0.12, -1), end(width * 0.92, y + 0.12, 1), 0.1 + width * 0.013, colour);
      const below = i === 0 ? { y: foot, width: width * 1.02 } : yards[i - 1]!;
      const drop = y - below.y;
      this.sail([end(below.width * 0.9, below.y + drop * 0.04, -1), end(below.width * 0.9, below.y + drop * 0.04, 1), end(width * 0.92, y - 0.12, 1), end(width * 0.92, y - 0.12, -1)], drop * 0.2, colour, 1);
    });
  }

  /** Her riding light, and where it is. */
  light(at: V3): void {
    this.kit.box(M.lantern, at, [0.16, 0.26, 0.16], this.m);
    const p = new THREE.Vector3(...at).applyMatrix4(this.m);
    this.kit.lamps.push({ x: p.x, y: p.y, z: p.z, ground: 0, pool: 0, halo: 1.1 });
  }
}

/** A square bar from a to b. */
function bar(a: V3, b: V3, thick: number): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.BoxGeometry(thick, d.length() + thick * 0.4, thick);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

// ---- Paints -------------------------------------------------------------------

const ROPE = 0x4c4335;
const SPAR = 0xa27a48;
const VARNISH = 0x7d4a24;
const TEAK = 0x9a7a52;
const DECK = 0x9c8a6c;
const BLACK = 0x1d1d1e;
const CREAM = 0xe6dcc0;
const WHITE = 0xeeebe2;
const RED = 0x7a2a1c;
const GREEN = 0x2f5a3c;
/** Sails dressed with oak bark and ochre, some newer done than others; a few with tar. */
const TAN = [0x9a4a28, 0x84402a, 0xa9592f, 0x6e3626, 0x8f5530, 0x4a3024];
const JERSEYS = [0x27304a, 0x3a3f46, 0x5a4632, 0x7a7468];
const SIDES = [0x1d1d1e, 0x1d1d1e, 0x24466b, 0x2f5a3c, 0xe9e4d6, 0x6f93a8, 0x7c3326, 0x3a3d40];
const STRAKE = [0xe9e4d6, 0xd9b64a, 0x6f93a8, 0xe9e4d6, 0xb5452f, 0x2f5a3c];

/** The lines a kind's built to, at her length. */
function linesOf(c: Craft, o: Partial<Lines> & Pick<Lines, 'transom' | 'bluff' | 'strakes'>): Lines {
  const s = CRAFT[c.kind];
  // (Her depth follows her length, between the least and the greatest of her kind.)
  const k = c.length / ((s.length[0] + s.length[1]) / 2);
  return { length: c.length, beam: c.length * s.beam, depth: s.depth * k, draught: s.draught * k, sheer: [0.8, 0.35], bulwark: 0.4, rake: [0.2, 0], ...o };
}

const BUILD: Record<CraftKind, (y: Yard, rng: Rng) => void> = { drifter, smack, lugger, motor, coble, punt, cutter: yacht, yawl: yacht, schooner: trader, barquentine: trader };

/** How deep a craft sits: the height of her keel under the water is this less. */
export const draughtOf = (c: Craft): number => linesOf(c, { transom: 0, bluff: 2, strakes: 1 }).draught;

/** Builds a craft where `m` puts her, her keel at its origin. `rig` takes what swings from side to side as she goes about. */
export function buildCraft(kit: Kit, m: THREE.Matrix4, c: Craft, rig: Kit = kit): void {
  BUILD[c.kind](new Yard(kit, rig, m, c), mulberry32(c.seed));
}

/** A craft lying afloat, in the world. */
export function moorCraft(kit: Kit, c: Craft, waterLevel: number): void {
  const heel = ((c.seed % 100) / 100 - 0.5) * 0.02;
  buildCraft(kit, new THREE.Matrix4().makeTranslation(c.x, waterLevel - draughtOf(c), c.z).multiply(new THREE.Matrix4().makeRotationY(-c.heading)).multiply(new THREE.Matrix4().makeRotationX(heel)), c);
}

// ---- The fishing boats --------------------------------------------------------

/** A steam drifter: a straight stem and a round counter, a tall thin funnel, the wheelhouse before it, and a mizzen to keep her head to wind. */
function drifter(y: Yard, rng: Rng): void {
  const side = pick(rng, [BLACK, BLACK, BLACK, 0x23303c, 0x2c3a30]);
  const h = y.hull(linesOf(y.craft, { transom: 0.3, counter: 0.14, bluff: 3.2, strakes: 26, sheer: [1.5, 0.5], bulwark: 0.75, rake: [0.25, 0.9] }), { bottom: RED, line: WHITE, side, strake: side, rail: pick(rng, [0xd9c79a, 0xe9e4d6, VARNISH]), deck: DECK });
  y.number(h);
  const L = y.craft.length;
  const B = h.lines.beam;
  const X = (u: number) => (u - 0.5) * L;
  const D = (u: number) => h.deck(u);
  const house = pick(rng, [VARNISH, 0xb98a52, CREAM]);
  // The casing over boiler and engine, the galley at its after end, and the wheelhouse at the fore.
  y.box(CREAM, [X(0.33), D(0.33) + 0.85, 0], [L * 0.24, 1.7, B * 0.46]);
  y.box(0x5a4634, [X(0.33), D(0.33) + 1.74, 0], [L * 0.25, 0.1, B * 0.52]);
  for (const x of [0.25, 0.31, 0.37]) for (const s of [-1, 1]) y.glass([X(x), D(0.33) + 1.15, s * (B * 0.23 + 0.01)], [0.36, 0.36, 0.03]);
  const wx = X(0.48);
  y.box(house, [wx, D(0.48) + 1.55, 0], [2.1, 3.1, 2.2]);
  for (const s of [-1, 1]) y.glass([wx, D(0.48) + 2.45, s * 1.11], [1.5, 0.7, 0.03]);
  y.glass([wx + 1.06, D(0.48) + 2.45, 0], [0.03, 0.7, 1.8]);
  y.box(0x5a4634, [wx, D(0.48) + 3.15, 0], [2.5, 0.1, 2.6]);
  // Her funnel, in her owner's colours.
  const [body, band] = pick(rng, [[BLACK, 0xb5452f], [BLACK, WHITE], [0xc9a66b, BLACK], [0xa8321f, WHITE], [BLACK, BLACK], [0x3d5a78, WHITE]] as const);
  const [fx, fy] = [X(0.4), D(0.4) + 1.7];
  y.post(body, [fx, fy, 0], 0.46, 3.9, 0.44, 14);
  y.post(band, [fx, fy + 2.3, 0], 0.47, 0.6, 0.465, 14);
  y.post(BLACK, [fx, fy + 3.4, 0], 0.47, 0.55, 0.46, 14);
  y.post(0xb08a44, [fx + 0.6, fy, 0], 0.06, 3.6);
  for (const s of [-1, 1]) y.rope([fx, fy + 3.3, s * 0.4], [fx - 1.5, D(0.33) + 1.75, s * B * 0.2], 0.03);
  y.post(0x9a2d1f, [X(0.26), D(0.26) + 1.75, 0.6], 0.16, 0.8, 0.24);
  // The foremast: up, or let down on its crutch, as they lie in port. And the mizzen, its sail set.
  const down = y.craft.sails !== 'set' && chance(rng, 0.45);
  const m0 = X(0.76);
  if (down) {
    y.spar(SPAR, [m0, D(0.76) + 0.3, 0], [wx + 0.6, D(0.5) + 3.5, 0], 0.15);
    y.rope([h.x(1, h.top(1)), h.top(1), 0], [wx + 0.6, D(0.5) + 3.5, 0]);
  } else {
    const mast = y.mast(h, 0.76, range(rng, 8.5, 10), 0.16);
    y.rope([mast.x, mast.head - 0.4, 0], [h.x(1, h.top(1)), h.top(1), 0]);
    y.spar(SPAR, [mast.x - 0.2, mast.y + 1.2, 0], [mast.x - 4.2, mast.y + 5.2, 0.6], 0.09);
    y.rope([mast.x - 4.2, mast.y + 5.2, 0.6], [mast.x, mast.head - 0.6, 0]);
    y.light([mast.x + 0.25, mast.head - 1.8, 0]);
  }
  const mizzen = y.mast(h, 0.13, range(rng, 7.5, 8.5), 0.13);
  const tan = pick(rng, TAN);
  if (chance(rng, 0.75)) {
    const drawn = new Yard(y.kit, y.kit, y.m, { ...y.craft, sails: 'drying' });
    drawn.gaffSail(mizzen, { foot: 1.6, boom: 3.4, hoist: 4, gaff: 2.6, colour: tan });
  } else y.bundle([mizzen.x - 0.2, mizzen.y + 1.6, 0], [mizzen.x - 0.25, mizzen.y + 6, 0], 0.2, tan, y.kit);
  // The capstan, the fish hold's hatch, the warp, the nets in a heap with their floats, and baskets.
  y.post(0x8a3324, [X(0.83), D(0.83), 0], 0.34, 1.05, 0.26, 10);
  y.box(0x6b5238, [X(0.62), D(0.62) + 0.25, 0], [2.6, 0.5, B * 0.36]);
  y.box(0x3c4036, [X(0.62), D(0.62) + 0.53, 0], [2.7, 0.07, B * 0.38]);
  y.heap(0x4a4636, [X(0.69), D(0.69), B * 0.22], [3, 0.7, 1.5]);
  for (let k = 0; k < 7; k++) y.put(new THREE.SphereGeometry(0.2, 7, 5).translate(X(0.655 + k * 0.011), D(0.69) + 0.5 + rng() * 0.25, B * 0.2 + rng() * 0.5), pick(rng, [0xd8c9a0, 0xb5452f, 0xd8c9a0]));
  for (let k = 0; k < 4; k++) y.post(0xa98d5e, [X(0.56) + k * 0.5, D(0.56), -B * 0.3], 0.24, 0.34, 0.28, 8);
  // Her small boat on the casing.
  tender(y, [X(0.29), D(0.33) + 1.85, -0.2], 3.4, WHITE);
  if (y.craft.sails === 'set') y.hand([X(0.7), D(0.7), 0.4], pick(rng, JERSEYS));
}

/** A little boat carried on deck. */
function tender(y: Yard, at: V3, length: number, colour: number): void {
  const shell = (s: number) => new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale((length / 2) * s, 0.5 * s, 0.62 * s);
  y.put(shell(1).translate(at[0], at[1] + 0.5, at[2]), colour);
  y.put(shell(0.92).translate(at[0], at[1] + 0.54, at[2]), 0xb59a72);
  for (const x of [-0.45, 0.15, 0.6]) y.box(TEAK, [at[0] + (x * length) / 2, at[1] + 0.42, at[2]], [0.18, 0.04, 1]);
}

/** A sailing trawler, ketch rigged: a plumb stem with a long bowsprit, bulwarks, and the beam of her trawl along her side. */
function smack(y: Yard, rng: Rng): void {
  const side = pick(rng, [BLACK, BLACK, 0x23303c, 0x2f4a3a]);
  const h = y.hull(linesOf(y.craft, { transom: 0.42, counter: 0.16, bluff: 2.7, strakes: 24, sheer: [1.2, 0.4], bulwark: 0.7, rake: [0.1, 1] }), { bottom: RED, line: WHITE, side, strake: pick(rng, [side, 0xd9b64a, WHITE]), rail: pick(rng, [WHITE, VARNISH]), deck: DECK });
  y.number(h);
  const L = y.craft.length;
  const X = (u: number) => (u - 0.5) * L;
  const tan = pick(rng, TAN);
  const nose: V3 = [h.x(1, h.top(1)), h.top(1) + 0.1, 0];
  const run = L * 0.24;
  const tip: V3 = [nose[0] + run, nose[1] + 0.9, 0];
  y.spar(SPAR, [nose[0] - 2.4, nose[1] - 0.25, 0], tip, 0.16, 0.09);
  const main = y.mast(h, 0.62, L * 0.62, 0.2);
  const mizzen = y.mast(h, 0.19, L * 0.46, 0.15);
  // Her topmast, fidded before the mainmast's head.
  y.spar(SPAR, [main.x + 0.2, main.head - 1.2, 0], [main.x + 0.2, main.head + L * 0.17, 0], 0.1, 0.05);
  y.rope([main.x, main.head - 0.5, 0], nose);
  y.rope([main.x + 0.2, main.head + L * 0.15, 0], tip);
  y.rope(tip, [h.x(1, h.lines.draught + 0.4), h.lines.draught + 0.4, 0]);
  y.gaffSail(main, { foot: 1.5, boom: L * 0.4, hoist: L * 0.36, gaff: L * 0.27, colour: tan, topsail: L * 0.68 });
  y.gaffSail(mizzen, { foot: 1.5, boom: L * 0.24, hoist: L * 0.25, gaff: L * 0.17, colour: tan });
  y.jib([nose[0] - 0.2, nose[1] + 0.2, 0], [main.x + 0.2, main.head - 1.6, 0], [main.x - 0.6, main.y + 1.5], tan);
  y.jib([tip[0] - 0.4, tip[1] + 0.1, 0], [main.x + 0.4, main.head - 0.4, 0], [main.x + 2.2, main.y + 2], tan);
  // The trawl beam lashed along her port side, its iron heads at either end and the net over it.
  const beam: [V3, V3] = [h.side(0.14, 1.15, -1, -0.15), h.side(0.6, 1.0, -1, -0.15)];
  y.spar(0x6e5638, ...beam, 0.17, 0.15);
  for (const p of beam) y.put(new THREE.TorusGeometry(0.55, 0.06, 5, 12).translate(p[0], p[1] - 0.1, p[2]), 0x2c2e30);
  y.bundle([beam[0][0] + 1, beam[0][1] - 0.25, beam[0][2] + 0.1], [beam[1][0] - 1, beam[1][1] - 0.25, beam[1][2] + 0.1], 0.24, 0x4a4636, y.kit);
  deckWork(y, h, rng, [0.48, 0.34]);
  y.post(0x8a3324, [X(0.53), h.deck(0.53), 0], 0.3, 0.95, 0.24, 10);
  tender(y, [X(0.45), h.deck(0.45) + 0.05, h.lines.beam * 0.27], 3.6, WHITE);
  y.light([main.x + 0.3, main.y + 3.2, 0.3]);
  if (y.craft.sails === 'set') for (const u of [0.1, 0.42]) y.hand([X(u), h.deck(u), 0.5], pick(rng, JERSEYS));
  // A great tiller.
  y.spar(VARNISH, [X(0.05), h.deck(0.05) + 0.75, 0], [X(0.14), h.deck(0.1) + 0.95, 0], 0.07);
}

/** Hatches, a companionway, a pump and what's left lying about. */
function deckWork(y: Yard, h: Hull, rng: Rng, hatches: number[]): void {
  const L = h.lines.length;
  const B = h.lines.beam;
  const X = (u: number) => (u - 0.5) * L;
  hatches.forEach((u, i) => {
    const l = L * (i === 0 ? 0.085 : 0.06);
    y.box(0x6b5238, [X(u), h.deck(u) + 0.2, 0], [l, 0.4, B * 0.3]);
    y.box(i === 0 ? 0x3c4036 : VARNISH, [X(u), h.deck(u) + 0.43, 0], [l + 0.08, 0.07, B * 0.32]);
  });
  const c = 0.26;
  y.box(VARNISH, [X(c), h.deck(c) + 0.45, 0], [L * 0.05, 0.9, B * 0.2]);
  y.box(TEAK, [X(c), h.deck(c) + 0.93, 0], [L * 0.055, 0.07, B * 0.23]);
  for (let k = 0; k < 3; k++) y.post(0xa98d5e, [X(0.4) + k * 0.45, h.deck(0.4), -B * 0.28], 0.2, 0.3, 0.24, 8);
  y.put(new THREE.TorusGeometry(0.3, 0.08, 5, 12).rotateX(Math.PI / 2).translate(X(0.8), h.deck(0.8) + 0.08, B * 0.12), 0x8d7b58);
  y.heap(0x4a4636, [X(0.7), h.deck(0.7), (chance(rng, 0.5) ? 1 : -1) * B * 0.22], [L * 0.09, 0.4, B * 0.22]);
}

/** A sailing lugger, sharp at both ends or cut off square, with two masts and a little outrigger; many with a motor in her, and the wheelhouse that came with it. */
function lugger(y: Yard, rng: Rng): void {
  const side = pick(rng, SIDES);
  const sharp = chance(rng, 0.55);
  const h = y.hull(linesOf(y.craft, { transom: sharp ? 0 : 0.6, bluff: 2.5, strakes: 18, sheer: [0.85, 0.4], bulwark: 0.4, rake: [0.12, sharp ? 0.9 : 0.35] }), { bottom: RED, line: WHITE, side, strake: pick(rng, STRAKE), rail: pick(rng, [VARNISH, WHITE, BLACK]), deck: DECK });
  y.number(h, side === 0xe9e4d6 || side === 0x6f93a8 ? '#1b1b1c' : undefined);
  const L = y.craft.length;
  const X = (u: number) => (u - 0.5) * L;
  const tan = pick(rng, TAN);
  const motor = chance(rng, 0.45) && y.craft.sails !== 'set';
  const fore = y.mast(h, 0.78, L * (motor ? 0.46 : 0.66), 0.12, SPAR, 1);
  const aft = y.mast(h, 0.17, L * (motor ? 0.38 : 0.5), 0.1, SPAR, 1);
  if (!motor) y.lugSail(fore, { foot: 0.9, width: L * 0.5, hoist: L * 0.5, colour: tan });
  else y.rope([fore.x, fore.head - 0.3, 0], [h.x(1, h.top(1)), h.top(1), 0]);
  y.lugSail(aft, { foot: 1, width: L * 0.28, hoist: L * 0.34, colour: tan });
  // The outrigger the mizzen's sheeted to.
  y.spar(SPAR, [X(0.1), h.deck(0.05) + 0.45, 0.2], [X(0) - L * 0.16, h.deck(0) + 0.85, 0.2], 0.07);
  deckWork(y, h, rng, [0.55, 0.42]);
  if (motor) wheelhouse(y, h, 0.27, rng);
  y.light([fore.x + 0.2, fore.y + 2.6, 0]);
  if (y.craft.sails === 'set') for (const u of [0.09, 0.36]) y.hand([X(u), h.deck(u), 0.3], pick(rng, JERSEYS));
}

/** A small wheelhouse, with the engine's exhaust pipe up the back of it. */
function wheelhouse(y: Yard, h: Hull, u: number, rng: Rng): void {
  const x = (u - 0.5) * h.lines.length;
  const d = h.deck(u);
  const colour = pick(rng, [VARNISH, CREAM, WHITE, 0x6f93a8, GREEN]);
  const w = h.lines.beam * 0.4;
  y.box(colour, [x, d + 1.05, 0], [1.4, 2.1, w]);
  for (const s of [-1, 1]) y.glass([x, d + 1.6, s * (w / 2 + 0.01)], [0.95, 0.55, 0.03]);
  for (const z of [-0.26, 0.26]) y.glass([x + 0.71, d + 1.6, z * w], [0.03, 0.55, w * 0.42]);
  y.box(0x4a3a2c, [x, d + 2.14, 0], [1.7, 0.08, w + 0.3]);
  y.post(0x2c2e30, [x - 0.85, d, w * 0.3], 0.07, 2.9);
  y.box(0x6b5238, [x - 1.7, d + 0.35, 0], [1.6, 0.7, w * 0.9]);
}

/** A new motor boat: bright paint, a wheelhouse, a steadying sail on the mizzen, and a hauler for her lines. */
function motor(y: Yard, rng: Rng): void {
  const side = pick(rng, [0xe9e4d6, 0x6f93a8, 0x24466b, 0x2f5a3c, 0xe9e4d6, 0x9fb7a4]);
  const sharp = chance(rng, 0.35);
  const h = y.hull(linesOf(y.craft, { transom: sharp ? 0 : 0.72, bluff: 2.9, strakes: 16, sheer: [0.95, 0.25], bulwark: 0.42, rake: [0.45, 0.25], clinker: chance(rng, 0.4) }), { bottom: pick(rng, [RED, GREEN]), line: WHITE, side, strake: pick(rng, STRAKE), rail: VARNISH, deck: DECK });
  y.number(h, side === 0x24466b || side === 0x2f5a3c ? undefined : '#1b1b1c');
  const L = y.craft.length;
  const X = (u: number) => (u - 0.5) * L;
  const forward = chance(rng, 0.35);
  wheelhouse(y, h, forward ? 0.68 : 0.3, rng);
  const mast = y.mast(h, forward ? 0.5 : 0.76, L * 0.42, 0.09, SPAR, 1);
  y.rope([mast.x, mast.head - 0.2, 0], [h.x(1, h.top(1)), h.top(1), 0]);
  const mizzen = y.mast(h, 0.1, L * 0.36, 0.08, SPAR, 0);
  const sail = new Yard(y.kit, y.kit, y.m, { ...y.craft, sails: y.craft.sails === 'stowed' ? 'stowed' : 'drying' });
  sail.gaffSail(mizzen, { foot: 1, boom: L * 0.19, hoist: L * 0.2, gaff: L * 0.1, colour: pick(rng, TAN) });
  y.box(0x6b5238, [X(0.52), h.deck(0.52) + 0.2, 0], [L * 0.1, 0.4, h.lines.beam * 0.36]);
  // The hauler, the pots, and coils of line.
  y.post(0x5f7f86, [X(0.6), h.deck(0.6), h.lines.beam * 0.36], 0.1, 0.9, 0.1);
  y.put(new THREE.CylinderGeometry(0.26, 0.26, 0.12, 12).rotateX(Math.PI / 2).translate(X(0.6), h.deck(0.6) + 0.95, h.lines.beam * 0.38), 0x6d6a64);
  for (let k = intPots(rng); k > 0; k--) y.put(new THREE.SphereGeometry(0.28, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(X(0.4) + (k % 3) * 0.6, h.deck(0.4) + (k > 3 ? 0.28 : 0), -h.lines.beam * 0.3), 0x8d7448);
  y.light([mast.x + 0.15, mast.head - 0.5, 0]);
  if (y.craft.sails === 'set') y.hand([X(0.16), h.deck(0.16), -0.4], pick(rng, JERSEYS));
}
const intPots = (rng: Rng) => Math.floor(rng() * 7);

/** An open coble: clinker built, high and sharp in the bow, broad and flat aft, banded in bright paint; a mast and a lug if she's sailed, or her oars. */
function coble(y: Yard, rng: Rng): void {
  const side = pick(rng, [0x24466b, 0xe9e4d6, 0x6f93a8, 0x2f5a3c, 0x7c3326, 0xd9b64a]);
  const h = y.hull(linesOf(y.craft, { transom: 0.66, bluff: 2.3, strakes: 9, sheer: [0.75, 0.12], bulwark: 0, rake: [0.75, 0.6], clinker: true }), { bottom: pick(rng, [RED, 0x3b3f42]), line: WHITE, side, strake: pick(rng, STRAKE), rail: pick(rng, [VARNISH, WHITE, 0xb5452f]), deck: 0x8d7d66 });
  y.number(h, side === 0xe9e4d6 || side === 0x6f93a8 || side === 0xd9b64a ? '#1b1b1c' : undefined);
  openBoat(y, h, rng, 4);
  const L = y.craft.length;
  const tan = pick(rng, TAN);
  if (y.craft.sails === 'set' || chance(rng, 0.45)) {
    const mast = y.mast(h, 0.64, L * 0.58, 0.08, SPAR, 1);
    if (y.craft.sails === 'set') y.lugSail(mast, { foot: 0.8, width: L * 0.5, hoist: L * 0.42, colour: tan });
    else y.bundle([mast.x - 0.2, h.deck(0.5) + 0.05, 0.3], [mast.x - L * 0.45, h.deck(0.3) + 0.05, 0.3], 0.14, tan, y.kit);
  } else {
    // The mast lying along the thwarts, or an engine under its box.
    y.spar(SPAR, [L * 0.28, h.deck(0.8) - 0.02, -0.3], [-L * 0.42, h.deck(0.1) + 0.1, -0.3], 0.07);
    if (chance(rng, 0.5)) y.box(0x6f93a8, [-L * 0.06, h.lines.depth * 0.75, 0], [1.1, 0.7, 0.8]);
  }
  for (let k = intPots(rng); k > 0; k--) y.put(new THREE.SphereGeometry(0.28, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(-L * 0.3 + (k % 3) * 0.5, h.lines.draught + 0.06 + (k > 3 ? 0.28 : 0), (k % 2) * 0.5 - 0.25), 0x8d7448);
  if (y.craft.sails === 'set') for (const u of [0.1, 0.45]) y.hand([(u - 0.5) * L, h.lines.draught + 0.05, 0.25], pick(rng, JERSEYS));
}

/** Thwarts, frames, rowlocks, and the oars laid along. */
function openBoat(y: Yard, h: Hull, rng: Rng, thwarts: number): void {
  const L = h.lines.length;
  for (let k = 0; k < thwarts; k++) {
    const u = 0.2 + (0.55 * k) / (thwarts - 1);
    const at = h.deck(u) - h.lines.depth * 0.22;
    y.box(0xa8875a, [(u - 0.5) * L, at, 0], [0.24, 0.05, 2 * h.half(u, at) - 0.04]);
    if (k > 0) for (const s of [-1, 1]) {
      const p = h.side(u - 0.35 / L, 0, s);
      y.box(0x2c2e30, [p[0], p[1] + 0.06, p[2]], [0.06, 0.12, 0.05]);
    }
  }
  const oar = Math.min(4.2, L * 0.62);
  for (const s of [-1, 1]) {
    const x = -L * 0.3 + rng() * 0.3;
    const [a, b]: [V3, V3] = [[x, h.deck(0.2) - 0.06, s * h.lines.beam * 0.17], [x + oar, h.deck(0.7) + 0.02, s * h.lines.beam * 0.1]];
    y.spar(0xb8945e, a, b, 0.035, 0.028);
    y.box(0xb8945e, [a[0] + 0.35, a[1] + 0.02, a[2]], [0.75, 0.025, 0.14]);
  }
}

/** A punt or a dinghy: a couple of thwarts and a pair of oars. */
function punt(y: Yard, rng: Rng): void {
  const side = pick(rng, [WHITE, 0x3f6f9a, 0x4e8a66, 0xc8493f, VARNISH, 0xe2c25a, 0x3a3d40]);
  const h = y.hull(linesOf(y.craft, { transom: 0.68, bluff: 2.2, strakes: 8, sheer: [0.22, 0.08], bulwark: 0, rake: [0.2, 0.12], clinker: true }), { bottom: pick(rng, [RED, 0x3b3f42, GREEN]), line: side, side, strake: pick(rng, [...STRAKE, side]), rail: VARNISH, deck: 0xa08a68 });
  openBoat(y, h, rng, 3);
}

/** Hauls a rowing boat or a coble up on the sand, leaning on her bilge. */
export function beachCraft(kit: Kit, c: Craft, ground: number): void {
  const lean = (c.seed % 2 ? 1 : -1) * 0.2;
  buildCraft(kit, new THREE.Matrix4().makeTranslation(c.x, ground - 0.06, c.z).multiply(new THREE.Matrix4().makeRotationY(-c.heading)).multiply(new THREE.Matrix4().makeRotationX(lean)), c);
}

// ---- The yachts and the traders -----------------------------------------------

/** A gentleman's yacht, gaff rigged: long in the ends, a varnished coachroof with brass-ringed ports, a bowsprit and white sails; a yawl has a little mizzen right aft. */
function yacht(y: Yard, rng: Rng): void {
  const side = pick(rng, [WHITE, WHITE, WHITE, 0x1f2a3a, BLACK, 0x23452f]);
  const gold = side === WHITE ? pick(rng, [VARNISH, 0x24466b, WHITE]) : 0xd9b64a;
  const h = y.hull(linesOf(y.craft, { transom: 0.36, counter: 0.26, bluff: 2, strakes: 22, sheer: [0.65, 0.2], bulwark: 0.14, rake: [1.3, 1.5] }), { bottom: pick(rng, [0x7a2a1c, GREEN, 0x8a4a2c]), line: side === WHITE ? 0x24466b : WHITE, side, strake: gold, rail: VARNISH, deck: 0xc2ac84 });
  const L = y.craft.length;
  const X = (u: number) => (u - 0.5) * L;
  const big = y.craft.kind === 'yawl';
  const cloth = pick(rng, [0xfffdf6, 0xfffdf6, 0xf6eedb, 0x9a4a28]);
  const nose: V3 = [h.x(1, h.top(1)), h.top(1) + 0.06, 0];
  const tip: V3 = [nose[0] + L * 0.17, nose[1] + 0.3, 0];
  y.spar(SPAR, [nose[0] - 1.2, nose[1], 0], tip, 0.09, 0.06);
  const mast = y.mast(h, big ? 0.63 : 0.6, L * 0.95, 0.06 + L * 0.005);
  y.rope([mast.x, mast.head - 0.3, 0], tip);
  y.rope([mast.x, mast.y + L * 0.68, 0], nose);
  y.rope(tip, [h.x(1, h.lines.draught + 0.25), h.lines.draught + 0.25, 0]);
  y.gaffSail(mast, { foot: 0.95, boom: L * (big ? 0.42 : 0.56), hoist: L * 0.5, gaff: L * 0.36, colour: cloth, topsail: L * 0.9 });
  y.jib([nose[0] - 0.1, nose[1] + 0.15, 0], [mast.x + 0.15, mast.y + L * 0.62, 0], [mast.x - 0.1, mast.y + 0.9], cloth);
  y.jib([tip[0] - 0.2, tip[1] + 0.1, 0], [mast.x + 0.2, mast.y + L * 0.82, 0], [mast.x + L * 0.14, mast.y + 1.1], cloth);
  if (big) y.gaffSail(y.mast(h, 0.07, L * 0.45, 0.07, SPAR, 1), { foot: 0.9, boom: L * 0.2, hoist: L * 0.24, gaff: L * 0.15, colour: cloth });
  // The coachroof with its ports, a skylight and the companion hatch, and the cockpit's coamings.
  const roof = { u: 0.47, l: L * 0.24, w: h.lines.beam * 0.46, h: 0.42 };
  const d = h.deck(roof.u);
  y.box(VARNISH, [X(roof.u), d + roof.h / 2, 0], [roof.l, roof.h, roof.w]);
  y.box(0xd8cdb2, [X(roof.u), d + roof.h + 0.03, 0], [roof.l + 0.12, 0.06, roof.w + 0.12]);
  for (const s of [-1, 1]) for (const k of [-0.3, 0, 0.3]) y.glass([X(roof.u) + k * roof.l, d + roof.h * 0.55, s * (roof.w / 2 + 0.01)], [0.34, 0.18, 0.02]);
  y.box(TEAK, [X(roof.u) + roof.l * 0.2, d + roof.h + 0.16, 0], [0.7, 0.2, 0.6]);
  y.box(TEAK, [X(roof.u) - roof.l * 0.38, d + roof.h + 0.12, 0], [0.8, 0.12, 0.65]);
  for (const s of [-1, 1]) y.box(VARNISH, [X(0.27), h.deck(0.27) + 0.13, s * roof.w * 0.48], [L * 0.16, 0.26, 0.05]);
  y.box(0x3a2a1c, [X(0.27), h.deck(0.27) + 0.01, 0], [L * 0.16, 0.02, roof.w * 0.92]);
  y.spar(VARNISH, [X(0.15), h.deck(0.15) + 0.35, 0], [X(0.26), h.deck(0.26) + 0.5, 0], 0.04);
  for (const s of [-1, 1]) y.put(new THREE.TorusGeometry(0.28, 0.06, 6, 14).rotateY(Math.PI / 2).translate(X(0.2), h.deck(0.2) + 0.4, s * h.lines.beam * 0.3), s > 0 ? WHITE : 0xb5452f);
  // A red ensign at the taffrail.
  const staff: V3 = [h.x(0, h.top(0)) + 0.15, h.top(0), 0];
  y.spar(SPAR, staff, [staff[0] - 0.35, staff[1] + 1.5, 0], 0.025);
  y.sail([[staff[0] - 0.3, staff[1] + 0.95, 0], [staff[0] - 1.1, staff[1] + 0.8, 0.1], [staff[0] - 1.15, staff[1] + 1.3, 0.1], [staff[0] - 0.35, staff[1] + 1.45, 0]], 0.08, 0xb02a24);
  y.light([mast.x + 0.2, mast.y + 2.6, 0]);
  if (y.craft.sails === 'set') {
    y.hand([X(0.22), h.deck(0.22) - 0.35, 0.25], WHITE);
    y.hand([X(0.31), h.deck(0.31) - 0.35, -0.35], 0x27304a);
  }
}

/** A trader under sail: a topsail schooner, or a barquentine of three masts, square rigged on the fore. A clipper bow, a deckhouse, hatches, and painted ports on some. */
function trader(y: Yard, rng: Rng): void {
  const three = y.craft.kind === 'barquentine';
  const ported = three || chance(rng, 0.35);
  const side = ported ? BLACK : pick(rng, [BLACK, 0x24323f, 0x2f4a3a, WHITE]);
  const h = y.hull(linesOf(y.craft, { transom: 0.5, counter: 0.13, bluff: 2.7, strakes: 30, sheer: [1.7, 0.8], bulwark: 0.95, rake: [2.3, 1.4], clipper: true }), { bottom: 0x7d4b38, line: side === WHITE ? GREEN : WHITE, side, strake: pick(rng, [0xd9b64a, WHITE, side]), rail: VARNISH, deck: DECK, band: ported });
  const L = y.craft.length;
  const B = h.lines.beam;
  const X = (u: number) => (u - 0.5) * L;
  const D = (u: number) => h.deck(u);
  if (ported) {
    // Black ports along the band.
    const n = Math.round(L / 2.6);
    for (const s of [-1, 1]) {
      for (let k = 0; k < n; k++) {
        const mid = 0.08 + (0.81 * k) / (n - 1);
        const rows = Array.from({ length: 5 }, (_, i) => {
          const u = mid + ((i / 4 - 0.5) * 0.84) / L;
          return [PORTS.foot - 0.09, PORTS.head + 0.09].map((down): Point => {
            const v = h.top(u) - down;
            return [[h.x(u, v), v, s * (h.half(u, v) + 0.04)], 0, 0];
          });
        });
        y.put(loft(rows), BLACK);
      }
    }
  }
  const cloth = pick(rng, [0xf8f0dc, 0xeee2c6, 0xf8f0dc, 0x9a5a34]);
  const nose: V3 = [h.x(1, h.top(1)), h.top(1) + 0.1, 0];
  const tip: V3 = [nose[0] + L * 0.2, nose[1] + L * 0.065, 0];
  y.spar(SPAR, [nose[0] - 2.5, nose[1] - 0.5, 0], tip, 0.24, 0.1);
  y.rope(tip, [h.x(1, h.lines.draught + 0.8), h.lines.draught + 0.8, 0], 0.05);
  y.rope([nose[0] + L * 0.1, nose[1] + L * 0.033 - 1.5, 0], tip, 0.05);
  const masts = three ? [0.76, 0.5, 0.23] : [0.7, 0.34];
  const lower = L * (three ? 0.42 : 0.5);
  const tops = masts.map((u, i) => {
    const m = y.mast(h, u, i === 2 ? lower * 0.95 : lower, 0.25, i === 0 ? 0xd8cdb2 : SPAR, 3);
    const topmast = lower * (i === 2 ? 0.45 : 0.62);
    y.spar(SPAR, [m.x + 0.3, m.head - 1.8, 0], [m.x + 0.3, m.head + topmast, 0], 0.15, 0.07);
    // The top, and the shrouds' ratlines.
    y.box(VARNISH, [m.x + 0.15, m.head - 1.6, 0], [0.9, 0.08, 1.5]);
    for (const s of [-1, 1]) {
      y.rope([m.x + 0.3, m.head + topmast * 0.85, 0], [m.x, m.head - 1.6, s * 0.75], 0.03);
      y.rope([m.x + 0.3, m.head + topmast * 0.9, 0], h.side(u - 3.6 / L, 0.95, s), 0.03);
      const [a, b] = [h.side(u - 0.35 / L, 0.95, s), h.side(u - 2.15 / L, 0.95, s)];
      for (let k = 1; k < 11; k++) {
        const t = k / 12;
        const up = (p: V3): V3 => [p[0] + (m.x - p[0]) * t, p[1] + (m.y + lower * 0.8 - p[1]) * t, p[2] * (1 - t)];
        y.rope(up(a), up(b), 0.025);
      }
    }
    return { ...m, topmast: m.head + topmast };
  });
  for (let i = 1; i < tops.length; i++) y.rope([tops[i]!.x, tops[i]!.topmast - 0.5, 0], [tops[i - 1]!.x, tops[i - 1]!.head - 0.5, 0], 0.04);
  const f = tops[0]!;
  // Headsails, one above another out along the jibboom.
  const stays: Array<[number, number]> = [[0.05, f.head - 1.8], [0.5, f.head - 0.2], [0.94, f.topmast - 1.6]];
  stays.forEach(([out, head], i) => {
    const tack: V3 = [nose[0] + (tip[0] - nose[0]) * out, nose[1] + (tip[1] - nose[1]) * out + 0.15, 0];
    y.rope([f.x + 0.4, head, 0], tack, 0.04);
    y.jib(tack, [f.x + 0.7, head - 0.5, 0], [f.x + (i === 0 ? -0.8 : 1.2 + i * 1.5), f.y + 1.8 + i * 0.7], cloth);
  });
  // Square on the fore: a schooner has only her topsails so.
  const wide = B * (three ? 1.75 : 1.65);
  const course = f.y + lower * 0.8;
  const between = (f.topmast - course) / (three ? 3.5 : 2.5);
  const yards = Array.from({ length: three ? 4 : 2 }, (_, i) => ({ y: course + between * i * (i > 0 ? 1.06 : 1), width: wide * (1 - i * 0.17) }));
  if (three) y.squares(f.x + 0.1, yards, f.y + 2.6, cloth);
  else {
    y.squares(f.x + 0.1, [...yards, { y: course + between * 2.15, width: wide * 0.62 }], course - 0.3, cloth);
    y.gaffSail(f, { foot: 2, boom: L * 0.27, hoist: lower * 0.66, gaff: L * 0.2, colour: cloth });
  }
  tops.slice(1).forEach((m, i) => {
    const last = i === tops.length - 2;
    y.gaffSail(m, { foot: 2, boom: L * (last ? (three ? 0.25 : 0.4) : 0.22), hoist: lower * 0.64, gaff: L * (last && !three ? 0.26 : 0.17), colour: cloth, topsail: m.topmast - m.y - 3 });
  });
  // On deck: the house abaft the foremast with the galley's pipe, hatches, boats, the windlass, the wheel and the companion.
  const hu = three ? 0.65 : 0.58;
  y.box(WHITE, [X(hu), D(hu) + 1, 0], [L * 0.09, 2, B * 0.46]);
  y.box(VARNISH, [X(hu), D(hu) + 2.04, 0], [L * 0.095, 0.1, B * 0.52]);
  for (const s of [-1, 1]) for (const k of [-0.25, 0.25]) y.glass([X(hu) + k * L * 0.09, D(hu) + 1.25, s * (B * 0.23 + 0.01)], [0.45, 0.45, 0.03]);
  y.post(0x2c2e30, [X(hu) - 0.8, D(hu) + 2, 0.5], 0.09, 1.3);
  tender(y, [X(hu), D(hu) + 2.1, -0.3], 4.6, WHITE);
  for (const u of three ? [0.57, 0.38] : [0.46]) {
    y.box(0x6b5238, [X(u), D(u) + 0.35, 0], [L * 0.09, 0.7, B * 0.4]);
    y.box(0x3c4036, [X(u), D(u) + 0.73, 0], [L * 0.093, 0.08, B * 0.42]);
  }
  y.put(new THREE.CylinderGeometry(0.28, 0.28, B * 0.4, 10).rotateX(Math.PI / 2).translate(X(0.88), D(0.88) + 0.65, 0), 0x8a3324);
  for (const s of [-1, 1]) y.box(0x6b5238, [X(0.88), D(0.88) + 0.45, s * B * 0.15], [0.4, 0.9, 0.2]);
  y.box(VARNISH, [X(0.14), D(0.14) + 0.55, 0], [2.6, 1.1, B * 0.34]);
  y.box(TEAK, [X(0.14), D(0.14) + 1.13, 0], [2.8, 0.08, B * 0.38]);
  for (const s of [-1, 1]) y.glass([X(0.14), D(0.14) + 0.65, s * (B * 0.17 + 0.01)], [1.5, 0.35, 0.03]);
  y.put(new THREE.TorusGeometry(0.5, 0.05, 6, 16).rotateY(Math.PI / 2).translate(X(0.065), D(0.065) + 0.95, 0), VARNISH);
  for (let k = 0; k < 4; k++) y.put(new THREE.BoxGeometry(0.05, 1.25, 0.05).rotateX((k * Math.PI) / 4).translate(X(0.065), D(0.065) + 0.95, 0), VARNISH);
  // Her anchor, hung at the bow.
  for (const s of [-1, 1]) {
    const p = h.side(0.93, 0.1, s, -0.12);
    y.box(0x2c2e30, [p[0], p[1] - 0.6, p[2]], [0.12, 1.5, 0.12]);
    y.box(0x2c2e30, [p[0], p[1] - 1.3, p[2]], [1, 0.14, 0.14]);
  }
  y.light([f.x + 0.5, f.y + 4, 0]);
  if (y.craft.sails === 'set') {
    y.hand([X(0.045), D(0.045), 0], 0x27304a);
    for (const u of [0.4, 0.82]) y.hand([X(u), D(u), B * 0.3], pick(rng, JERSEYS));
  }
}

// ---- Under way ------------------------------------------------------------------

/** The craft under sail off the towns, going up and down and about. */
export class Sailing {
  readonly group = new THREE.Group();
  private readonly all: Array<{ cruise: Cruise; waterLevel: number; hull: THREE.Group; rig: THREE.Group; radius: number; phase: number; pleasure: boolean }> = [];

  constructor() {
    this.group.name = 'craft under sail';
  }

  add(cruise: Cruise, waterLevel: number): void {
    const { craft } = cruise;
    const [kit, sails] = [new Kit(), new Kit()];
    buildCraft(kit, new THREE.Matrix4().makeTranslation(0, -draughtOf(craft), 0), craft, sails);
    const [hull, rig] = [new THREE.Group(), new THREE.Group()];
    // (Her lamp goes with her.)
    const lamp = kit.lamps[0];
    kit.lamps.length = 0;
    kit.build(hull);
    sails.build(rig);
    if (lamp) {
      const light = haloSprite(0xfff0d0, 1.6);
      light.position.set(lamp.x, lamp.y, lamp.z);
      hull.add(light);
    }
    hull.add(rig);
    hull.visible = false;
    this.group.add(hull);
    this.all.push({ cruise, waterLevel, hull, rig, radius: craft.length, phase: craft.seed % 628, pleasure: craft.kind === 'cutter' || craft.kind === 'yawl' });
  }

  /** `time` in seconds of the day; `blow`, the way the wind's going, and `wind` how hard, 0 a breeze to 1 a gale. The yachts are in by dark. */
  update(time: number, blow: { x: number; z: number }, wind: number, camera: THREE.Vector3, far: number): void {
    const hour = (((time / 3600) % 24) + 24) % 24;
    for (const b of this.all) {
      const p = cruiseAt(b.cruise, time);
      const { hull } = b;
      hull.visible = Math.hypot(p.x - camera.x, p.z - camera.z) - b.radius < far && !(b.pleasure && (hour < 6 || hour > 20));
      if (!hull.visible) continue;
      // Her sails swing out to the side away from the wind, and over as she goes about.
      const across = (blow.z * Math.cos(p.heading) - blow.x * Math.sin(p.heading)) / Math.max(0.1, Math.hypot(blow.x, blow.z));
      const lee = Math.max(-1, Math.min(1, across * 4));
      b.rig.scale.z = Math.abs(lee) < 0.06 ? (lee < 0 ? -0.06 : 0.06) : lee;
      const t = time + b.phase;
      const small = Math.min(1, 14 / b.radius);
      hull.position.set(p.x, b.waterLevel + Math.sin(t * 0.9) * 0.09 * (1 + wind), p.z);
      hull.rotation.set((b.cruise.craft.kind === 'motor' ? 0.02 : 0.1 + 0.05 * wind) * lee + Math.sin(t * 0.8) * 0.035 * small * (1 + wind), -p.heading, Math.sin(t * 1.15) * 0.022 * small * (1 + wind), 'YXZ');
    }
  }
}
