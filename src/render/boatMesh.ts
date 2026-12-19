import * as THREE from 'three/webgpu';
import { BOAT, mulberry32, OWNERS } from '../world';
import { paint, type Kit, type V3 } from './kit';

/**
 * The narrow boats: seventy feet by seven, their black sides run fine to a
 * stem post forward and round to the stern, the hold open or sheeted along
 * its planks, and the boatman's cabin aft. Each cabin's painted and
 * lettered for whoever owns it: the carrying companies in their plain
 * colours and big shaded letters, and the "number ones", who owned the boat
 * they lived on, with their own names and as many roses and castles as
 * there's room for.
 */

interface Owner {
  name: string;
  /** The smaller line under it. */
  place: string;
  /** The boat itself. */
  boat: string;
  body: string;
  border: string;
  letters: string;
  shade: string;
  /** A boatman's own. */
  own?: boolean;
  /** An engine in her; or else drawn by a horse or another boat, with a big wooden rudder. */
  motor?: boolean;
}

const RED = '#8e1f1a';
const BLUE = '#1f3a66';
const GREEN = '#27502f';
const CREAM = '#e8dcb8';
const YELLOW = '#d9a930';
const WHITE = '#efe9da';
const BLACK = '#161514';

const boatOwners: readonly Owner[] = [
  { name: 'PENNINE & MERSEY', place: 'CARRYING COMPANY LTD', boat: 'CASTOR', body: RED, border: GREEN, letters: CREAM, shade: BLACK, motor: true },
  { name: 'J. HOLLINS', place: 'OWNER · STOKE', boat: 'PERSEVERANCE', body: GREEN, border: RED, letters: YELLOW, shade: RED, own: true },
  { name: 'ASHWORTH BROS', place: 'COAL MERCHANTS', boat: 'NANCY', body: BLACK, border: RED, letters: WHITE, shade: RED },
  { name: 'GRAND NORTHERN', place: 'CANAL CARRYING CO', boat: 'ALTAIR', body: BLUE, border: YELLOW, letters: WHITE, shade: RED, motor: true },
  { name: 'S. & E. BRADWAY', place: 'NUMBER ONE · BRAUNSTON', boat: 'ROSE OF SHARON', body: RED, border: BLUE, letters: YELLOW, shade: BLACK, own: true },
  { name: 'THOS. CLEGGETT', place: 'TAR DISTILLERS · TIPTON', boat: 'TEME', body: GREEN, border: CREAM, letters: CREAM, shade: BLACK },
  { name: 'HARGREAVES & SON', place: 'FLOUR MILLERS', boat: 'CERES', body: CREAM, border: BLUE, letters: BLUE, shade: '#9a8f6c', motor: true },
  { name: 'WM. TURVEY', place: 'OWNER · RUGELEY', boat: 'FORGET ME NOT', body: BLUE, border: RED, letters: YELLOW, shade: BLACK, own: true },
  { name: 'MIDLAND SALT UNION', place: 'WINSFORD WORKS', boat: 'SPECULATOR', body: BLACK, border: CREAM, letters: CREAM, shade: '#7a1f1a' },
  { name: 'FAIRBOROUGH', place: 'POTTERIES & EXPORT', boat: 'ETRURIA', body: YELLOW, border: RED, letters: RED, shade: BLACK, motor: true },
  { name: 'A. HEMBURY', place: 'OWNER & MASTER', boat: 'BLUEBELL', body: GREEN, border: YELLOW, letters: WHITE, shade: RED, own: true },
  { name: 'MOSS HALL', place: 'COLLIERIES LTD', boat: 'No. 14', body: '#5d2a1c', border: BLACK, letters: WHITE, shade: BLACK },
  { name: 'SEVERN & HUMBER', place: 'CARRIERS · GENERAL GOODS', boat: 'TRENT', body: RED, border: BLUE, letters: WHITE, shade: BLUE, motor: true },
  { name: 'J. SPINDLER & SONS', place: 'NUMBER ONE', boat: 'GOOD INTENT', body: RED, border: GREEN, letters: YELLOW, shade: GREEN, own: true },
  { name: 'KIRKBY GAS LIGHT', place: '& COKE COMPANY', boat: 'VESTA', body: '#4c4a44', border: RED, letters: CREAM, shade: BLACK },
  { name: 'ELLEN GRANTHAM', place: 'OWNER · NORTHWICH', boat: 'THREE SISTERS', body: BLUE, border: YELLOW, letters: CREAM, shade: RED, own: true },
];
if (boatOwners.length !== OWNERS) throw new Error('There should be as many owners as the boats are shared among');

