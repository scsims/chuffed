import * as THREE from 'three/webgpu';
import { ENGINE_SIDING, SMALL_YARD, yardJunctionX, YARD_ROAD_SPACING, type SmallYard } from '../sim';
import { CART_Z, CROSSING_DECK, CROSSING_RAMP, crossingToWorld, HUT, mulberry32, PLATFORM_HEIGHT, TRACK_SPACING, STAITHE_BAY, STAITHES, WEIGHBRIDGE, type LevelCrossing, type Material, type PlatelayersHut, type Structure, type Terminus, type Vent, type YardDressing } from '../world';
import { FACADES, facadeMaterial, MeshBuilder, type V3 } from './cityMesh';
import { Chunked } from './chunks';
import { createLamps, GASLIGHT, glowAtNight, OIL, type Lamp } from './lighting';

/**
 * The railway's larger buildings, each put together in its own frame and
 * then set down in the world:
 *
 * - the terminus: platforms, concourse and a single-span arched trainshed
 *   of wrought-iron lattice ribs, glazed down the middle and boarded at the
 *   haunches, with a smoke lantern along the crown and glazed end screens
 *   hung with a timber valance;
 * - its engine shed (three roads under a triple-pitched roof with smoke
 *   vents) and coaling stage;
 * - a goods shed over Road 4 in a depot or town yard, with its loading
 *   platform and a canopy over the cart road, or a lock-up shed on a dock
 *   in a country yard;
 * - the rest of a yard, as its kind has it (`yardDressing`): coal staithes,
 *   the weighbridge and its office, a yard crane, a cattle dock and pens;
 * - the level crossings short of the yards: the road over the line on
 *   timber decking, and the four gates that swing across it;
 * - the signal boxes;
 * - the platelayers' huts along the line.
 */

type Key =
  | 'sootyPlain'
  | 'iron'
  | 'glass'
  | 'boarding'
  | 'slate'
  | 'timber'
  | 'flags'
  | 'coping'
  | 'platformWall'
  | 'coal'
  | 'enamel'
  | 'enamelInside'
  | 'brass'
  | 'lamp'
  | 'blueBrick'
  | 'boxCream'
  | 'boxBrown'
  | 'boxGlass'
  | 'pane'
  | 'ridge'
  | 'white'
  | 'red'
  | 'setts'
  | 'concrete';

/** Brick walls are textured with the city's facades: one tile per bay and storey. */
const FACADE_OF: Partial<Record<Key, { material: Material; windows: boolean }>> = {
  sootyPlain: { material: 'sootyBrick', windows: false },
};

/** Glass: a tile of panes between glazing bars, GLASS_TILE metres along by 2 up the slope. */
const GLASS_TILE = 0.6;

class Parts {
  private readonly builders = new Map<Key, MeshBuilder>();
  /** Lamps, in the building's frame, lit at dusk. */
  readonly lamps: Lamp[] = [];

  /** A lantern at `at` with an iron cap, its light falling on the ground at height `ground`. */
  lantern(at: V3, ground: number, pool = 4.5, halo = 1.7, colour?: THREE.Color, sheltered = false): void {
    this.box('lamp', at, [0.34, 0.42, 0.34]);
    this.box('iron', [at[0], at[1] + 0.27, at[2]], [0.42, 0.1, 0.42]);
    this.lamps.push({ x: at[0], y: at[1], z: at[2], ground, pool, halo, colour, sheltered });
  }

  /**
   * An industrial gas pendant at `at` (the mantle), hung from a drop pipe
   * reaching up to `top`: a wide shallow reflector of green enamel, white
   * inside, over a clear glass globe round the mantle, with a brass gas cock
   * and the pipe's union above.
   */
  pendant(at: V3, top: number, ground: number, pool = 4.5): void {
    const [x, y, z] = at;
    const put = (k: Key, g: THREE.BufferGeometry, dy: number) => {
      this.b(k).add(g, new THREE.Matrix4().makeTranslation(x, y + dy, z), 1);
      g.dispose();
    };
    this.bar('iron', [x, y + 0.36, z], [x, top, z], 0.035);
    // The cock and the union where the shade hangs from the pipe.
    put('brass', new THREE.CylinderGeometry(0.035, 0.035, 0.07, 8), 0.33);
    this.box('brass', [x + 0.05, y + 0.34, z], [0.08, 0.015, 0.015]);
    put('iron', new THREE.CylinderGeometry(0.05, 0.06, 0.08, 10), 0.26);
    // The reflector: a shallow cone, dark green outside and white within.
    put('enamel', new THREE.ConeGeometry(0.36, 0.17, 20, 1, true), 0.14);
    put('enamelInside', new THREE.ConeGeometry(0.345, 0.165, 20, 1, true), 0.13);
    put('enamel', new THREE.TorusGeometry(0.36, 0.012, 4, 20).rotateX(Math.PI / 2), 0.055);
    // The globe, its gallery, and the glowing mantle inside.
    put('iron', new THREE.CylinderGeometry(0.075, 0.075, 0.03, 10), 0.06);
    put('lamp', new THREE.SphereGeometry(0.09, 12, 8), -0.02);
    this.lamps.push({ x, y, z, ground, pool, halo: 1.1, sheltered: true });
  }

  b(k: Key): MeshBuilder {
    let m = this.builders.get(k);
    if (!m) this.builders.set(k, (m = new MeshBuilder()));
    return m;
  }

  /** A box centred at c, sized s, turned `turn` about the vertical. */
  box(k: Key, c: V3, s: V3, turn = 0): void {
    const g = new THREE.BoxGeometry(...s);
    // Each face's texture in metres: BoxGeometry lays its faces +x, −x, +y, −y, +z, −z, four corners each.
    const [tu, tv] = tileOf(k);
    const faces: Array<[number, number]> = [[s[2], s[1]], [s[2], s[1]], [s[0], s[2]], [s[0], s[2]], [s[0], s[1]], [s[0], s[1]]];
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const [fu, fv] = faces[Math.floor(i / 4)]!;
      uv.setXY(i, (uv.getX(i) * fu) / tu, (uv.getY(i) * fv) / tv);
    }
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...c), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(1, 1, 1));
    this.b(k).add(g, m, 1);
    g.dispose();
  }

  /** A square bar from p to q. */
  bar(k: Key, p: V3, q: V3, thick: number, deep = thick): void {
    const a = new THREE.Vector3(...p);
    const d = new THREE.Vector3(...q).sub(a);
    const len = d.length();
    if (len < 1e-6) return;
    const g = new THREE.BoxGeometry(thick, len, deep);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const m = new THREE.Matrix4().compose(a.addScaledVector(d, 0.5), quat, new THREE.Vector3(1, 1, 1));
    this.b(k).add(g, m, 1);
    g.dispose();
  }

  /**
   * A flat shape (u across, v up) set down in a vertical plane: its u axis
   * from `from` towards `to` on the ground. Extruded `thick` if given. UVs
   * are scaled by `tile` so textures keep their size in metres.
   */
  shape(k: Key, shape: THREE.Shape, from: [number, number], to: [number, number], thick: number, tile: [number, number] = [1, 1]): void {
    const g = thick > 0 ? new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }) : new THREE.ShapeGeometry(shape);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile[0], uv.getY(i) / tile[1]);
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    const m = new THREE.Matrix4()
      .makeTranslation(from[0], 0, from[1])
      .multiply(new THREE.Matrix4().makeRotationY(-angle))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -thick / 2));
    this.b(k).add(g, m, 1);
    g.dispose();
  }

  /** A wall from a to b (ground points), y0 to y1, with openings cut through it. */
  wall(k: Key, a: [number, number], b: [number, number], y0: number, y1: number, thick: number, openings: Opening[] = []): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const s = new THREE.Shape();
    // A little foundation below the ground, so doorways never touch the shape's edge.
    s.moveTo(0, y0 - FOOT);
    s.lineTo(len, y0 - FOOT);
    s.lineTo(len, y1);
    s.lineTo(0, y1);
    s.closePath();
    for (const o of openings) s.holes.push(openingPath(o));
    this.shape(k, s, a, b, thick, tileOf(k));
  }

  build(group: THREE.Group): void {
    for (const [k, builder] of this.builders) {
      if (builder.empty) continue;
      const mesh = new THREE.Mesh(builder.build(), material(k));
      mesh.name = `railway building:${k}`;
      if (k === 'glass') mesh.renderOrder = 1;
      group.add(mesh);
    }
    if (this.lamps.length > 0) group.add(createLamps(this.lamps));
  }
}

/** A doorway or window: along the wall from u0 to u1, from v0 up to v1, round-headed if arched. */
interface Opening {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  arched?: boolean;
}

/** Depth of walls' footings below the ground, m. */
const FOOT = 0.3;

/** Round-headed windows every pitch metres along a wall of length len, width wide. */
function windowsAlong(len: number, pitch: number, v0: number, v1: number, width: number): Opening[] {
  const out: Opening[] = [];
  for (let u = pitch / 2 + (len % pitch) / 2; u < len - width; u += pitch) out.push({ u0: u - width / 2, u1: u + width / 2, v0, v1, arched: true });
  return out;
}

function openingPath(o: Opening): THREE.Path {
  const p = new THREE.Path();
  const r = (o.u1 - o.u0) / 2;
  p.moveTo(o.u0, o.v0);
  if (o.arched) {
    p.lineTo(o.u0, o.v1 - r);
    p.absarc(o.u0 + r, o.v1 - r, r, Math.PI, 0, true);
    p.lineTo(o.u1, o.v0);
  } else {
    p.lineTo(o.u0, o.v1);
    p.lineTo(o.u1, o.v1);
    p.lineTo(o.u1, o.v0);
  }
  p.closePath();
  return p;
}

const tileOf = (k: Key): [number, number] => {
  const f = FACADE_OF[k];
  if (f) return [FACADES[f.material].bay, FACADES[f.material].storey];
  if (k === 'glass') return [GLASS_TILE, 2];
  return [1, 1];
};

const materials = new Map<Key, THREE.Material>();
function material(k: Key): THREE.Material {
  let m = materials.get(k);
  if (m) return m;
  const f = FACADE_OF[k];
  if (f) {
    // Railway buildings were the sootiest of all.
    m = facadeMaterial(f.material, f.windows, false);
  }
  else if (k === 'glass') m = new THREE.MeshStandardMaterial({ map: glassTexture(), transparent: true, depthWrite: false, roughness: 0.25, metalness: 0.1, side: THREE.DoubleSide });
  // The signalman works by an oil lamp: the windows glow at night.
  else if (k === 'boxGlass') m = glowAtNight(new THREE.MeshStandardMaterial({ color: 0x252a2e, roughness: 0.2, metalness: 0.3, side: THREE.DoubleSide }), OIL, 0.55);
  else if (k === 'lamp') m = glowAtNight(new THREE.MeshStandardMaterial({ color: 0xf2e6c4, roughness: 0.4 }), GASLIGHT, 1.5);
  else {
    const plain: Record<string, [number, number, number]> = {
      iron: [0x2f3336, 0.55, 0.4],
      boarding: [0x3a332d, 0.9, 0],
      slate: [0x3b3e44, 0.8, 0],
      timber: [0x4a3a2c, 0.9, 0],
      flags: [0x87827a, 0.95, 0],
      coping: [0xc4bdac, 0.9, 0],
      platformWall: [0x5b3a2f, 0.95, 0],
      coal: [0x141414, 0.7, 0],
      enamel: [0x1f3b2c, 0.35, 0],
      enamelInside: [0xd8d2c0, 0.4, 0],
      brass: [0x8a6a32, 0.45, 0.7],
      blueBrick: [0x2c2b30, 0.9, 0],
      boxCream: [0xcdbf9c, 0.85, 0],
      boxBrown: [0x4b2f1f, 0.85, 0],
      pane: [0x1b1e21, 0.3, 0.2],
      ridge: [0x6a3428, 0.9, 0],
      white: [0xd8d4c8, 0.8, 0],
      red: [0x9c2018, 0.6, 0],
      setts: [0x4e4b46, 0.95, 0],
      concrete: [0x9a958a, 0.95, 0],
    };
    const [color, roughness, metalness] = plain[k]!;
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, vertexColors: true, side: THREE.DoubleSide });
  }
  materials.set(k, m);
  return m;
}