// ---- Paint ------------------------------------------------------------------------------

/** Each owner's cabin side, all in one picture: four across, four down. */
const SIDE = { w: 512, h: 192, across: 4 } as const;
const DOWN = OWNERS / SIDE.across;
let sides: THREE.Material | null = null;

function cabinPaint(): THREE.Material {
  if (sides) return sides;
  const c = document.createElement('canvas');
  c.width = SIDE.w * SIDE.across;
  c.height = SIDE.h * DOWN;
  const g = c.getContext('2d')!;
  boatOwners.forEach((o, i) => {
    g.save();
    g.translate((i % SIDE.across) * SIDE.w, Math.floor(i / SIDE.across) * SIDE.h);
    g.beginPath();
    g.rect(0, 0, SIDE.w, SIDE.h);
    g.clip();
    cabinSide(g, o, mulberry32(0x70a7 + i));
    g.restore();
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return (sides = new THREE.MeshStandardMaterial({ map, roughness: 0.5 }));
}

function cabinSide(g: CanvasRenderingContext2D, o: Owner, rng: () => number): void {
  const { w, h } = SIDE;
  g.fillStyle = o.border;
  g.fillRect(0, 0, w, h);
  // A small panel for the boat's name, and the big one for the owner's, each lined round.
  const small = 128;
  const panel = (x: number, width: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(x, 14, width, h - 28);
    g.strokeStyle = o.letters;
    g.lineWidth = 3;
    g.strokeRect(x + 5, 19, width - 10, h - 38);
  };
  panel(12, small - 18, o.own ? CREAM : o.body);
  panel(small + 6, w - small - 18, o.body);
  const write = (text: string, x: number, y: number, size: number, width: number, weight = 'bold') => {
    const font = (px: number) => `${weight} ${px}px Georgia, "Times New Roman", serif`;
    g.font = font(size);
    const is = g.measureText(text).width;
    const px = is > width ? (size * width) / is : size;
    g.font = font(px);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // The shade, down and to the left, as a signwriter blocks it in.
    g.fillStyle = o.shade;
    for (let k = Math.max(1, Math.round(px / 14)); k > 0; k--) g.fillText(text, x - k, y + k);
    g.fillStyle = o.letters;
    g.fillText(text, x, y);
  };
  const cx = small + (w - small - 6) / 2;
  const width = w - small - 46;
  write(o.name, cx, 66, 58, width);
  write(o.place, cx, 112, 25, width - 20, 'normal');
  if (o.own) {
    castle(g, 22, 24, small - 38, 88);
    for (let k = 0; k < 4; k++) rose(g, 36 + k * 22, 140 + (k % 2) * 8, 11, k % 2 ? '#d8b43a' : '#b7302a');
    write(o.boat, cx, 148, 22, 150);
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) rose(g, cx + side * (98 + k * 27), 149, 10, ['#b7302a', '#e7d9c0', '#d8b43a'][Math.floor(rng() * 3)]!);
  } else {
    write(String(20 + Math.floor(rng() * 180)), small / 2 + 3, 66, 40, small - 50);
    write(o.boat, small / 2 + 3, 122, 20, small - 44);
    write(`REGISTERED AT MANCHESTER ${100 + Math.floor(rng() * 900)}`, cx, 150, 15, width, 'normal');
  }
}

/** A rose as the boat painters did them: a dark round, petals in quick strokes over it, and a leaf or two. */
function rose(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
  g.fillStyle = '#3f7a3a';
  for (const a of [0.4, 2.6, 4.4]) {
    g.beginPath();
    g.ellipse(x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r, r * 0.75, r * 0.35, a, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#4e1310';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = colour;
  g.lineWidth = r * 0.42;
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    g.beginPath();
    g.arc(x, y, r * 0.68, a, a + 0.95);
    g.stroke();
  }
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, r * 0.25, 0, Math.PI * 2);
  g.fill();
}

/** The castle by its lake, under blue hills. */
function castle(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const at = (u: number, v: number) => [x + w * u, y + h * v] as const;
  const shape = (colour: string, pts: Array<readonly [number, number]>) => {
    g.fillStyle = colour;
    g.beginPath();
    pts.forEach(([u, v], i) => (i ? g.lineTo(...at(u, v)) : g.moveTo(...at(u, v))));
    g.fill();
  };
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#6fa3c4');
  sky.addColorStop(0.5, '#f0d9a0');
  sky.addColorStop(1, '#5d8a9c');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  shape('#7189a3', [[0, 0.55], [0.3, 0.22], [0.6, 0.5], [1, 0.3], [1, 0.6], [0, 0.6]]);
  shape('#4c7a3c', [[0, 0.56], [1, 0.56], [1, 0.68], [0, 0.68]]);
  shape('#4c7a3c', [[0, 0.88], [1, 0.88], [1, 1], [0, 1]]);
  shape('#e9e2cf', [[0.42, 0.28], [0.76, 0.28], [0.76, 0.62], [0.42, 0.62]]);
  for (const [u, t] of [[0.4, 0.14], [0.56, 0.06], [0.72, 0.16]] as const) {
    shape('#b5402f', [[u - 0.02, t + 0.16], [u + 0.04, t], [u + 0.1, t + 0.16]]);
    shape('#d8cfb8', [[u, t + 0.16], [u + 0.08, t + 0.16], [u + 0.08, 0.62], [u, 0.62]]);
  }
}

const TAR = paint(0x171615, 0.62, 0, THREE.DoubleSide);
const BOARDS = paint(0x4b3c2b, 0.9, 0, THREE.DoubleSide);
const SHEET = paint(0x33352f, 0.92, 0, THREE.DoubleSide);
const COAL = paint(0x121110, 0.95);
const BRASS = paint(0xb08d3f, 0.35, 0.8);
const ROPE = paint(0x9a8a64, 0.95);
const IRON = paint(0x1c1c1c, 0.6, 0.3);
const PALE = paint(0xd9cfb4, 0.75);
const coats = new Map<string, THREE.Material>();
function coat(colour: string): THREE.Material {
  let m = coats.get(colour);
  if (!m) coats.set(colour, (m = paint(new THREE.Color(colour).getHex(), 0.55, 0, THREE.DoubleSide)));
  return m;
}

// ---- Form -------------------------------------------------------------------------------

const L = BOAT.length;
const HALF = BOAT.beam / 2;
/** Where her bow begins to draw in, and her stern. */
const BOW = L / 2 - 3.4;
const STERN = -L / 2 + 2;
/** Where the hold begins and ends, from amidships: aft of it the cabin, forward the cratch and the foredeck. */
const HOLD = { aft: -L / 2 + 5.4, fore: L / 2 - 3.2 };
const CABIN = { aft: -L / 2 + 1.5, fore: -L / 2 + 5.2, height: 1.28 };

/** Half her breadth at the gunwale at x: run fine over the last few feet forward, and rounded in aft. */
function breadth(x: number): number {
  if (x > BOW) return Math.max(0.05, HALF * (1 - Math.min(1, (x - BOW) / 3.4) ** 2.3));
  if (x < STERN) return Math.max(0.12, HALF * Math.sqrt(1 - Math.min(0.985, (STERN - x) / 2) ** 2.6));
  return HALF;
}
/** How her gunwale rises towards the ends, m over amidships. */
function sheer(x: number): number {
  return 0.5 * Math.max(0, (x - (L / 2 - 5)) / 5) ** 1.8 + 0.16 * Math.max(0, (-L / 2 + 3 - x) / 3) ** 2;
}

function surface(triangles: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(triangles, 3));
  g.computeVertexNormals();
  return g;
}
/** A shape drawn in (across, up), drawn out along the boat from x for `length`. */
const along = (pts: Array<[number, number]>, x: number, length: number) =>
  new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y))), { depth: length, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x, 0, 0);