/**
 * Where a large works keeps its own engines: a brick shed of one road or
 * two, open at the front in an arch over each, with smoke vents along the
 * ridge; the timber staithe they're coaled from; and the iron tank on
 * columns that feeds their water column.
 */
export function createStabling(structures: Structure[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'works engine sheds';
  for (const s of structures) {
    if (s.kind !== 'locoShed' && s.kind !== 'coalStaithe' && s.kind !== 'waterTank') continue;
    const g = placed({ x: s.x, y: 0, z: s.z, heading: s.angle }, s.kind);
    const p = new Parts();
    if (s.kind === 'locoShed') smallShed(p, s);
    else if (s.kind === 'coalStaithe') coalStaithe(p, s);
    else ironTank(p, s);
    p.build(g);
    group.add(g);
  }
  return group;
}

/** One pitched roof over it all, its ridge along the roads. */
function smallShed(p: Parts, s: Structure): void {
  const [L, W, EAVES] = [s.length! / 2, s.radius, s.height];
  const T = 0.4;
  const PITCH = W * 0.55;
  const w = W - T / 2;
  const tall = windowsAlong(2 * L, 4, 1.8, 4.4, 1.2);
  // A wicket in one side wall, for the men.
  const door: Opening = { u0: 2 * L - 2.6, u1: 2 * L - 1.6, v0: 0, v1: 2.1 };
  p.wall('sootyPlain', [-L, -w], [L, -w], 0, EAVES, T, tall);
  p.wall('sootyPlain', [-L, w], [L, w], 0, EAVES, T, [...tall.filter((o) => o.u1 < door.u0 - 0.2), door]);
  for (const z of [-w, w]) for (const o of tall) if (z < 0 || o.u1 < door.u0 - 0.2) sash(p, -L + (o.u0 + o.u1) / 2, z, o);
  // The ends, gabled: the back closed, and the front with a way in over each road.
  for (const front of [true, false]) {
    const end = new THREE.Shape();
    end.moveTo(0, -FOOT);
    end.lineTo(2 * W, -FOOT);
    end.lineTo(2 * W, EAVES);
    end.lineTo(W, EAVES + PITCH);
    end.lineTo(0, EAVES);
    end.closePath();
    const x = front ? -L + T / 2 : L - T / 2;
    if (front) for (const r of s.roads ?? [0]) end.holes.push(openingPath({ u0: W + r - 2.05, u1: W + r + 2.05, v0: 0, v1: 5.2, arched: true }));
    else end.holes.push(openingPath({ u0: W - 0.9, u1: W + 0.9, v0: 3.2, v1: 5, arched: true }));
    p.shape('sootyPlain', end, [x, -W], [x, W], T, tileOf('sootyPlain'));
    // The doors, folded back against the front.
    if (front) for (const z of [-W, W]) p.box('boarding', [x - T / 2 - 0.07, 2.5, z + Math.sign(z) * 0.35], [0.1, 4.6, 1.7]);
  }
  p.box('pane', [L - T / 2, 4.1, 0], [0.06, 1.7, 1.7]);
  for (const side of [-1, 1]) {
    p.b('slate').quad([-L - 0.3, EAVES + PITCH + 0.05, 0], [L + 0.3, EAVES + PITCH + 0.05, 0], [L + 0.3, EAVES - 0.12, side * (W + 0.3)], [-L - 0.3, EAVES - 0.12, side * (W + 0.3)], [0, 0, 1, 1], 1);
    // The gutters.
    p.box('iron', [0, EAVES - 0.1, side * (W + 0.36)], [2 * L + 0.6, 0.12, 0.14]);
  }
  // The louvred smoke vent along the ridge.
  p.box('timber', [0, EAVES + PITCH + 0.4, 0], [2 * L - 5, 0.8, 1.2]);
  p.box('slate', [0, EAVES + PITCH + 0.86, 0], [2 * L - 4.6, 0.12, 1.8]);
  // Roof trusses, for who looks up.
  for (let x = -L + 4; x < L - 2; x += 4) {
    p.bar('timber', [x, EAVES - 0.1, -w], [x, EAVES - 0.1, w], 0.2);
    p.bar('timber', [x, EAVES - 0.1, 0], [x, EAVES + PITCH - 0.1, 0], 0.14);
  }
  // Lamps: over each way in, and pendants down one side of each road. A bench along the back.
  for (const r of s.roads ?? [0]) {
    p.lantern([-L - 0.4, 5.55, r], 0, 5);
    for (let x = -L + 5; x < L - 2; x += 7) p.pendant([x, 4.6, r + 1.9], EAVES - 0.1, 0.1, 4.5);
  }
  p.box('timber', [L - 1, 0.85, -W + 1.6], [0.7, 0.08, 1.8]);
  for (const dz of [-0.8, 0.8]) p.box('timber', [L - 1, 0.42, -W + 1.6 + dz], [0.6, 0.84, 0.1]);
}

/** Small panes in a window, between glazing bars. */
function sash(p: Parts, x: number, z: number, o: Opening): void {
  const [w, h] = [o.u1 - o.u0, o.v1 - o.v0];
  p.b('glass').quad([x - w / 2, o.v0, z], [x + w / 2, o.v0, z], [x + w / 2, o.v1 - 0.15, z], [x - w / 2, o.v1 - 0.15, z], [0, 0, w / GLASS_TILE, h / 2], 1);
  p.box('coping', [x, o.v0 - 0.06, z], [w + 0.2, 0.12, 0.55]);
}

/** A deck of old sleepers at the height of a bunker, its back and ends boarded up to hold the coal, the road on its −z side. */
function coalStaithe(p: Parts, s: Structure): void {
  const [L, W, H] = [s.length! / 2, s.radius, s.height];
  const deck = H - 0.9;
  for (let x = -L + 0.3; x <= L - 0.2; x += (2 * L - 0.6) / 5) {
    for (const z of [-W + 0.15, W - 0.15]) p.box('timber', [x, (z > 0 ? H + 0.5 : deck) / 2, z], [0.28, z > 0 ? H + 0.5 : deck, 0.28]);
    p.bar('timber', [x, 0.2, -W + 0.15], [x, deck - 0.2, W - 0.15], 0.14);
  }
  p.box('boarding', [0, deck, 0], [2 * L, 0.18, 2 * W]);
  for (let y = deck + 0.28; y < H + 0.5; y += 0.3) p.box('boarding', [0, y, W - 0.35], [2 * L, 0.26, 0.1]);
  for (const x of [-L + 0.1, L - 0.1]) for (let y = deck + 0.28; y < H; y += 0.3) p.box('boarding', [x, y, 0.2], [0.1, 0.26, 2 * W - 0.5]);
  // The coal, banked against the back, and spilt below.
  const lumps = mulberry32(Math.round(s.x * 31 + s.z * 17) >>> 0);
  const lump = new THREE.DodecahedronGeometry(1, 0);
  const drop = (x: number, y: number, z: number, r: number) =>
    p.b('coal').add(lump, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lumps() * 6, lumps() * 6, lumps() * 6)), new THREE.Vector3(r * 1.25, r * 0.85, r)), 0.8 + lumps() * 0.5);
  // (The slack it lies on, sloping up to the back.)
  p.b('coal').quad([-L + 0.2, deck + 0.1, -W + 0.4], [L - 0.2, deck + 0.1, -W + 0.4], [L - 0.2, H + 0.1, W - 0.42], [-L + 0.2, H + 0.1, W - 0.42], [0, 0, 1, 1], 0.8);
  for (let i = 0; i < 170; i++) {
    const t = lumps();
    drop(-L + 0.4 + lumps() * (2 * L - 0.8), deck + 0.12 + t * (H - deck), -W + 0.45 + t * (2 * W - 1), 0.1 + lumps() * 0.16);
  }
  for (let i = 0; i < 40; i++) drop(-L + lumps() * 2 * L, 0.04, -W - 0.5 + lumps() * 1.6, 0.05 + lumps() * 0.1);
  lump.dispose();
  // Steps up at the end, and a lamp.
  for (let i = 0; i < 6; i++) p.box('timber', [L + 1.7 - i * 0.28, ((i + 1) * deck) / 6 - 0.04, W - 0.7], [0.3, 0.06, 0.8]);
  p.box('timber', [-L + 0.3, (H + 2.2) / 2, W - 0.1], [0.16, H + 2.2, 0.16]);
  p.lantern([-L + 0.3, H + 2.3, W - 0.35], 0, 5);
}

/** A sectional iron tank on six cast columns, braced, with the pipe down to the column. */
function ironTank(p: Parts, s: Structure): void {
  const [L, W, H] = [s.length! / 2, s.radius, s.height];
  const base = H - 2.2;
  for (const x of [-L + 0.4, 0, L - 0.4]) {
    for (const z of [-W + 0.3, W - 0.3]) {
      p.box('iron', [x, base / 2, z], [0.24, base, 0.24]);
      p.box('blueBrick', [x, 0.15, z], [0.6, 0.3, 0.6]);
    }
    p.bar('iron', [x, 0.5, -W + 0.3], [x, base - 0.3, W - 0.3], 0.06);
    p.bar('iron', [x, 0.5, W - 0.3], [x, base - 0.3, -W + 0.3], 0.06);
  }
  for (const z of [-W + 0.3, W - 0.3]) p.box('iron', [0, base - 0.12, z], [2 * L, 0.26, 0.2]);
  p.box('iron', [0, base + 1.1, 0], [2 * L, 2.2, 2 * W]);
  for (let x = -L; x <= L + 0.01; x += (2 * L) / 6) for (const z of [-W - 0.04, W + 0.04]) p.box('iron', [x, base + 1.1, z], [0.08, 2.2, 0.1]);
  for (const x of [-L - 0.04, L + 0.04]) for (const z of [-W, 0, W]) p.box('iron', [x, base + 1.1, z], [0.1, 2.2, 0.08]);
  for (const y of [base + 0.04, base + 1.1, base + 2.16]) p.box('iron', [0, y, 0], [2 * L + 0.14, 0.08, 2 * W + 0.14]);
  p.box('pane', [0, base + 2.1, 0], [2 * L - 0.2, 0.14, 2 * W - 0.2]);
  p.box('iron', [0.5, base / 2, 0], [0.16, base, 0.16]);
  for (const z of [-0.22, 0.22]) p.bar('iron', [L + 0.35, 0, z], [L + 0.35, H + 0.6, z], 0.05);
  for (let y = 0.3; y < H + 0.4; y += 0.3) p.bar('iron', [L + 0.35, y, -0.22], [L + 0.35, y, 0.22], 0.03);
}

/** Grimy glazing between iron glazing bars. */
function glassTexture(): THREE.CanvasTexture {
  const w = 32;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(150,156,152,0.32)');
  g.addColorStop(1, 'rgba(96,92,84,0.6)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(30,28,25,${Math.random() * 0.25})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 6, 2 + Math.random() * 10);
  }
  ctx.fillStyle = 'rgba(38,40,42,0.95)';
  ctx.fillRect(0, 0, 3, h);
  ctx.fillRect(0, h - 3, w, 3);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A group set down at a pose: local x along the heading, local z to its right. */
function placed(origin: { x: number; y: number; z: number; heading: number }, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(origin.x, origin.y, origin.z);
  g.rotation.y = -origin.heading;
  return g;
}

// ---- The terminus ----------------------------------------------------------------

export function createTerminusMesh(t: Terminus): THREE.Group {
  const group = placed(t.origin, 'terminus');
  const p = new Parts();
  trainshed(p, t);
  platforms(p, t);
  engineShed(p, t);
  const front = frontage(p, t);
  p.build(group);
  for (const o of front) group.add(o);
  return group;
}

/**
 * The headhouse's street front: a glazed iron canopy over the cab rank with
 * the station's name along its fascia, and clocks on the tower (the
 * headhouse itself is drawn with the city's buildings).
 */
function frontage(p: Parts, t: Terminus): THREE.Object3D[] {
  const { z0, z1 } = t.shed;
  const zc = (z0 + z1) / 2;
  const face = t.headhouse.x0;
  const CANOPY = { out: 7, half: 17, y: 4.8 };
  const x = face - CANOPY.out;
  // Glazed roof sloping down to the street, on a row of columns.
  p.b('glass').quad([face, CANOPY.y + 0.8, zc - CANOPY.half], [face, CANOPY.y + 0.8, zc + CANOPY.half], [x, CANOPY.y, zc + CANOPY.half], [x, CANOPY.y, zc - CANOPY.half], [0, 0, (2 * CANOPY.half) / GLASS_TILE, CANOPY.out / 2], 1);
  for (let z = zc - CANOPY.half; z <= zc + CANOPY.half + 1e-6; z += 4.25) {
    p.box('iron', [x + 0.3, CANOPY.y / 2, z], [0.22, CANOPY.y, 0.22]);
    p.bar('iron', [x + 0.3, CANOPY.y - 1, z], [face, CANOPY.y + 0.6, z], 0.12);
  }
  p.box('iron', [x, CANOPY.y - 0.35, zc], [0.2, 0.7, CANOPY.half * 2 + 0.4]);
  for (const side of [-1, 1]) p.box('iron', [(x + face) / 2, CANOPY.y - 0.35, zc + side * (CANOPY.half + 0.2)], [CANOPY.out, 0.7, 0.2]);
  // Lamps hung under the canopy, and over the concourse inside.
  for (let z = zc - CANOPY.half + 4; z < zc + CANOPY.half - 2; z += 8.5) p.lantern([face - CANOPY.out / 2, CANOPY.y - 0.5, z], 0, 5, undefined, undefined, true);
  for (let z = z0 + 4; z < z1 - 2; z += 7) {
    p.bar('iron', [-8, 10, z], [-8, 6.8, z], 0.05);
    p.lantern([-8, 6.5, z], PLATFORM_HEIGHT, 6, 2.2, undefined, true);
  }

  // The name along the fascia, facing the street.
  const sign = signTexture(t.name.toUpperCase());
  const board = new THREE.Mesh(new THREE.PlaneGeometry(CANOPY.half * 1.6, 0.62), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.7 }));
  board.position.set(x - 0.12, CANOPY.y - 0.35, zc);
  board.rotation.y = -Math.PI / 2;

  // Clocks on the four faces of the tower, well up.
  const TOWER = { half: 3, y: 22 };
  const dial = clockTexture();
  // Lit from behind at night, so the town can tell the time.
  const clockMat = glowAtNight(new THREE.MeshStandardMaterial({ map: dial, roughness: 0.5 }), 0xffd8a0, 0.45, dial);
  const cx = (t.headhouse.x0 + t.headhouse.x1) / 2;
  const clocks = [0, 1, 2, 3].map((i) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32), clockMat);
    const a = (i * Math.PI) / 2;
    m.position.set(cx - Math.cos(a) * (TOWER.half + 0.16), TOWER.y, zc + Math.sin(a) * (TOWER.half + 0.16));
    m.rotation.y = -Math.PI / 2 + a;
    return m;
  });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    p.box('coping', [cx - Math.cos(a) * (TOWER.half + 0.04), TOWER.y, zc + Math.sin(a) * (TOWER.half + 0.04)], [Math.abs(Math.sin(a)) * 4 + 0.1, 4, Math.abs(Math.cos(a)) * 4 + 0.1]);
  }
  return [board, ...clocks];
}

function signTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5b1f1a';
  ctx.fillRect(0, 0, 1024, 48);
  ctx.fillStyle = '#e8d9a8';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`L M S     ${text}     L M S`, 512, 26, 1000);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function clockTexture(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1d1d1d';
  ctx.fillRect(0, 0, s, s);
  ctx.fillStyle = '#efe9d8';
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1d1d1d';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r0 = s * (i % 5 === 0 ? 0.36 : 0.41);
    ctx.lineWidth = i % 5 === 0 ? 6 : 2;
    ctx.beginPath();
    ctx.moveTo(s / 2 + Math.sin(a) * r0, s / 2 - Math.cos(a) * r0);
    ctx.lineTo(s / 2 + Math.sin(a) * s * 0.44, s / 2 - Math.cos(a) * s * 0.44);
    ctx.stroke();
  }
  // Ten past ten, as clocks are always shown.
  const hand = (turn: number, len: number, w: number) => {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(s / 2, s / 2);
    ctx.lineTo(s / 2 + Math.sin(turn * Math.PI * 2) * len, s / 2 - Math.cos(turn * Math.PI * 2) * len);
    ctx.stroke();
  };
  hand(10 / 12 + 10 / 720, s * 0.24, 9);
  hand(10 / 60, s * 0.36, 6);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function trainshed(p: Parts, t: Terminus): void {
  const { x0, x1, z0, z1, springing, rise } = t.shed;
  const half = (z1 - z0) / 2;
  const zc = (z0 + z1) / 2;
  const R = (half * half + rise * rise) / (2 * rise);
  const yc = springing + rise - R;
  const phiMax = Math.asin(half / R);
  const DEPTH = 0.95; // lattice rib depth
  const N = 24;
  const at = (phi: number, r: number): [number, number] => [zc + r * Math.sin(phi), yc + r * Math.cos(phi)];
  const phis = Array.from({ length: N + 1 }, (_, i) => -phiMax + (2 * phiMax * i) / N);

  // Side walls, with tall round-headed windows between the ribs.
  const BAY = 7.5;
  const wallTop = springing + 0.4;
  for (const z of [z0, z1]) {
    const len = x1 - x0;
    const windows: Opening[] = [];
    for (let u = BAY / 2; u < len - 2; u += BAY) windows.push({ u0: u - 1.2, u1: u + 1.2, v0: 3.2, v1: 7.6, arched: true });
    const out = z === z0 ? -0.35 : 0.35;
    p.wall('sootyPlain', [x0, z + out], [x1, z + out], 0, wallTop, 0.7, windows);
    p.box('coping', [(x0 + x1) / 2, wallTop + 0.12, z + out], [len, 0.24, 1.0]);
    // Pilasters under each rib.
    for (let x = x0; x <= x1 + 1e-6; x += BAY) p.box('sootyPlain', [x, wallTop / 2, z + out * 2], [0.9, wallTop, 0.7]);
  }

  // The ribs: lattice girders, an inner and an outer chord with zigzag bracing.
  for (let x = x0; x <= x1 + 1e-6; x += BAY) {
    for (let i = 0; i < N; i++) {
      const a = phis[i]!;
      const b = phis[i + 1]!;
      const [za, ya] = at(a, R);
      const [zb, yb] = at(b, R);
      const [zA, yA] = at(a, R + DEPTH);
      const [zB, yB] = at(b, R + DEPTH);
      p.bar('iron', [x, ya, za], [x, yb, zb], 0.24, 0.24);
      p.bar('iron', [x, yA, zA], [x, yB, zB], 0.24, 0.24);
      const mid = (a + b) / 2;
      const [zm, ym] = at(mid, R + DEPTH);
      p.bar('iron', [x, ya, za], [x, ym, zm], 0.08);
      p.bar('iron', [x, ym, zm], [x, yb, zb], 0.08);
    }
    // Feet on the wall heads.
    for (const phi of [-phiMax, phiMax]) {
      const [z, y] = at(phi, R + DEPTH / 2);
      p.box('iron', [x, y - 0.35, z], [0.5, 0.7, 1.3]);
    }
  }

  // Purlins along the outer chords, and the roof on them: glazed down the
  // middle, boarded over the haunches.
  const roofR = R + DEPTH + 0.12;
  const arc = (phi: number) => roofR * (phi + phiMax);
  for (let i = 0; i <= N; i += 2) {
    const [z, y] = at(phis[i]!, R + DEPTH + 0.05);
    p.bar('iron', [x0, y, z], [x1, y, z], 0.14);
  }
  for (let i = 0; i < N; i++) {
    const a = phis[i]!;
    const b = phis[i + 1]!;
    const glazed = Math.abs((a + b) / 2) < phiMax * 0.62;
    const [za, ya] = at(a, roofR);
    const [zb, yb] = at(b, roofR);
    const k: Key = glazed ? 'glass' : 'boarding';
    const tile = tileOf(k);
    p.b(k).quad([x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb], [x0 / tile[0], arc(a) / tile[1], x1 / tile[0], arc(b) / tile[1]], 1);
  }

  // The smoke lantern along the crown: a raised roof over louvred sides.
  const crown = yc + roofR;
  const LANTERN = { half: 1.6, height: 1.3 };
  for (const side of [-1, 1]) {
    p.box('timber', [(x0 + x1) / 2, crown + LANTERN.height / 2, zc + side * LANTERN.half], [x1 - x0, LANTERN.height, 0.1]);
    for (let x = x0; x < x1; x += 1.2) p.box('iron', [x, crown + LANTERN.height / 2, zc + side * (LANTERN.half + 0.06)], [0.06, LANTERN.height, 0.06]);
  }
  for (const side of [-1, 1]) {
    p.b('slate').quad(
      [x0, crown + LANTERN.height, zc],
      [x1, crown + LANTERN.height, zc],
      [x1, crown + LANTERN.height - 0.5, zc + side * (LANTERN.half + 0.5)],
      [x0, crown + LANTERN.height - 0.5, zc + side * (LANTERN.half + 0.5)],
      [0, 0, 1, 1],
      1,
    );
  }

  // End screens: glazed, down to a timber valance clear of the engines' chimneys.
  const SCREEN_FOOT = 11.6;
  const VALANCE = 1.4;
  const screen = (x: number, solid: boolean) => {
    const cut = Math.acos((SCREEN_FOOT - yc) / roofR);
    const s = new THREE.Shape();
    const [zs, ys] = at(-cut, roofR);
    s.moveTo(zs, ys);
    for (let i = 1; i <= 24; i++) {
      const [z, y] = at(-cut + (2 * cut * i) / 24, roofR);
      s.lineTo(z, y);
    }
    s.closePath();
    p.shape(solid ? 'sootyPlain' : 'glass', s, [x, 0], [x, 1], 0, solid ? [3.5, 3.5] : [GLASS_TILE * 2, 2]);
    // Mullions.
    for (let z = zs + 1.5; z < zc + (zc - zs) - 0.5; z += 1.5) {
      const top = yc + Math.sqrt(Math.max(0, roofR * roofR - (z - zc) ** 2));
      p.bar('iron', [x, SCREEN_FOOT, z], [x, top, z], 0.1);
    }
    // The valance: boards with pointed ends hanging below the screen.
    const v = new THREE.Shape();
    const zEnd = zc + (zc - zs);
    v.moveTo(zs, SCREEN_FOOT);
    v.lineTo(zEnd, SCREEN_FOOT);
    const BOARD = 0.3;
    for (let z = zEnd; z > zs + 1e-6; z -= BOARD) {
      v.lineTo(z, SCREEN_FOOT - VALANCE + 0.25);
      v.lineTo(z - BOARD / 2, SCREEN_FOOT - VALANCE);
      v.lineTo(Math.max(zs, z - BOARD), SCREEN_FOOT - VALANCE + 0.25);
    }
    v.closePath();
    p.shape('timber', v, [x, 0], [x, 1], 0.06);
    // The tie beam at the foot of the screen, and the rest of the end of the arch.
    p.bar('iron', [x, SCREEN_FOOT, zs], [x, SCREEN_FOOT, zEnd], 0.25, 0.4);
  };
  // The shape's u axis runs from `from` towards `to`: set it along +z at the end of the shed.
  screen(x1, false);
  screen(x0, true);

  // The concourse floor, from the buffers to the headhouse.
  p.box('flags', [(x0 + t.platforms[0]!.x0) / 2, PLATFORM_HEIGHT / 2, zc], [t.platforms[0]!.x0 - x0, PLATFORM_HEIGHT, z1 - z0]);
}