/**
 * A boat at a place: `m` puts her bows along +x with the water at y = 0.
 * Laden, her sides are a foot out of the water; empty, a yard.
 */
export function narrowBoat(kit: Kit, m: THREE.Matrix4, { owner, loaded }: { owner: number; loaded: boolean }): void {
  const o = boatOwners[owner % OWNERS]!;
  const rng = mulberry32(0x51de + owner * 97 + (loaded ? 1 : 0));
  const deck = loaded ? 0.34 : 0.92;
  const y = (x: number) => deck + sheer(x);

  // ---- Her sides, from the gunwale down, drawn in a little at the water.
  const xs: number[] = [];
  for (let k = 0; k <= 8; k++) xs.push(-L / 2 + k / 4);
  for (let x = -L / 2 + 5; x < BOW - 0.6; x += 3) xs.push(x);
  for (let k = 0; k <= 10; k++) xs.push(BOW + 0.34 * k);
  const levels = [1, 0.86, 0.4, 0];
  const FOOT = -0.35;
  for (const hand of [-1, 1]) {
    const at = (x: number, v: number): V3 => {
      // Hollow below at the ends, and full above.
      const fine = x > BOW || x < STERN ? 0.8 + 0.2 * v : 0.97 + 0.03 * v;
      return [x, FOOT + (y(x) - FOOT) * v, hand * breadth(x) * fine];
    };
    const pos: number[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
      for (let j = 0; j < levels.length - 1; j++) {
        const [a, b, c, d] = [at(xs[i]!, levels[j]!), at(xs[i + 1]!, levels[j]!), at(xs[i + 1]!, levels[j + 1]!), at(xs[i]!, levels[j + 1]!)];
        if (hand > 0) pos.push(...a, ...d, ...c, ...a, ...c, ...b);
        else pos.push(...a, ...c, ...d, ...a, ...b, ...c);
      }
    }
    kit.add(TAR, surface(pos), m);
    // The gunwale's top, and the iron guard along her side.
    for (let i = 0; i < xs.length - 1; i++) {
      const [p, q] = [xs[i]!, xs[i + 1]!];
      kit.bar(TAR, [p, y(p) - 0.02, hand * (breadth(p) - 0.04)], [q, y(q) - 0.02, hand * (breadth(q) - 0.04)], 0.13, m);
      if (p >= -L / 2 + 5) kit.bar(IRON, [p, y(p) - 0.24, hand * (breadth(p) + 0.01)], [q, y(q) - 0.24, hand * (breadth(q) + 0.01)], 0.06, m);
    }
  }
  // Decked over forward and aft, to her shape.
  const cover = (from: number, to: number, drop: number, material: THREE.Material) => {
    const pos: number[] = [];
    for (let k = 0; k < 10; k++) {
      const p = from + ((to - from) * k) / 10;
      const q = from + ((to - from) * (k + 1)) / 10;
      const [bp, bq, yp, yq] = [breadth(p) - 0.03, breadth(q) - 0.03, y(p) - drop, y(q) - drop];
      pos.push(p, yp, -bp, p, yp, bp, q, yq, bq, p, yp, -bp, q, yq, bq, q, yq, -bq);
    }
    kit.add(material, surface(pos), m);
  };
  cover(L / 2 - 2.6, L / 2 - 0.02, 0.03, coat(o.border));
  cover(-L / 2, HOLD.aft, 0.04, BOARDS);

  // ---- The bow: the stem post and its iron, the painted top bends with a white diamond, a fender, the timber head and its line.
  const tip = L / 2;
  kit.bar(TAR, [tip - 0.02, FOOT, 0], [tip + 0.06, y(tip) + 0.14, 0], 0.13, m);
  kit.bar(IRON, [tip + 0.07, FOOT, 0], [tip + 0.14, y(tip) + 0.12, 0], 0.05, m);
  for (const hand of [-1, 1]) {
    const [a, b] = [tip - 2.5, tip - 1.1];
    const at = (x: number, v: number, proud = 0): V3 => [x, y(x) - 0.12 - v, hand * (breadth(x) * 0.99 + 0.03 + proud)];
    const face = (material: THREE.Material, pts: V3[]) => {
      const pos: number[] = [];
      for (let k = 1; k < pts.length - 1; k++) pos.push(...pts[0]!, ...pts[k]!, ...pts[k + 1]!);
      kit.add(material, surface(pos), m);
    };
    for (let k = 0; k < 4; k++) {
      const p = a + ((b - a) * k) / 4;
      const q = a + ((b - a) * (k + 1)) / 4;
      face(coat(o.body), [at(p, 0), at(q, 0), at(q, 0.34), at(p, 0.34)]);
    }
    const mid = (a + b) / 2;
    face(coat(WHITE), [at(mid - 0.4, 0.17, 0.03), at(mid, 0.02, 0.03), at(mid + 0.4, 0.17, 0.03), at(mid, 0.32, 0.03)]);
  }
  kit.post(coat(WHITE), [tip - 0.9, y(tip - 0.9), 0], 0.09, 0.34, 8, m);
  kit.add(ROPE, new THREE.TorusGeometry(0.2, 0.045, 5, 14).rotateX(Math.PI / 2).translate(tip - 1.5, y(tip - 1.5) + 0.03, 0.12), m);
  kit.add(ROPE, new THREE.SphereGeometry(0.16, 10, 8).scale(0.8, 1.3, 1).translate(tip + 0.22, y(tip) - 0.12, 0), m);

  // ---- The hold: its floor and sides, the beams across, and the stands and planks down the middle.
  const floor = loaded ? deck - 0.1 : 0.02;
  const length = HOLD.fore - HOLD.aft;
  const middle = (HOLD.fore + HOLD.aft) / 2;
  kit.box(BOARDS, [middle, floor, 0], [length, 0.06, BOAT.beam - 0.16], m);
  for (const hand of [-1, 1]) kit.box(BOARDS, [middle, (floor + deck) / 2, hand * (HALF - 0.1)], [length, deck - floor, 0.05], m);
  for (const x of [HOLD.aft, HOLD.fore]) kit.box(BOARDS, [x, (floor + deck) / 2 + 0.12, 0], [0.08, deck - floor + 0.24, BOAT.beam - 0.14], m);
  const ridge = deck + 1.15;
  if (loaded && (o.own ? rng() < 0.5 : owner % 3 !== 2)) {
    // Clothed up: the sheet over the top planks and down to the gunwales, with its strings.
    const half: Array<[number, number]> = [[HALF - 0.06, deck + 0.02], [HALF - 0.12, deck + 0.42], [0.14, ridge]];
    kit.add(SHEET, along([...half, ...half.map(([z, h]): [number, number] => [-z, h]).reverse()], HOLD.aft, length - 0.5), m);
    for (let x = HOLD.aft + 0.8; x < HOLD.fore - 0.6; x += 1.3) {
      for (const hand of [-1, 1]) {
        const shoulder: V3 = [x, deck + 0.43, hand * (HALF - 0.1)];
        kit.bar(ROPE, [x, ridge + 0.05, hand * 0.13], shoulder, 0.025, m);
        kit.bar(ROPE, shoulder, [x, deck - 0.02, hand * (HALF + 0.02)], 0.025, m);
      }
    }
  } else {
    for (let k = 1; k < 4; k++) {
      const x = HOLD.aft + (length * k) / 4;
      kit.box(BOARDS, [x, deck + 0.02, 0], [0.16, 0.1, BOAT.beam - 0.1], m);
      kit.bar(coat(o.border), [x, deck, 0], [x, ridge, 0], 0.11, m);
    }
    // Coal, in heaps between the beams.
    if (loaded) {
      for (let x = HOLD.aft + 1.2; x < HOLD.fore - 0.9; x += 1.1) {
        kit.add(COAL, new THREE.ConeGeometry(1.1, 0.55 + rng() * 0.25, 9).scale(1.05, 1, 0.8).rotateY(rng() * 0.3).translate(x, floor + 0.3, 0), m);
      }
    }
  }
  kit.box(BOARDS, [middle - 0.2, ridge + 0.03, 0], [length - 0.4, 0.05, 0.26], m);
  // The cratch: a painted triangle at the fore end of the hold, the planks resting on it.
  kit.add(coat(o.body), along([[HALF - 0.14, deck + 0.04], [0, ridge + 0.06], [-HALF + 0.14, deck + 0.04]], HOLD.fore - 0.12, 0.08), m);
  kit.add(coat(WHITE), new THREE.CircleGeometry(0.2, 4).rotateY(Math.PI / 2).translate(HOLD.fore - 0.02, deck + 0.42, 0), m);

  // ---- The cabin: its sides leaning in, its roof rounded, the names along it.
  const y0 = deck + 0.02;
  const y1 = y0 + CABIN.height;
  const [z0, z1] = [HALF - 0.1, HALF - 0.24];
  const i = owner % OWNERS;
  const [u0, u1] = [(i % SIDE.across) / SIDE.across, ((i % SIDE.across) + 1) / SIDE.across];
  const row = Math.floor(i / SIDE.across);
  const [v0, v1] = [1 - (row + 1) / DOWN, 1 - row / DOWN];
  for (const hand of [-1, 1]) {
    // The picture's left is aft on her right-hand side, and forward on the other, so both read the right way.
    const [a, b] = hand > 0 ? [CABIN.aft, CABIN.fore] : [CABIN.fore, CABIN.aft];
    const corner = (x: number, top: boolean): V3 => [x, top ? y1 : y0, hand * (top ? z1 : z0)];
    const g = surface([...corner(a, false), ...corner(b, false), ...corner(b, true), ...corner(a, false), ...corner(b, true), ...corner(a, true)]);
    g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2));
    kit.add(cabinPaint(), g, m);
    kit.bar(coat(o.border), [CABIN.aft - 0.05, y1, hand * z1], [CABIN.fore + 0.05, y1, hand * z1], 0.09, m);
  }
  for (const x of [CABIN.aft, CABIN.fore - 0.05]) kit.add(coat(o.body), along([[z0, y0], [z1, y1], [0, y1 + 0.12], [-z1, y1], [-z0, y0]], x, 0.05), m);
  const eave = z1 + 0.04;
  kit.add(coat(o.own ? '#7d2b22' : '#4a4740'), along([[eave, y1], [eave, y1 + 0.05], [0, y1 + 0.18], [-eave, y1 + 0.05], [-eave, y1], [0, y1 + 0.12]], CABIN.aft - 0.08, CABIN.fore - CABIN.aft + 0.16), m);
  // The slide over the hatch, and the doors below it in panels.
  kit.box(coat(o.border), [CABIN.aft + 0.45, y1 + 0.2, 0], [0.95, 0.07, 0.74], m);
  for (const hand of [-1, 1]) {
    kit.box(coat(o.border), [CABIN.aft - 0.03, y0 + 0.62, hand * 0.19], [0.05, 1.16, 0.35], m);
    kit.box(coat(YELLOW), [CABIN.aft - 0.06, y0 + 0.86, hand * 0.19], [0.02, 0.36, 0.24], m);
    kit.box(coat(RED), [CABIN.aft - 0.06, y0 + 0.38, hand * 0.19], [0.02, 0.3, 0.24], m);
  }
  // The stove's chimney, banded with brass; the painted water can; and the pole and the mop along the roof.
  const chimney = CABIN.aft + 1.1;
  kit.post(IRON, [chimney, y1 + 0.1, 0.5], 0.085, 0.72, 10, m);
  for (const h of [0.28, 0.46, 0.62]) kit.post(BRASS, [chimney, y1 + h, 0.5], 0.094, 0.05, 10, m);
  kit.post(coat(GREEN), [chimney + 0.5, y1 + 0.12, 0.28], 0.17, 0.26, 12, m, 0.14);
  kit.post(coat(YELLOW), [chimney + 0.5, y1 + 0.2, 0.28], 0.168, 0.05, 12, m);
  kit.post(coat(RED), [chimney + 0.5, y1 + 0.38, 0.28], 0.13, 0.12, 12, m, 0.07);
  kit.bar(PALE, [chimney, y1 + 0.19, -0.42], [CABIN.fore + 0.9, y1 + 0.19, -0.42], 0.05, m);
  kit.bar(coat(RED), [chimney + 0.8, y1 + 0.22, -0.26], [CABIN.fore - 0.1, y1 + 0.22, -0.2], 0.04, m);
  kit.add(PALE, new THREE.SphereGeometry(0.11, 8, 6).translate(CABIN.fore, y1 + 0.24, -0.2), m);
  kit.add(ROPE, new THREE.TorusGeometry(0.16, 0.035, 5, 12).rotateX(Math.PI / 2).translate(CABIN.aft + 2.5, y1 + 0.2, 0.15), m);

  // ---- The stern.
  const s = -L / 2;
  if (o.motor) {
    // A motor: bands round her counter, the tiller on its post, and the engine's exhaust at the cabin's fore end.
    for (let k = 0; k < 3; k++) {
      const colour = coat([WHITE, RED, WHITE][k]!);
      for (const hand of [-1, 1]) {
        for (let q = 0; q < 4; q++) {
          const [p, r] = [xs[q]!, xs[q + 1]!];
          const h = 0.16 + k * 0.08;
          kit.bar(colour, [p - 0.02, y(p) - h, hand * (breadth(p) * 0.98 + 0.01)], [r, y(r) - h, hand * (breadth(r) * 0.98 + 0.01)], 0.06, m);
        }
      }
    }
    kit.bar(coat(RED), [s + 0.35, y(s) - 0.1, 0], [s + 0.3, y(s) + 0.75, 0], 0.07, m);
    kit.bar(BRASS, [s + 0.3, y(s) + 0.75, 0], [s + 1.15, y(s) + 0.95, 0], 0.04, m);
    kit.post(BRASS, [CABIN.fore - 0.35, y1 + 0.1, 0.1], 0.05, 0.9, 8, m);
  } else {
    // Drawn along: the big wooden rudder she's steered by, and her striped tiller.
    kit.bar(TAR, [s - 0.02, FOOT, 0], [s - 0.02, y(s) + 0.3, 0], 0.14, m);
    const blade = new THREE.Shape(([[0, -0.4], [-1.05, -0.4], [-1.05, 0.1], [-0.32, y(s) + 0.1], [-0.25, y(s) + 0.78], [0, y(s) + 0.78]] as const).map(([a, b]) => new THREE.Vector2(a, b)));
    kit.add(coat(o.body), new THREE.ExtrudeGeometry(blade, { depth: 0.08, bevelEnabled: false }).translate(s - 0.1, 0, -0.04), m);
    kit.post(coat(WHITE), [s - 0.22, y(s) + 0.76, 0], 0.1, 0.1, 10, m);
    const tiller = (t: number): V3 => [s - 0.2 + t * 1.5, y(s) + 0.8 + 0.3 * Math.sin(t * 2.2), 0];
    for (let k = 0; k < 9; k++) kit.bar(coat([RED, WHITE, BLUE][k % 3]!), tiller(k / 9), tiller((k + 1) / 9), 0.06, m);
  }
}