function platforms(p: Parts, t: Terminus): void {
  const { springing, x1: shedEnd } = t.shed;
  for (const pl of t.platforms) {
    const len = pl.x1 - pl.x0;
    const cx = (pl.x0 + pl.x1) / 2;
    const cz = (pl.z0 + pl.z1) / 2;
    const width = pl.z1 - pl.z0;
    p.box('platformWall', [cx, (PLATFORM_HEIGHT - 0.06) / 2, cz], [len, PLATFORM_HEIGHT - 0.06, width]);
    p.box('flags', [cx, PLATFORM_HEIGHT - 0.03, cz], [len, 0.06, width - 0.8]);
    for (const side of [-1, 1]) p.box('coping', [cx, PLATFORM_HEIGHT - 0.03, cz + side * (width / 2 - 0.2)], [len, 0.08, 0.42]);
    // Lamps down the middle, and a seat or barrow here and there.
    for (let x = pl.x0 + 12; x < pl.x1 - 4; x += 18) {
      p.box('iron', [x, PLATFORM_HEIGHT + 1.6, cz], [0.12, 3.2, 0.12]);
      p.lantern([x, PLATFORM_HEIGHT + 3.35, cz], PLATFORM_HEIGHT, 6, undefined, undefined, x < shedEnd);
      p.box('timber', [x + 6, PLATFORM_HEIGHT + 0.45, cz + 0.8], [1.8, 0.12, 0.45]);
      p.box('iron', [x + 6, PLATFORM_HEIGHT + 0.22, cz + 0.8], [1.6, 0.44, 0.06]);
    }
    // Under the trainshed, gas pendants hung on rods from the roof's ties,
    // along both edges of the platform, between the posts: light for the
    // carriage doors and the edge.
    for (let x = pl.x0 + 21; x < Math.min(pl.x1, shedEnd) - 3; x += 18) {
      for (const z of [pl.z0 + 1.3, pl.z1 - 1.3]) {
        p.bar('iron', [x, PLATFORM_HEIGHT + 4.6, z], [x, springing, z], 0.04);
        p.lantern([x, PLATFORM_HEIGHT + 4.3, z], PLATFORM_HEIGHT, 4.5, 1.6, undefined, true);
      }
    }
  }
}

function engineShed(p: Parts, t: Terminus): void {
  const { roads, x0, x1, coal } = t.engineShed;
  const SPAN = 5.4;
  const z0 = roads[0]! - SPAN / 2 - 0.3;
  const z1 = roads[roads.length - 1]! + SPAN / 2 + 0.3;
  const EAVES = 7;
  const PITCH = 2.4;
  // Long walls, with windows; the back wall closed; the front open in an arch over each road.
  const tall = windowsAlong(x1 - x0, 4.5, 2.2, 5.9, 1.2);
  p.wall('sootyPlain', [x0, z0], [x1, z0], 0, EAVES, 0.6, tall);
  p.wall('sootyPlain', [x0, z1], [x1, z1], 0, EAVES, 0.6, tall);
  p.wall('sootyPlain', [x1, z0], [x1, z1], 0, EAVES, 0.6);
  // The front: a wall from z0 to z1 with an arched doorway for each road, gables above.
  const front = new THREE.Shape();
  front.moveTo(0, -FOOT);
  front.lineTo(z1 - z0, -FOOT);
  const spans = roads.map((r) => r - z0);
  front.lineTo(z1 - z0, EAVES);
  for (let i = spans.length - 1; i >= 0; i--) {
    const c = spans[i]!;
    front.lineTo(c + SPAN / 2, EAVES);
    front.lineTo(c, EAVES + PITCH);
    front.lineTo(c - SPAN / 2, EAVES);
  }
  front.lineTo(0, EAVES);
  front.closePath();
  for (const c of spans) front.holes.push(openingPath({ u0: c - 2.1, u1: c + 2.1, v0: 0, v1: 5.6, arched: true }));
  // A lamp over each doorway.
  for (const c of spans) p.lantern([x0 - 0.45, 6.35, z0 + c], 0, 5);
  // Inside, gas pendants down both sides of every road, over the walkways
  // beside the pits, so the fitters and cleaners could see to work at night.
  for (const r of roads) {
    for (let x = x0 + 4.5, i = 0; x < x1 - 2; x += 9, i++) {
      const z = r + (i % 2 === 0 ? 1 : -1) * 1.9;
      p.pendant([x, 5.6, z], EAVES + 0.4, 0.13, 5);
    }
  }
  p.shape('sootyPlain', front, [x0, z0], [x0, z1], 0.6, tileOf('sootyPlain'));
  // A pitched roof over each road, with a smoke vent along the ridge.
  for (const r of roads) {
    for (const side of [-1, 1]) {
      p.b('slate').quad([x0 - 0.3, EAVES + PITCH, r], [x1 + 0.3, EAVES + PITCH, r], [x1 + 0.3, EAVES - 0.1, r + side * (SPAN / 2 + 0.1)], [x0 - 0.3, EAVES - 0.1, r + side * (SPAN / 2 + 0.1)], [0, 0, 1, 1], 1);
    }
    p.box('timber', [(x0 + x1) / 2, EAVES + PITCH + 0.45, r], [x1 - x0 - 2, 0.9, 1.1]);
    p.box('slate', [(x0 + x1) / 2, EAVES + PITCH + 0.95, r], [x1 - x0 - 1.6, 0.12, 1.7]);
    // Smoke chutes, black with soot.
    for (let x = x0 + 6; x < x1 - 3; x += 9) p.box('coal', [x, EAVES + PITCH + 1.6, r], [0.7, 1.2, 0.7]);
  }

  // The coaling stage: a brick stage with coal on its deck, under a roof on iron posts.
  const STAGE = 3.2;
  const cx = (coal.x0 + coal.x1) / 2;
  const cz = (coal.z0 + coal.z1) / 2;
  p.box('sootyPlain', [cx, STAGE / 2, cz], [coal.x1 - coal.x0, STAGE, coal.z1 - coal.z0]);
  for (let x = coal.x0 + 2; x < coal.x1 - 2; x += 3.2) p.box('coal', [x, STAGE + 0.35, cz - 0.6 + Math.sin(x) * 0.3], [2.4, 0.7, 2.2]);
  for (const x of [coal.x0 + 0.3, coal.x1 - 0.3]) for (const z of [coal.z0 + 0.3, coal.z1 - 0.3]) p.box('iron', [x, STAGE + 1.6, z], [0.18, 3.2, 0.18]);
  p.b('slate').quad([coal.x0 - 0.5, STAGE + 3.3, coal.z0 - 0.6], [coal.x1 + 0.5, STAGE + 3.3, coal.z0 - 0.6], [coal.x1 + 0.5, STAGE + 3.0, coal.z1 + 1.4], [coal.x0 - 0.5, STAGE + 3.0, coal.z1 + 1.4], [0, 0, 1, 1], 1);
  // Coal tubs on the edge, ready to tip into a bunker.
  for (let x = coal.x0 + 3; x < coal.x1 - 2; x += 5) p.box('iron', [x, STAGE + 0.45, coal.z1 - 0.6], [1.1, 0.9, 0.9]);
}

// ---- Goods sheds -------------------------------------------------------------------

/** The goods shed's place in a yard's frame: over Road 4 (z = 13.5), at the far end of the yard. */
export const GOODS_SHED = { x0: 190, x1: 245, z0: 10.8, z1: 19.4, road: 13.5 } as const;

export function createGoodsShedMesh(frame: SmallYard['frame']): THREE.Group {
  const group = placed(frame, 'goods shed');
  const p = new Parts();
  // The yard's frame has z to the left of the heading; this group's local z is to the right.
  const Z = (z: number) => -z;
  const { x0, x1, z0, z1, road } = GOODS_SHED;
  const EAVES = 6.4;
  const RIDGE = 9.6;
  const zm = (z0 + z1) / 2;
  p.wall('sootyPlain', [x0, Z(z0)], [x1, Z(z0)], 0, EAVES, 0.5, windowsAlong(x1 - x0, 5.5, 3.6, 5.4, 0.8));
  // The cart side: three wide doorways on to the cart road.
  const doors: Opening[] = [];
  for (const u of [12, 27.5, 43]) doors.push({ u0: u - 2.2, u1: u + 2.2, v0: 0, v1: 4.2 });
  for (const u of [5, 20, 35, 50]) doors.push({ u0: u - 0.8, u1: u + 0.8, v0: 4.6, v1: 5.6, arched: true });
  p.wall('sootyPlain', [x0, Z(z1)], [x1, Z(z1)], 0, EAVES, 0.5, doors);
  // Gable ends, each with a round-headed opening for the road.
  for (const x of [x0, x1]) {
    const s = new THREE.Shape();
    const w = z1 - z0;
    s.moveTo(0, -FOOT);
    s.lineTo(w, -FOOT);
    s.lineTo(w, EAVES);
    s.lineTo(w / 2, RIDGE);
    s.lineTo(0, EAVES);
    s.closePath();
    s.holes.push(openingPath({ u0: road - z0 - 1.9, u1: road - z0 + 1.9, v0: 0, v1: 5.1, arched: true }));
    p.shape('sootyPlain', s, [x, Z(z0)], [x, Z(z1)], 0.5, tileOf('sootyPlain'));
  }
  // Slate roof.
  for (const z of [z0 - 0.4, z1 + 0.4]) {
    p.b('slate').quad([x0 - 0.4, RIDGE, Z(zm)], [x1 + 0.4, RIDGE, Z(zm)], [x1 + 0.4, EAVES - 0.25, Z(z)], [x0 - 0.4, EAVES - 0.25, Z(z)], [0, 0, 1, 1], 1);
  }
  // The loading platform inside, at wagon-floor height.
  const PLATFORM = { z0: road + 1.55, z1: z1 - 0.3, h: 1.05 };
  p.box('timber', [(x0 + x1) / 2, PLATFORM.h / 2, Z((PLATFORM.z0 + PLATFORM.z1) / 2)], [x1 - x0 - 0.6, PLATFORM.h, PLATFORM.z1 - PLATFORM.z0]);
  // A hand crane on the platform.
  p.box('iron', [x0 + 20, PLATFORM.h + 1.8, Z(PLATFORM.z0 + 1.2)], [0.3, 3.6, 0.3]);
  p.bar('iron', [x0 + 20, PLATFORM.h + 3.4, Z(PLATFORM.z0 + 1.2)], [x0 + 20, PLATFORM.h + 3.0, Z(road + 0.2)], 0.16);
  // The canopy over the cart road, on brackets.
  const CANOPY = { out: 3.4, y: 4.9 };
  p.b('slate').quad([x0, CANOPY.y, Z(z1)], [x1, CANOPY.y, Z(z1)], [x1, CANOPY.y - 0.5, Z(z1 + CANOPY.out)], [x0, CANOPY.y - 0.5, Z(z1 + CANOPY.out)], [0, 0, 1, 1], 1);
  p.box('timber', [(x0 + x1) / 2, CANOPY.y - 0.75, Z(z1 + CANOPY.out)], [x1 - x0, 0.5, 0.06]);
  for (let x = x0 + 3; x < x1; x += 7) p.bar('iron', [x, CANOPY.y - 1.8, Z(z1 + 0.25)], [x, CANOPY.y - 0.3, Z(z1 + CANOPY.out - 0.3)], 0.12);
  // Gas pendants inside, hung on drop pipes from the roof: down the platform,
  // and over the wagon road in every other bay, so goods can be handled after dark.
  const roofAt = (z: number) => RIDGE - (Math.abs(z - zm) / ((z1 - z0) / 2)) * (RIDGE - EAVES);
  for (let x = x0 + 5.5, i = 0; x < x1 - 3; x += 11, i++) {
    const hang = (z: number, y: number, ground: number, pool: number) => {
      p.pendant([x, y, Z(z)], roofAt(z) - 0.1, ground, pool);
    };
    hang(PLATFORM.z0 + 1.6, 4.6, PLATFORM.h + 0.02, 4);
    if (i % 2 === 0) hang(road, 5.4, 0.14, 4.5);
  }
  // Lamps under the canopy, over the cart doors.
  for (const u of [12, 27.5, 43]) p.lantern([x0 + u, CANOPY.y - 1.1, Z(z1 + 1.4)], 0.13, 5);
  p.build(group);
  return group;
}

// ---- The rest of a yard, by its kind -------------------------------------------------

/** A country yard's lock-up shed, on a short dock beside Road 4. */
const LOCKUP = { x0: 196, x1: 214, dock: { z0: 15.0, z1: 19.4 }, shed: { x0: 198, x1: 212, z0: 15.7, z1: 19.0 } } as const;
/** Wagon-floor height, for docks. */
const DOCK_HEIGHT = 1.05;

/** Everything in a yard but its track, its goods shed and its lamps, as its kind has it. */
export function createYardDressingMesh(frame: SmallYard['frame'], d: YardDressing): THREE.Group {
  const group = placed(frame, 'yard dressing');
  const p = new Parts();
  const Z = (z: number) => -z;
  // A little unevenness to each bay's heap, the same every time.
  const jitter = (i: number) => 0.5 + 0.5 * Math.sin(i * 12.9898 + frame.x * 0.01);

  // Coal staithes: walls of old sleepers, low on the rail side to shovel over, open to the cart road;
  // every fourth bay a merchant's hut.
  const zm = (STAITHES.z0 + STAITHES.z1) / 2;
  const depth = STAITHES.z1 - STAITHES.z0;
  let bay = 0;
  for (const [x0, x1] of d.staithes) {
    const n = Math.floor((x1 - x0) / STAITHE_BAY);
    p.box('timber', [x0 + (n * STAITHE_BAY) / 2, STAITHES.back / 2, Z(STAITHES.z0)], [n * STAITHE_BAY, STAITHES.back, 0.25]);
    for (let i = 0; i <= n; i++) p.box('timber', [x0 + i * STAITHE_BAY, STAITHES.sides / 2, Z(zm)], [0.25, STAITHES.sides, depth]);
    for (let i = 0; i < n; i++, bay++) {
      const xc = x0 + (i + 0.5) * STAITHE_BAY;
      if (bay % 4 === 3) {
        // The merchant's hut: boarded, a pent roof falling to the rail side, a door on the cart road.
        p.box('boarding', [xc, 1.25, Z(zm)], [STAITHE_BAY - 0.8, 2.5, depth - 0.5]);
        p.b('slate').quad([xc - 2.0, 2.85, Z(STAITHES.z1 - 0.05)], [xc + 2.0, 2.85, Z(STAITHES.z1 - 0.05)], [xc + 2.0, 2.45, Z(STAITHES.z0 + 0.05)], [xc - 2.0, 2.45, Z(STAITHES.z0 + 0.05)], [0, 0, 1, 1], 1);
        p.box('boxBrown', [xc + 0.6, 1.0, Z(STAITHES.z1 - 0.22)], [0.8, 1.9, 0.06]);
        continue;
      }
      const h = 0.35 + 0.9 * jitter(bay);
      if (jitter(bay + 0.37) < 0.15) continue; // sold out
      p.box('coal', [xc, h / 2, Z(zm - 0.1)], [STAITHE_BAY - 0.5, h, depth - 0.4]);
      p.box('coal', [xc + (jitter(bay + 3) - 0.5), h + 0.2, Z(zm - 0.3)], [STAITHE_BAY - 1.6, 0.45, depth - 1.2], jitter(bay + 5) * 0.4);
    }
  }

  // The weighbridge, where the lane from the level crossing comes in to the cart road: its iron table, and the weigh office with its window on to it.
  {
    const { x0, x1, z0, z1, office: o } = WEIGHBRIDGE;
    p.box('iron', [(x0 + x1) / 2, 0.03, Z((z0 + z1) / 2)], [x1 - x0, 0.06, z1 - z0]);
    p.box('coping', [(x0 + x1) / 2, 0.04, Z((z0 + z1) / 2)], [x1 - x0 + 0.5, 0.05, z1 - z0 + 0.5]);
    const H = 2.7;
    // Its window and door on to the road, looking over the table.
    p.wall('sootyPlain', [o.x0, Z(o.z0)], [o.x1, Z(o.z0)], 0, H, 0.3, [{ u0: 1.0, u1: 2.6, v0: 1.0, v1: 2.1 }, { u0: 4.2, u1: 5.2, v0: 0, v1: 2.1 }]);
    p.wall('sootyPlain', [o.x0, Z(o.z1)], [o.x1, Z(o.z1)], 0, H, 0.3, [{ u0: 2.4, u1: 3.6, v0: 1.0, v1: 2.1 }]);
    p.wall('sootyPlain', [o.x0, Z(o.z0)], [o.x0, Z(o.z1)], 0, H, 0.3);
    p.wall('sootyPlain', [o.x1, Z(o.z0)], [o.x1, Z(o.z1)], 0, H, 0.3);
    p.b('slate').quad([o.x0 - 0.3, H + 1.0, Z((o.z0 + o.z1) / 2)], [o.x1 + 0.3, H + 1.0, Z((o.z0 + o.z1) / 2)], [o.x1 + 0.3, H - 0.1, Z(o.z0 - 0.3)], [o.x0 - 0.3, H - 0.1, Z(o.z0 - 0.3)], [0, 0, 1, 1], 1);
    p.b('slate').quad([o.x0 - 0.3, H + 1.0, Z((o.z0 + o.z1) / 2)], [o.x1 + 0.3, H + 1.0, Z((o.z0 + o.z1) / 2)], [o.x1 + 0.3, H - 0.1, Z(o.z1 + 0.3)], [o.x0 - 0.3, H - 0.1, Z(o.z1 + 0.3)], [0, 0, 1, 1], 1);
    p.box('pane', [o.x0 + 1.8, 1.55, Z(o.z0 - 0.16)], [1.6, 1.1, 0.04]);
    p.box('sootyPlain', [o.x0 + 1.0, H + 1.2, Z((o.z0 + o.z1) / 2)], [0.5, 1.0, 0.5]);
    p.lantern([o.x0 + 4.7, 2.6, Z(o.z0 - 0.45)], 0.05, 5);
  }

  // A yard crane on its stone base, between Road 4 and the cart road: an iron post, a timber jib over the road,
  // the tie from the post's head to the jib's end, the chain and hook, and the winch.
  if (d.crane !== null) {
    const x = d.crane;
    const zc = 16.4;
    p.box('coping', [x, 0.3, Z(zc)], [1.8, 0.6, 1.8]);
    p.box('iron', [x, 2.4, Z(zc)], [0.4, 3.6, 0.4]);
    const tip: V3 = [x, 7.2, Z(12.4)];
    p.bar('timber', [x, 1.2, Z(zc - 0.25)], tip, 0.3);
    p.bar('iron', [x, 4.3, Z(zc)], tip, 0.08);
    p.bar('iron', tip, [x, 4.2, Z(12.4)], 0.04);
    p.box('iron', [x, 4.05, Z(12.4)], [0.2, 0.3, 0.06]);
    p.box('iron', [x + 0.45, 1.5, Z(zc)], [0.5, 0.6, 0.7]);
    p.bar('iron', [x + 0.75, 1.5, Z(zc - 0.3)], [x + 0.75, 1.2, Z(zc - 0.75)], 0.05);
  }

  // A cattle dock: a brick dock at wagon-floor height with a stone edge and a ramp down at its far end,
  // and limewashed rail pens behind it, gated on to the dock.
  if (d.cattleDock) {
    const [x0, x1] = d.cattleDock;
    const z0 = 15.0;
    const z1 = 17.2;
    p.box('platformWall', [(x0 + x1) / 2, DOCK_HEIGHT / 2, Z((z0 + z1) / 2)], [x1 - x0, DOCK_HEIGHT, z1 - z0]);
    p.box('flags', [(x0 + x1) / 2, DOCK_HEIGHT + 0.02, Z((z0 + z1) / 2)], [x1 - x0, 0.04, z1 - z0]);
    p.box('coping', [(x0 + x1) / 2, DOCK_HEIGHT + 0.04, Z(z0 + 0.25)], [x1 - x0, 0.08, 0.5]);
    p.b('flags').quad([x1, DOCK_HEIGHT + 0.04, Z(z0)], [x1 + 6, 0.02, Z(z0)], [x1 + 6, 0.02, Z(z1)], [x1, DOCK_HEIGHT + 0.04, Z(z1)], [0, 0, 1, 1], 1);
    const RAILS = [0.45, 0.85, 1.25];
    const rails = (a: [number, number], b: [number, number], y0: number) => {
      for (const h of RAILS) p.bar('white', [a[0], y0 + h, Z(a[1])], [b[0], y0 + h, Z(b[1])], 0.1, 0.05);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let u = 0; u <= len + 0.01; u += 2) {
        const t = u / len;
        p.box('white', [a[0] + (b[0] - a[0]) * t, y0 + 0.7, Z(a[1] + (b[1] - a[1]) * t)], [0.14, 1.4, 0.14]);
      }
    };
    // Along the dock's edge on the cart side, with a gate into each pen.
    const PEN = 8;
    const z2 = 21.0;
    for (let x = x0; x < x1 - 0.1; x += PEN) {
      const xe = Math.min(x + PEN, x1);
      rails([x, z1], [x + (xe - x) / 2 - 1, z1], DOCK_HEIGHT);
      rails([x + (xe - x) / 2 + 1, z1], [xe, z1], DOCK_HEIGHT);
      rails([x, z2], [xe, z2], 0);
      rails([x, z1], [x, z2], 0);
    }
    rails([x1, z1], [x1, z2], 0);
    p.lantern([x0 + 1, 3.4, Z(z1 + 0.2)], DOCK_HEIGHT, 6);
    p.box('iron', [x0 + 1, 1.7, Z(z1 + 0.2)], [0.12, 3.4, 0.12]);
  }

  // A country yard's lock-up shed: boarded, on its own short dock beside Road 4, a sliding door to the wagons.
  if (d.goodsShed === 'lockup') {
    const { x0, x1, dock, shed } = LOCKUP;
    p.box('platformWall', [(x0 + x1) / 2, DOCK_HEIGHT / 2, Z((dock.z0 + dock.z1) / 2)], [x1 - x0, DOCK_HEIGHT, dock.z1 - dock.z0]);
    p.box('coping', [(x0 + x1) / 2, DOCK_HEIGHT + 0.04, Z(dock.z0 + 0.25)], [x1 - x0, 0.08, 0.5]);
    const H = 3.4;
    p.box('boarding', [(shed.x0 + shed.x1) / 2, DOCK_HEIGHT + H / 2, Z((shed.z0 + shed.z1) / 2)], [shed.x1 - shed.x0, H, shed.z1 - shed.z0]);
    const top = DOCK_HEIGHT + H;
    const zc = (shed.z0 + shed.z1) / 2;
    for (const z of [shed.z0 - 0.5, shed.z1 + 0.5]) p.b('slate').quad([shed.x0 - 0.4, top + 1.3, Z(zc)], [shed.x1 + 0.4, top + 1.3, Z(zc)], [shed.x1 + 0.4, top - 0.1, Z(z)], [shed.x0 - 0.4, top - 0.1, Z(z)], [0, 0, 1, 1], 1);
    for (const x of [shed.x0, shed.x1]) p.b('boarding').quad([x, top, Z(shed.z0)], [x, top, Z(shed.z1)], [x, top + 1.3, Z(zc)], [x, top + 1.3, Z(zc)], [0, 0, 1, 1], 1);
    p.box('boxBrown', [(shed.x0 + shed.x1) / 2 - 1.5, DOCK_HEIGHT + 1.2, Z(shed.z0 - 0.04)], [2.6, 2.4, 0.06]);
    p.box('iron', [(shed.x0 + shed.x1) / 2 - 1, DOCK_HEIGHT + 2.5, Z(shed.z0 - 0.08)], [4.2, 0.08, 0.06]);
    p.box('boxBrown', [(shed.x0 + shed.x1) / 2 + 2, DOCK_HEIGHT + 1.2, Z(shed.z1 + 0.04)], [2.6, 2.4, 0.06]);
    p.lantern([(shed.x0 + shed.x1) / 2 - 1.5, DOCK_HEIGHT + 2.9, Z(shed.z0 - 0.3)], DOCK_HEIGHT, 5);
  }

  p.build(group);
  return group;
}

/** Lamp posts round a yard, so shunting can go on after dark. */
const YARD_LAMP = { height: 6.2, spacing: 45 };

/**
 * Tall iron lamp posts down the yard: a row between the main line and the
 * yard's first road, and another along the far side of the cart road.
 */
/**
 * The shed's water tank: a riveted iron tank on a brick tower, with a door
 * and windows in the tower (the pumps are inside), a ladder up to the tank's
 * rim and a lamp over the door.
 */
export function createWaterTower(t: { x: number; y: number; z: number; heading: number; length: number; width: number; height: number }): THREE.Group {
  const group = placed(t, 'water tower');
  const p = new Parts();
  const L = t.length / 2;
  const W = t.width / 2;
  const base = t.height - 3;
  const door: Opening = { u0: L - 0.7, u1: L + 0.7, v0: 0, v1: 2.4, arched: true };
  const windows = windowsAlong(t.length, 3, 3.2, 5.2, 0.9);
  p.wall('sootyPlain', [-L, -W], [L, -W], 0, base, 0.45, windows);
  p.wall('sootyPlain', [-L, W], [L, W], 0, base, 0.45, [door, ...windows.filter((w) => w.u1 < door.u0 || w.u0 > door.u1)]);
  p.wall('sootyPlain', [-L, -W], [-L, W], 0, base, 0.45);
  p.wall('sootyPlain', [L, -W], [L, W], 0, base, 0.45);
  // A stone string course under the tank, and the tank itself, with its panels' flanges.
  p.box('coping', [0, base + 0.1, 0], [t.length + 0.5, 0.2, t.width + 0.5]);
  p.box('iron', [0, base + 1.6, 0], [t.length + 0.3, 2.8, t.width + 0.3]);
  for (let x = -L; x <= L + 0.01; x += t.length / 6) for (const z of [-W - 0.2, W + 0.2]) p.box('iron', [x, base + 1.6, z], [0.08, 2.8, 0.1]);
  for (let z = -W; z <= W + 0.01; z += t.width / 4) for (const x of [-L - 0.2, L + 0.2]) p.box('iron', [x, base + 1.6, z], [0.1, 2.8, 0.08]);
  for (const y of [base + 0.95, base + 2.25]) p.box('iron', [0, y, 0], [t.length + 0.42, 0.08, t.width + 0.42]);
  // The water inside, nearly to the brim.
  p.box('coal', [0, base + 2.95, 0], [t.length, 0.04, t.width]);
  // A ladder up the end and a handrail round the rim.
  for (const z of [-0.25, 0.25]) p.bar('iron', [L + 0.4, 0, z], [L + 0.4, base + 3.4, z], 0.05);
  for (let y = 0.3; y < base + 3.2; y += 0.3) p.bar('iron', [L + 0.4, y, -0.25], [L + 0.4, y, 0.25], 0.03);
  p.lantern([L, 2.9, W + 0.45], 0, 4.5);
  p.build(group);
  return group;
}

export function createYardLamps(frame: SmallYard['frame'], dressing: YardDressing): THREE.Group {
  const group = placed(frame, 'yard lamps');
  const p = new Parts();
  const Z = (z: number) => -z;
  const post = (x: number, z: number) => {
    p.box('iron', [x, YARD_LAMP.height / 2, Z(z)], [0.16, YARD_LAMP.height, 0.16]);
    p.bar('iron', [x, YARD_LAMP.height - 0.6, Z(z) - 0.4], [x, YARD_LAMP.height - 0.6, Z(z) + 0.4], 0.04); // ladder bar
    p.lantern([x, YARD_LAMP.height + 0.3, Z(z)], 0.13, 8, 2.4);
  };
  const size = frame.size ?? SMALL_YARD;
  const J = yardJunctionX(size);
  // None over the trap siding, which angles across this row from T6.
  // None between the exit and a marshalling yard's engine siding, either: there's no room.
  const siding = (x: number) => size.roads > 4 && x > ENGINE_SIDING.pointsX - 5 && x < ENGINE_SIDING.end + 5;
  for (let x = 5 - size.neck; x <= J + 20; x += YARD_LAMP.spacing) if ((x < J - 150 || x > J - 85) && !siding(x)) post(x, -6.75);
  if (size.roads > 4) {
    // A marshalling yard: tall lamps along its far side, and among the roads beyond the ladder, where the shunters work at night.
    const far = (size.roads - 1) * YARD_ROAD_SPACING + 3.4;
    for (let x = 5 - size.neck; x <= size.roadsEnd; x += YARD_LAMP.spacing) post(x, far);
    p.build(group);
    return group;
  }
  // Along the far side of the cart road, from the lane in at the yard's end.
  for (let x = -85; x <= 262; x += YARD_LAMP.spacing) {
    if (dressing.goodsShed === 'large' && x > GOODS_SHED.x0 - 6 && x < GOODS_SHED.x1 + 6) continue;
    if (dressing.worksCrossing && x > dressing.worksCrossing[0] && x < dressing.worksCrossing[1]) continue;
    post(x, 21.6);
  }
  p.build(group);
  return group;
}

// ---- Level crossings -------------------------------------------------------------

/** A crossing's gates, hung from their posts: swing them between shut across the road and shut across the line. */
export interface CrossingGates {
  group: THREE.Group;
  /** 0: shut across the road, for a train; 1: across the line, the road open. */
  swing(open: number): void;
}

/**
 * The road over the line at a level crossing, and its lane into the yard:
 * setts, climbing to rail level over the tracks on timber decking laid along
 * the rails, flangeways left beside each rail. The gates are apart, to swing.
 */
export function createLevelCrossing(c: LevelCrossing, ground: (x: number, z: number) => number, canals: Array<{ path: Array<{ x: number; z: number }>; width: number }> = []): THREE.Group {
  const group = placed(c, `${c.name}`);
  const p = new Parts();
  const Z = (v: number) => -v;
  const W = 2 * c.gate;
  const RAIL_TOP = 0.32;
  const DECK = RAIL_TOP - 0.02;
  const TRACK_HALF = TRACK_SPACING / 2;
  const rails = [-TRACK_HALF, TRACK_HALF].flatMap((t) => [t - 0.7175, t + 0.7175]);
  const deckTo = TRACK_HALF + CROSSING_DECK;
  /** The road's height at v across the line, at u along it. */
  const lie = (u: number, v: number) => {
    const w = crossingToWorld(c, u, v);
    const g = ground(w.x, w.z) - c.y + 0.06;
    const a = Math.abs(v);
    if (a <= deckTo) return DECK;
    if (a >= deckTo + CROSSING_RAMP) return g;
    const k = (a - deckTo) / CROSSING_RAMP;
    return DECK + (g - DECK) * k;
  };
  // The decking: baulks along the rails, clear of each rail by a flangeway.
  for (let v = -deckTo; v < deckTo - 0.01; v += 0.3) {
    const mid = v + 0.15;
    if (rails.some((r) => Math.abs(mid - r) < 0.2)) continue;
    p.box('timber', [0, DECK - 0.06, Z(mid)], [W, 0.12, 0.27]);
  }
  // The road each side, out to where it meets the town's streets, or stops short of a canal's towpath.
  const wet = (v: number) => {
    const w = crossingToWorld(c, 0, v);
    return canals.some((k) => k.path.some((q) => Math.hypot(q.x - w.x, q.z - w.z) < k.width / 2 + 6 + c.gate));
  };
  for (const side of [1, -1]) {
    let reach = c.reach;
    for (let v = deckTo + CROSSING_RAMP; v < c.reach; v += 3) if (wet(side * v)) { reach = v - 3; break; }
    const across: number[] = [];
    for (let v = deckTo; v < reach; v += v < deckTo + CROSSING_RAMP ? CROSSING_RAMP / 3 : 3) across.push(v);
    across.push(reach);
    for (let i = 0; i + 1 < across.length; i++) {
      const v0 = side * across[i]!;
      const v1 = side * across[i + 1]!;
      p.bar('setts', [0, lie(0, v0) - 0.05, Z(v0)], [0, lie(0, v1) - 0.05, Z(v1)], W, 0.1);
    }
  }
  // The yard's lane, off the kerb on the yard side and in to the cart road.
  for (let u = c.gate - 0.3; u < c.lane.to; u += 3) {
    const u1 = Math.min(c.lane.to, u + 3);
    p.bar('setts', [u, lie(u, c.lane.v) - 0.05, Z(c.lane.v)], [u1, lie(u1, c.lane.v) - 0.05, Z(c.lane.v)], 0.1, c.lane.width);
  }
  // The gate posts, at the corners, just off the road.
  for (const su of [1, -1]) for (const sv of [1, -1]) {
    const y = lie(su * c.gate, sv * c.gate);
    p.box('white', [su * (c.gate + 0.18), y + 0.9, Z(sv * c.gate)], [0.3, 2.3, 0.3]);
    p.box('white', [su * (c.gate + 0.18), y + 2.1, Z(sv * c.gate)], [0.38, 0.1, 0.38]);
  }
  p.build(group);
  return group;
}

/** The four gates of a crossing, each hung at its corner: swing() moves them all. */
export function createCrossingGates(c: LevelCrossing, ground: (x: number, z: number) => number): CrossingGates {
  const group = placed(c, `${c.name} gates`);
  const L = c.gate;
  const leaves: Array<{ pivot: THREE.Group; road: number; turn: number }> = [];
  for (const su of [1, -1]) for (const sv of [1, -1]) {
    const pivot = new THREE.Group();
    const w = crossingToWorld(c, su * L, sv * L);
    pivot.position.set(su * L, Math.max(0.12, ground(w.x, w.z) - c.y + 0.12), sv * -L);
    const p = new Parts();
    // Stiles at each end, three rails, a brace up from the hinge's foot, and pales between: painted white,
    // with the red target in the middle, both faces.
    p.box('white', [0.05, 0.7, 0], [0.1, 1.4, 0.1]);
    p.box('white', [L - 0.1, 0.65, 0], [0.08, 1.3, 0.08]);
    for (const y of [0.15, 0.75, 1.32]) p.box('white', [L / 2, y, 0], [L - 0.1, y > 1 ? 0.12 : 0.09, 0.08]);
    p.bar('white', [0.12, 0.15, 0], [L - 0.2, 1.3, 0], 0.08, 0.07);
    for (let x = 0.3; x < L - 0.2; x += 0.22) p.box('white', [x, 0.73, 0], [0.04, 1.15, 0.03]);
    for (const face of [-1, 1]) {
      const disc = new THREE.CylinderGeometry(0.32, 0.32, 0.02, 20).rotateX(Math.PI / 2);
      p.b('red').add(disc, new THREE.Matrix4().makeTranslation(L / 2, 0.78, face * 0.06), 1);
      disc.dispose();
    }
    p.build(pivot);
    group.add(pivot);
    // Shut across the road, it points along the fence line towards the road's middle; across the line, along the kerb towards the line's.
    const road = Math.atan2(0, -su);
    const rail = Math.atan2(-sv, 0);
    let turn = rail - road;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    leaves.push({ pivot, road, turn });
  }
  const swing = (open: number) => {
    for (const l of leaves) {
      l.pivot.rotation.y = l.road + l.turn * open;
      l.pivot.updateMatrix();
    }
    group.updateMatrixWorld(true);
  };
  swing(1);
  return { group, swing };
}

// ---- Signal boxes ------------------------------------------------------------------

/** Height of the operating floor above the ground, m. */
const BOX_FLOOR = 3.2;
/** Height of the operating room, floor to eaves, m. */
const BOX_ROOM = 2.9;

/**
 * A signal box, built to one of two late-Victorian patterns, which one and
 * its size following from its name and its levers:
 *
 * - a timber box (the Midland's, taken on by the LMS): a brick locking
 *   room with round-headed windows on a blue-brick plinth, and over it a
 *   cream-and-brown timber operating room glazed on three sides in small
 *   panes, under a hipped slate roof with a stove pipe through it;
 * - a brick box (the North Western's): brick up to the cills of the
 *   operating room too, brick piers at its corners, and a gabled roof with
 *   fretted bargeboards and finials, and a brick chimney.
 *
 * Both have a stone string course at the floor, a walkway along the front
 * for cleaning the windows, the name board under the front windows, and
 * outside stairs up the back to a landing and the door, lit by a lamp.
 * The front (+z) faces the line.
 */
export function createSignalBoxBuilding(name: string, x: number, z: number, facingDeg = 0, levers = 20): THREE.Group {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const brickTop = hash % 5 < 2;
  // A lever every 4½ inches, and room at the ends: from about 6 m to 12 m.
  const W = Math.min(12, Math.max(6, 2.4 + levers * 0.115 + (hash % 3) * 0.4));
  const D = 3.6;
  const F = D / 2;
  const T = 0.34; // wall thickness
  const E = BOX_FLOOR + BOX_ROOM;
  const p = new Parts();

  // ---- The locking room ----------------------------------------------------------
  p.box('blueBrick', [0, 0.25, 0], [W + 0.12, 0.5, D + 0.12]);
  const arches = (len: number) => windowsAlong(len, 1.7, 0.9, 2.5, 0.8);
  p.wall('sootyPlain', [-W / 2, F - T / 2], [W / 2, F - T / 2], 0, BOX_FLOOR, T, arches(W));
  p.wall('sootyPlain', [W / 2, -F + T / 2], [-W / 2, -F + T / 2], 0, BOX_FLOOR, T, [{ u0: 0.7, u1: 1.6, v0: 0, v1: 2.1 }]);
  for (const sx of [-1, 1]) p.wall('sootyPlain', [(sx * W) / 2 - (sx * T) / 2, -F + T], [(sx * W) / 2 - (sx * T) / 2, F - T], 0, BOX_FLOOR, T, sx > 0 ? arches(D - 2 * T) : []);
  // Glass in the arched windows (the locking room's dark inside), and the door.
  for (const o of arches(W)) p.box('pane', [-W / 2 + (o.u0 + o.u1) / 2, (o.v0 + o.v1) / 2, F - T / 2], [o.u1 - o.u0, o.v1 - o.v0, 0.05]);
  for (const o of arches(D - 2 * T)) p.box('pane', [W / 2 - T / 2, (o.v0 + o.v1) / 2, -F + T + (o.u0 + o.u1) / 2], [0.05, o.v1 - o.v0, o.u1 - o.u0]);
  p.box('boxBrown', [W / 2 - 1.15, 1.05, -F + T / 2], [0.9, 2.1, 0.06]);
  // Stone cills under the arches, and the string course at the floor.
  for (const o of arches(W)) p.box('coping', [-W / 2 + (o.u0 + o.u1) / 2, o.v0 - 0.05, F + 0.04], [o.u1 - o.u0 + 0.2, 0.1, 0.12]);
  p.box('coping', [0, BOX_FLOOR - 0.08, 0], [W + 0.16, 0.18, D + 0.16]);

  // ---- The operating room ------------------------------------------------------------
  const cill = BOX_FLOOR + 0.95;
  const head = E - 0.4;
  if (brickTop) {
    // Brick to the cills, brick piers at the corners, brick at the back.
    p.box('sootyPlain', [0, (BOX_FLOOR + cill) / 2, F - T / 2], [W, cill - BOX_FLOOR, T]);
    for (const sx of [-1, 1]) {
      p.box('sootyPlain', [(sx * (W - T)) / 2, (BOX_FLOOR + cill) / 2, 0], [T, cill - BOX_FLOOR, D - 2 * T]);
      p.box('sootyPlain', [(sx * (W - 0.5)) / 2, (cill + E) / 2, F - 0.25], [0.5, E - cill, 0.5]);
    }
    p.wall('sootyPlain', [W / 2, -F + T / 2], [-W / 2, -F + T / 2], BOX_FLOOR, E, T, [{ u0: 0.4, u1: 1.3, v0: BOX_FLOOR, v1: BOX_FLOOR + 2.1 }]);
    p.box('boxBrown', [W / 2 - 0.85, BOX_FLOOR + 1.05, -F + T / 2], [0.9, 2.1, 0.06]);
    p.box('coping', [0, cill, F + 0.02], [W + 0.04, 0.1, 0.12]);
  } else {
    // Boarded below the windows in brown, framed in cream; boarded at the back.
    p.box('boxBrown', [0, (BOX_FLOOR + cill) / 2, F - 0.1], [W, cill - BOX_FLOOR, 0.12]);
    for (const sx of [-1, 1]) p.box('boxBrown', [(sx * (W - 0.12)) / 2, (BOX_FLOOR + cill) / 2, 0], [0.12, cill - BOX_FLOOR, D - 0.2]);
    p.box('boxBrown', [0, (BOX_FLOOR + E) / 2, -F + 0.1], [W, E - BOX_FLOOR, 0.12]);
    for (let u = -W / 2 + 0.4; u < W / 2 - 0.2; u += 0.45) p.box('boxCream', [u, (BOX_FLOOR + cill) / 2, F - 0.02], [0.06, cill - BOX_FLOOR - 0.1, 0.04]);
    p.box('boxCream', [0, cill, F - 0.02], [W, 0.1, 0.1]);
    for (const c of [-1, 1]) for (const sx of [-1, 1]) p.box('boxCream', [(sx * (W - 0.12)) / 2, (BOX_FLOOR + E) / 2, (c * (D - 0.12)) / 2], [0.16, E - BOX_FLOOR, 0.16]);
    p.box('boxCream', [W / 2 - 0.85, BOX_FLOOR + 1.05, -F + 0.15], [0.9, 2.1, 0.06]);
  }
  // The glazing: three sides, in sashes of small panes.
  const glassFrom = brickTop ? 0.5 : 0.12;
  const glazeFront = W - 2 * glassFrom;
  const glazeEnd = D - 0.5;
  p.box('boxGlass', [0, (cill + head) / 2, F - 0.12], [glazeFront, head - cill, 0.03]);
  for (const sx of [-1, 1]) p.box('boxGlass', [(sx * (W - 0.24)) / 2, (cill + head) / 2, 0.1], [0.03, head - cill, glazeEnd]);
  const bars = (along: number, at: (u: number, y: number, len: number, upright: boolean) => void) => {
    // Sashes about 0.9 m wide, each of four panes across and three up.
    const sashes = Math.max(1, Math.round(along / 0.9));
    for (let i = 0; i <= sashes * 4; i++) at(-along / 2 + (along * i) / (sashes * 4), (cill + head) / 2, head - cill, true);
    for (let j = 0; j <= 3; j++) at(0, cill + ((head - cill) * j) / 3, along, false);
  };
  bars(glazeFront, (u, y, len, upright) => p.box('white', [u, y, F - 0.1], upright ? [0.035, len, 0.05] : [len, 0.035, 0.05]));
  for (const sx of [-1, 1]) bars(glazeEnd, (u, y, len, upright) => p.box('white', [(sx * (W - 0.2)) / 2, y, 0.1 + u], upright ? [0.05, len, 0.035] : [0.05, 0.035, len]));
  // The frieze over the windows, under the eaves.
  p.box(brickTop ? 'sootyPlain' : 'boxCream', [0, (head + E) / 2, F - 0.1], [W, E - head, 0.14]);
  for (const sx of [-1, 1]) p.box(brickTop ? 'sootyPlain' : 'boxCream', [(sx * (W - 0.12)) / 2, (head + E) / 2, 0], [0.14, E - head, D]);
  p.box('boxBrown', [0, E + 0.02, 0], [W - 0.05, 0.06, D - 0.05]);

  // ---- The roof ------------------------------------------------------------------------
  const o = 0.5; // overhang
  const rx = W / 2 + o;
  const rz = F + o;
  const rise = rz * 0.75;
  const ridgeY = E + rise;
  if (brickTop) {
    // Gabled, the gables boarded in, with bargeboards and finials.
    const r = p.b('slate');
    r.quad([-rx, E, rz], [rx, E, rz], [rx, ridgeY, 0], [-rx, ridgeY, 0], [0, 0, 1, 1], 1);
    r.quad([rx, E, -rz], [-rx, E, -rz], [-rx, ridgeY, 0], [rx, ridgeY, 0], [0, 0, 1, 1], 1);
    for (const sx of [-1, 1]) {
      const gx = (sx * W) / 2;
      p.b('boxCream').tri([gx, E, F], [gx, E, -F], [gx, E + F * 0.75, 0], [0, 0, 1, 0, 0.5, 1], 1);
      for (const c of [-1, 1]) p.bar('boxBrown', [sx * rx, E - 0.05, c * rz], [sx * rx, ridgeY + 0.02, 0], 0.08, 0.32);
      p.bar('boxBrown', [sx * rx, ridgeY - 0.3, 0], [sx * rx, ridgeY + 0.9, 0], 0.09);
      p.box('boxBrown', [sx * rx, ridgeY + 0.95, 0], [0.16, 0.16, 0.16]);
    }
    p.box('ridge', [0, ridgeY + 0.05, 0], [2 * rx, 0.14, 0.2]);
    // The stove's chimney, through the back slope.
    p.box('sootyPlain', [-W / 2 + 1.2, ridgeY - 0.1, -1.0], [0.62, 2.0, 0.62]);
    p.box('coping', [-W / 2 + 1.2, ridgeY + 0.95, -1.0], [0.78, 0.12, 0.78]);
    p.box('ridge', [-W / 2 + 1.2, ridgeY + 1.2, -1.0], [0.2, 0.4, 0.2]);
  } else {
    // Hipped, a short ridge along the middle.
    const hx = Math.max(0.2, rx - rz);
    const r = p.b('slate');
    r.quad([-rx, E, rz], [rx, E, rz], [hx, ridgeY, 0], [-hx, ridgeY, 0], [0, 0, 1, 1], 1);
    r.quad([rx, E, -rz], [-rx, E, -rz], [-hx, ridgeY, 0], [hx, ridgeY, 0], [0, 0, 1, 1], 1);
    r.tri([rx, E, rz], [rx, E, -rz], [hx, ridgeY, 0], [0, 0, 1, 0, 0.5, 1], 1);
    r.tri([-rx, E, -rz], [-rx, E, rz], [-hx, ridgeY, 0], [0, 0, 1, 0, 0.5, 1], 1);
    p.box('ridge', [0, ridgeY + 0.04, 0], [2 * hx + 0.1, 0.12, 0.18]);
    for (const sx of [-1, 1]) p.bar('ridge', [sx * rx, E + 0.04, rz], [sx * hx, ridgeY + 0.04, 0], 0.12), p.bar('ridge', [sx * rx, E + 0.04, -rz], [sx * hx, ridgeY + 0.04, 0], 0.12);
    // A finial at each end of the ridge, and the stove pipe with its cowl.
    for (const sx of [-1, 1]) p.bar('iron', [sx * hx, ridgeY, 0], [sx * hx, ridgeY + 0.7, 0], 0.06);
    p.bar('iron', [-W / 2 + 1.2, E - 0.5, -0.9], [-W / 2 + 1.2, ridgeY + 0.9, -0.9], 0.18);
    p.box('iron', [-W / 2 + 1.2, ridgeY + 1.0, -0.9], [0.4, 0.08, 0.4]);
  }
  // The fascia boards round the eaves.
  p.box('boxBrown', [0, E - 0.08, rz], [2 * rx, 0.2, 0.04]);
  p.box('boxBrown', [0, E - 0.08, -rz], [2 * rx, 0.2, 0.04]);
  if (!brickTop) for (const sx of [-1, 1]) p.box('boxBrown', [sx * rx, E - 0.08, 0], [0.04, 0.2, 2 * rz]);

  // ---- The walkway along the front, for cleaning the windows --------------------------
  const walk = BOX_FLOOR - 0.05;
  p.box('timber', [0, walk, F + 0.32], [W + 0.4, 0.06, 0.6]);
  for (let u = -W / 2; u <= W / 2 + 0.01; u += W / Math.max(2, Math.round(W / 1.8))) {
    p.bar('white', [u, walk - 0.55, F + 0.02], [u, walk, F + 0.55], 0.05);
    p.bar('white', [u, walk, F + 0.6], [u, walk + 1.0, F + 0.6], 0.04);
  }
  p.bar('white', [-W / 2 - 0.2, walk + 1.0, F + 0.6], [W / 2 + 0.2, walk + 1.0, F + 0.6], 0.04);

  // ---- The stairs up the back to the landing and the door ------------------------------
  const doorX = W / 2 - 0.85;
  const landing = { x0: doorX - 0.7, x1: W / 2 + 0.1, z0: -F - 1.15, z1: -F };
  p.box('timber', [(landing.x0 + landing.x1) / 2, BOX_FLOOR - 0.06, (landing.z0 + landing.z1) / 2], [landing.x1 - landing.x0, 0.1, landing.z1 - landing.z0]);
  for (const [lx, lz] of [[landing.x0, landing.z0], [landing.x1, landing.z0]] as const) p.bar('timber', [lx, 0, lz], [lx, BOX_FLOOR, lz], 0.14);
  const steps = 16;
  const going = 0.24;
  const top = landing.x0;
  const foot = top - steps * going;
  const sz = (landing.z0 + landing.z1) / 2;
  for (let i = 0; i < steps; i++) {
    const y = (BOX_FLOOR * (i + 1)) / (steps + 1);
    p.box('timber', [foot + (i + 0.5) * going, y, sz], [going + 0.03, 0.05, 0.9]);
  }
  for (const c of [-1, 1]) {
    p.bar('timber', [foot, 0, sz + c * 0.48], [top, BOX_FLOOR - 0.06, sz + c * 0.48], 0.06, 0.25);
  }
  // The handrails: up the stairs on the open side, and round the landing.
  const open = landing.z0 + 0.05;
  p.bar('white', [foot, 0.95, open], [top, BOX_FLOOR + 0.95, open], 0.045);
  for (let i = 0; i <= 4; i++) {
    const u = foot + ((top - foot) * i) / 4;
    const y = (BOX_FLOOR * (u - foot)) / (top - foot);
    p.bar('white', [u, y, open], [u, y + 0.95, open], 0.04);
  }
  p.bar('white', [top, BOX_FLOOR + 0.95, open], [landing.x1, BOX_FLOOR + 0.95, open], 0.045);
  p.bar('white', [landing.x1, BOX_FLOOR + 0.95, open], [landing.x1, BOX_FLOOR + 0.95, landing.z1], 0.045);
  for (const [lx, lz] of [[landing.x1, open], [landing.x1, (open + landing.z1) / 2]] as const) p.bar('white', [lx, BOX_FLOOR, lz], [lx, BOX_FLOOR + 0.95, lz], 0.04);
  // A lamp over the door.
  p.lantern([doorX, BOX_FLOOR + 2.35, -F - 0.3], 0.05, 3.5, 1.2, OIL);

  const g = new THREE.Group();
  g.name = `signal box:${name}`;
  p.build(g);

  // The name board on the front, under the windows.
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1d1d1d';
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = '#efe8d6';
  ctx.font = 'bold 38px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 256, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const boardWidth = Math.min(W - 0.8, 5.6);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(boardWidth, boardWidth / 8), new THREE.MeshBasicMaterial({ map: texture }));
  board.position.set(0, (BOX_FLOOR + cill) / 2 + 0.02, F + (brickTop ? 0.02 : 0.05));
  g.add(board);

  g.position.set(x, 0, z);
  g.rotation.y = THREE.MathUtils.degToRad(facingDeg);
  return g;
}

// ---- Platelayers' huts -----------------------------------------------------------

/** A hut's stove pipe or chimney top: above the ground, and along and back from its middle, m. */
const FLUE = { x: 1.25, y: 3.35, z: -0.75 };

/** Where a hut's stove smokes. */
export function hutVent(h: PlatelayersHut): Vent {
  const [c, s] = [Math.cos(h.facing), Math.sin(h.facing)];
  return { x: h.x + FLUE.x * c + FLUE.z * s, z: h.z - FLUE.x * s + FLUE.z * c, y: h.y + FLUE.y, radius: 0.12, plume: 'stove' };
}

/**
 * A platelayers' hut, its front (+z) to the line: of old sleepers stood on
 * end and tarred, under a felted pent roof with a stove pipe; of brick, with
 * a slate roof and a chimney; or of concrete panels between posts, as the
 * LMS cast them. A door and one small window, a bench outside, and the
 * gang's things about it: sleepers, coal for the stove, a barrow.
 */
function createHut(h: PlatelayersHut): THREE.Group {
  const rng = mulberry32(h.seed);
  const p = new Parts();
  const { length: L, depth: D } = HUT;
  const [x0, x1, F] = [-L / 2, L / 2, D / 2];
  const eaves = 2.15;
  const door = { u0: 0.45, u1: 1.25, v0: 0, v1: 1.85 };
  const pane = { u0: 2.05, u1: 2.75, v0: 1.05, v1: 1.65 };
  const doorX = x0 + (door.u0 + door.u1) / 2;
  const paneX = x0 + (pane.u0 + pane.u1) / 2;
  const trim: Key = h.style === 'sleeper' ? 'timber' : rng() < 0.5 ? 'boxBrown' : 'boxCream';
  p.box('setts', [0, 0.02, 0.1], [L + 0.5, 0.16, D + 0.9]);

  if (h.style === 'sleeper') {
    // Sleepers on end, each its own width and a little out of line, and boards over the joints inside.
    const post = (x: number, z: number, high: number, turn: number) => p.box(rng() < 0.6 ? 'boarding' : 'timber', [x, high / 2, z], [0.25 + rng() * 0.02, high, 0.13 + rng() * 0.03], turn);
    const rise = 0.4;
    for (let x = x0 + 0.13; x < x1; x += 0.262) {
      const u = x - x0;
      post(x, -F, eaves - 0.02, 0);
      if (u > door.u0 - 0.05 && u < door.u1 + 0.05) continue;
      if (u > pane.u0 - 0.05 && u < pane.u1 + 0.05) {
        p.box('boarding', [x, pane.v0 / 2, F], [0.26, pane.v0, 0.14]);
        p.box('boarding', [x, (pane.v1 + eaves + rise) / 2, F], [0.26, eaves + rise - pane.v1, 0.14]);
      } else post(x, F, eaves + rise, 0);
    }
    p.box('boarding', [doorX, (door.v1 + eaves + rise) / 2, F], [door.u1 - door.u0 + 0.3, eaves + rise - door.v1, 0.14]);
    for (const x of [x0, x1]) for (let z = -F + 0.15; z < F; z += 0.262) post(x, z, eaves + rise * ((z + F) / D), Math.PI / 2);
    // The roof falls away from the line: boards, felt and battens.
    const tilt = Math.atan2(rise, D);
    const g = new THREE.BoxGeometry(L + 0.5, 0.07, D + 0.7).applyMatrix4(new THREE.Matrix4().makeRotationX(-tilt));
    p.b('coal').add(g, new THREE.Matrix4().makeTranslation(0, eaves + rise / 2 + 0.06, 0), 1);
    for (let x = x0; x <= x1 + 0.01; x += L / 4) p.bar('timber', [x, eaves + 0.02, -F - 0.3], [x, eaves + rise + 0.16, F + 0.3], 0.05);
  } else {
    const wall: Key = h.style === 'brick' ? 'sootyPlain' : 'concrete';
    const T = 0.2;
    p.wall(wall, [x0, F - T / 2], [x1, F - T / 2], 0, eaves, T, [door, pane]);
    p.wall(wall, [x1, -F + T / 2], [x0, -F + T / 2], 0, eaves, T);
    const pitch = h.style === 'brick' ? 0.95 : 0.6;
    for (const x of [x0 + T / 2, x1 - T / 2]) {
      // Gabled ends.
      const s = new THREE.Shape();
      s.moveTo(0, -FOOT);
      s.lineTo(D, -FOOT);
      s.lineTo(D, eaves);
      s.lineTo(D / 2, eaves + pitch);
      s.lineTo(0, eaves);
      s.closePath();
      p.shape(wall, s, [x, -F], [x, F], T, tileOf(wall));
    }
    if (h.style === 'concrete') {
      // The posts the panels drop between, and the panels' joints.
      for (const x of [x0, x0 + 1.35, x1 - 0.95, x1]) for (const z of [-F, F]) p.box('coping', [x, eaves / 2, z], [0.16, eaves, 0.2]);
      for (const v of [0.45, 0.9, 1.35, 1.8]) p.box('platformWall', [0, v, -F - 0.005], [L - 0.1, 0.02, 0.02]);
    }
    const slope = Math.atan2(pitch, D / 2);
    const len = Math.hypot(pitch, D / 2) + 0.28;
    for (const e of [-1, 1]) {
      const g = new THREE.BoxGeometry(L + 0.36, 0.08, len).applyMatrix4(new THREE.Matrix4().makeRotationX(e * slope));
      p.b('slate').add(g, new THREE.Matrix4().makeTranslation(0, eaves + pitch / 2 - 0.02, (e * D) / 4 + e * 0.08), 1);
    }
    p.bar('ridge', [x0 - 0.18, eaves + pitch + 0.05, 0], [x1 + 0.18, eaves + pitch + 0.05, 0], 0.14, 0.14);
  }
  // The stove's flue.
  if (h.style === 'brick') {
    p.box('sootyPlain', [FLUE.x, 2.3, FLUE.z], [0.5, 1.9, 0.5]);
    p.box('ridge', [FLUE.x, 3.28, FLUE.z], [0.2, 0.3, 0.2]);
  } else {
    p.bar('iron', [FLUE.x, 1.8, FLUE.z], [FLUE.x, FLUE.y - 0.1, FLUE.z], 0.12);
    p.box('iron', [FLUE.x, FLUE.y - 0.04, FLUE.z], [0.22, 0.05, 0.22]);
  }
  // The door, left ajar as often as not, and the window.
  const ajar = rng() < 0.45 ? 0.5 + rng() * 0.6 : 0;
  const w = door.u1 - door.u0;
  p.box('coal', [doorX, door.v1 / 2, F - 0.14], [w, door.v1, 0.03]);
  p.box(trim, [x0 + door.u0 + (Math.cos(ajar) * w) / 2, door.v1 / 2, F + 0.04 + (Math.sin(ajar) * w) / 2], [w, door.v1 - 0.06, 0.05], -ajar);
  p.box('pane', [paneX, (pane.v0 + pane.v1) / 2, F - 0.02], [pane.u1 - pane.u0, pane.v1 - pane.v0, 0.04]);
  for (const v of [pane.v0, pane.v1]) p.box(trim, [paneX, v, F + 0.05], [pane.u1 - pane.u0 + 0.14, 0.07, 0.1]);
  for (const u of [pane.u0, (pane.u0 + pane.u1) / 2, pane.u1]) p.box(trim, [x0 + u, (pane.v0 + pane.v1) / 2, F + 0.04], [0.05, pane.v1 - pane.v0, 0.07]);

  // A bench under the window: a sleeper on two blocks.
  p.box('timber', [paneX + 0.1, 0.44, F + 0.36], [1.5, 0.09, 0.26]);
  for (const dx of [-0.5, 0.7]) p.box('boarding', [paneX + dx, 0.2, F + 0.36], [0.2, 0.4, 0.24]);
  // Off one end, sleepers stacked for use; off the other, the stove's coal, and tools against the wall.
  const end = rng() < 0.5 ? 1 : -1;
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 4; i++) {
      if (j === 2 && i > 1) continue;
      p.box(rng() < 0.5 ? 'timber' : 'boarding', [end * 4.4 + (rng() - 0.5) * 0.15, 0.1 + j * 0.15, -0.55 + i * 0.32], [2.6, 0.13, 0.25], (rng() - 0.5) * 0.06);
    }
  const heap = new THREE.ConeGeometry(0.6, 0.45, 8);
  p.b('coal').add(heap, new THREE.Matrix4().makeTranslation(-end * (L / 2 + 0.8), 0.24, -0.5), 1);
  for (let i = 0; i < 3; i++) p.bar('timber', [-end * (L / 2 + 0.45), 0.08, 0.3 + i * 0.22], [-end * (L / 2 + 0.1), 1.45, 0.25 + i * 0.22], 0.035);
  // Spare rails' chairs in a pile.
  for (let i = 0; i < 7; i++) p.box('iron', [end * (L / 2 + 0.65) + (rng() - 0.5) * 0.6, 0.1 + (i > 4 ? 0.14 : 0), 0.85 + (rng() - 0.5) * 0.4], [0.36, 0.14, 0.18], rng() * 3);

  const group = new THREE.Group();
  p.build(group);
  group.position.set(h.x, h.y, h.z);
  group.rotation.y = h.facing;
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return group;
}

export function createPlatelayersHuts(huts: PlatelayersHut[]): Chunked {
  return new Chunked('platelayers huts', huts, (list) => list.map((i) => createHut(huts[i]!)), 160, 800, 1400);
}
