import * as THREE from 'three/webgpu';
import { float, Fn, materialColor, materialEmissive, materialReference, materialRoughness, min, mix, normalWorld, positionLocal, positionWorld, smoothstep, vec2, vec3, vec4 } from 'three/tsl';
import { smoothNoise } from './noise';
import { BARCLAY_0_4_0ST, FOOT, INCH, LARGE_PRAIRIE, PANNIER, TOAD, parseWorksEngine, type Cargo, type Coupling, type Link, type Railway, type Vehicle, type VehicleEnd, type VehicleSpec } from '../sim';
import { RAIL_TOP } from './trackMesh';
import { glowAtNight, haloSprite, lampLight, OIL } from './lighting';
import { tenderPlate } from './cabFinish';
import {
  cabNumberPlate,
  coachLettering,
  containerSide,
  engineLettering,
  goodsVanSide,
  namePlate,
  parseLabel,
  passengerVanSide,
  smokeboxPlate,
  vanLettering,
  wagonColour,
  wagonSide,
  type EngineLining,
  type ParcelsVan,
  worksLivery,
  worksTankSide,
} from './livery';
import { BOILER_TILE, boilerNormal, normalMap, planksNormal, PLATE_TILE, plateNormal, scaleBoxUVs, scaleCylinderUVs, scaleShapeUVs, wagonSideNormal } from './surfaceDetail';

/**
 * Grey-box models of the rolling stock. Each vehicle is a group in its own
 * frame: +x towards its front, +z to its right, y up from rail level, with
 * the origin on the centre line midway between the buffer faces.
 */

const BUFFER_HEIGHT = 3 * FOOT + 5 * INCH; // above rail
const BUFFER_SPREAD = (5 * FOOT + 8.5 * INCH) / 2; // half the buffer centres
const BUFFER_LENGTH = 1 * FOOT + 6 * INCH;
const WHEEL_GAUGE_HALF = 0.75;

/**
 * Every rolling-stock material, so the sky can be reflected in them all: a
 * black engine shows its shape mostly by its sheen.
 */
const stockMaterials = new Set<THREE.MeshStandardMaterial>();
const environment = { map: null as THREE.Texture | null, intensity: 1 };
/** Reflect the sky in `m`, as the rolling stock does (water, too). */
export function reflectSky<M extends THREE.MeshStandardMaterial>(m: M): M {
  return register(m, false);
}
function register<M extends THREE.MeshStandardMaterial>(m: M, dirty = true): M {
  if (dirty) weather(m);
  stockMaterials.add(m);
  m.envMap = environment.map;
  m.envMapIntensity = environment.intensity;
  return m;
}

/** Reflect map (a prefiltered environment) in the rolling stock, now and in all made from now on. */
export function setStockEnvironment(map: THREE.Texture, intensity: number): void {
  environment.map = map;
  environment.intensity = intensity;
  for (const m of stockMaterials) {
    m.envMap = map;
    m.envMapIntensity = intensity;
    m.needsUpdate = true;
  }
}

/** Scale the sky's reflection in the stock, as the sky darkens. */
export function setStockReflection(intensity: number): void {
  if (Math.abs(intensity - environment.intensity) < 0.005) return;
  environment.intensity = intensity;
  for (const m of stockMaterials) m.envMapIntensity = intensity;
}

/**
 * Working grime on the stock, in the shader, in each vehicle's own frame so
 * it travels with it: brake dust and road dirt heaviest low down, soot and
 * ash settled on everything facing up, rain streaks running down the sides,
 * and blotches where it's been wiped or not. Grimy parts lose their sheen.
 */
function weather(m: THREE.MeshStandardMaterial): void {
  const p = positionLocal;
  const low = float(1).sub(smoothstep(0.3, 2.2, p.y)).mul(0.4);
  const tops = smoothstep(0.55, 0.95, normalWorld.y).mul(0.35);
  const streaks = smoothstep(0.15, 0.7, smoothNoise(vec2(p.x.add(p.z), p.y.mul(0.07)), 0.2, 0)).mul(0.18);
  const blotch = smoothstep(0, 0.6, smoothNoise(vec2(p.x.add(p.z.mul(0.6)), p.y.add(p.z.mul(0.8))), 1.25, 1)).mul(0.14);
  const amount = min(low.add(tops).add(streaks).add(blotch), 0.6);
  // Linear colours: soot near black, brake dust a dark rusty brown.
  const dirt = mix(vec3(0.012, 0.011, 0.01), vec3(0.04, 0.026, 0.017), float(1).sub(smoothstep(0.3, 1.5, p.y)));
  const nodes = m as unknown as { colorNode: unknown; roughnessNode: unknown };
  // A painted map (lettering, a coach side) brings its own alpha. Some are
  // given their map after this, so look when the shader is built. Materials
  // whose shaders come out the same share one program, so the map and colour
  // are read from whichever material is drawing, not baked in from this one
  // (else every decal of a kind shows the first one's lettering).
  const albedo = () =>
    Fn(() => {
      const map = materialReference('map', 'texture') as unknown as ReturnType<typeof vec4>;
      const tint = materialReference('color', 'color') as unknown as ReturnType<typeof vec3>;
      const base = m.map ? map.mul(vec4(tint, 1)) : vec4(materialColor, 1);
      return vec4(mix(base.rgb, dirt, amount), base.a);
    })();
  nodes.colorNode = albedo();
  nodes.roughnessNode = mix(materialRoughness, float(0.92), amount.mul(1.2));
  // At night, the light of the lamps it passes falls on it (and any glow of its own, a coach's windows, shows still).
  (m as unknown as { emissiveNode: unknown }).emissiveNode = materialEmissive.add(lampLight(positionWorld, normalWorld, albedo().rgb));
}

const mat = (color: number, roughness = 0.9, metalness = 0) => register(new THREE.MeshStandardMaterial({ color, roughness, metalness }));

/** Molten, or red hot: seen by its own light. */
function glowing(colour: number, strength: number): THREE.MeshStandardMaterial {
  const m = mat(0x2a0f06, 1);
  m.emissive.setHex(colour);
  m.emissiveIntensity = strength;
  return m;
}

const MATERIALS = {
  black: mat(0x161514, 0.7, 0.2),
  ironwork: mat(0x1f1c19, 0.85),
  wheel: mat(0x2a2522, 0.6, 0.4),
  tyre: mat(0x8d877e, 0.35, 0.8),
  bufferHead: mat(0x9a948a, 0.4, 0.7),
  coal: mat(0x0c0b0b, 0.95),
  /** Rails, new from the mill, carried on a bolster. */
  rails: mat(0x4a4138, 0.6, 0.5),
  /** A wagon sheet: tarred canvas, roped down. */
  sheet: mat(0x24271f, 0.8),
  timber: mat(0x9a7b55, 0.85),
  bricks: mat(0x8a3e2c, 0.95),
  stone: mat(0x7a766e, 0.95),
  scrap: mat(0x5b3b28, 0.7, 0.4),
  dirt: mat(0x3a3733, 1),
  ash: mat(0x77736c, 1),
  ore: mat(0x5e2c1c, 1),
  /** An ingot mould, and a ladle: thick cast iron, scaled and splashed. */
  castIron: mat(0x35302c, 0.95, 0.1),
  iron: glowing(0xffa040, 3.2),
  slag: glowing(0xff5a1c, 2.4),
  ingot: glowing(0xe8380f, 1.3),
  van: mat(0x55524d, 0.9),
  roof: mat(0x3b3936, 0.9),
  bufferBeam: mat(0x8c2218, 0.7),
  brass: mat(0xb08a3e, 0.35, 0.8),
  coupling: mat(0x272320, 0.6, 0.5),
  rod: mat(0x77726a, 0.35, 0.85),
  /** Engine plating: riveted, lapped at the seams. */
  plate: withNormals(mat(0x1a1918, 0.5, 0.2), plateNormal(), 0.8),
  /** The boiler's clothing, banded. */
  boiler: withNormals(mat(0x1a1918, 0.45, 0.25), boilerNormal(), 1),
};
MATERIALS.van.normalMap = planksNormal('vertical');

/** An engine's paint: plain or lined black, or (on the express engines) crimson lake. */
interface Paint {
  plate: THREE.MeshStandardMaterial;
  boiler: THREE.MeshStandardMaterial;
}
const BLACK_PAINT: Paint = { plate: MATERIALS.plate, boiler: MATERIALS.boiler };
const CRIMSON_PAINT: Paint = {
  plate: withNormals(mat(0x5a1614, 0.45, 0.15), plateNormal(), 0.8),
  boiler: withNormals(mat(0x5a1614, 0.4, 0.2), boilerNormal(), 1),
};
/** Brunswick green, as Swindon turned its engines out: middle chrome green over the plating and the clothing alike. */
const GREEN_PAINT: Paint = {
  plate: withNormals(mat(0x1f3d25, 0.45, 0.15), plateNormal(), 0.8),
  boiler: withNormals(mat(0x1f3d25, 0.4, 0.2), boilerNormal(), 1),
};
const COPPER = mat(0xc98258, 0.28, 0.85);
/** The paint each style of engine is in. */
const PAINTS: Record<TenderEngineDesign['paint'], Paint> = { black: BLACK_PAINT, crimson: CRIMSON_PAINT, green: GREEN_PAINT };
/** A works engine's paint, one per colour: plating and clothing with the same rivets and bands as the railway's. */
const worksPaints = new Map<number, Paint>();
function worksPaint(colour: number): Paint {
  let p = worksPaints.get(colour);
  if (!p) {
    p = {
      plate: withNormals(mat(colour, 0.5, 0.15), plateNormal(), 0.8),
      boiler: withNormals(mat(colour, 0.45, 0.2), boilerNormal(), 1),
    };
    worksPaints.set(colour, p);
  }
  return p;
}
/** The paint the engine being built is in: the engine-building parts take their plating and clothing from it. */
let paint: Paint = BLACK_PAINT;
function inPaint<T>(p: Paint, build: () => T): T {
  const was = paint;
  paint = p;
  try {
    return build();
  } finally {
    paint = was;
  }
}

function withNormals<M extends THREE.MeshStandardMaterial>(m: M, map: THREE.Texture, strength: number): M {
  m.normalMap = map;
  m.normalScale.set(strength, strength);
  return m;
}

/** A box of riveted engine plating. */
const plated = (l: number, h: number, w: number, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(l, h, w), PLATE_TILE), paint.plate);
  mesh.position.set(x, y, z);
  return mesh;
};

/** A banded boiler barrel along x. */
const boilerX = (r: number, l: number, x: number, y: number, segments = 28) => {
  const mesh = new THREE.Mesh(scaleCylinderUVs(new THREE.CylinderGeometry(r, r, l, segments), BOILER_TILE), paint.boiler);
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set(x, y, 0);
  return mesh;
};

/**
 * A painted panel laid over a vehicle's side: `length` by `height`, centred
 * at (x, y), on the +z side at `z` (and its mirror on -z, turned to read
 * the right way from outside). Each side gets its own canvas from `paint`.
 */
function decal(g: THREE.Group, paint: (side: number) => THREE.Texture, length: number, height: number, x: number, y: number, z: number, sides = [-1, 1]): void {
  for (const side of sides) {
    const m = register(new THREE.MeshStandardMaterial({ map: paint(side), transparent: true, roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.depthWrite = false;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(length, height), m);
    if (side < 0) plane.rotation.y = Math.PI;
    plane.position.set(x, y, side * z);
    g.add(plane);
  }
}

const box = (l: number, h: number, w: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(l, h, w), m);
  mesh.position.set(x, y, z);
  return mesh;
};

const cylinderX = (r: number, l: number, m: THREE.Material, x = 0, y = 0, z = 0, segments = 20) => {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, segments), m);
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
};

export interface VehicleView {
  vehicle: Vehicle;
  root: THREE.Group;
  /** Spinning parts, one per axle. */
  wheelsets: THREE.Group[];
  /** How fast each axle turns relative to the driving wheels (carrying wheels are smaller). */
  wheelScale: number[];
  load: THREE.Object3D | null;
  /** A ladle's pot, that tips by itself with what's in it; and what's running out of it as it does. */
  pot: { group: THREE.Object3D; pour: THREE.Object3D } | null;
  /** Moves the rods to suit the coupled wheels' angle. */
  motion: ((angle: number) => void) | null;
  /** Something about it's worked or moved by others (the cab, and what's in it): never left as it was. */
  live: boolean;
  /** As it was last drawn, so one that's just as it was can be left alone. */
  drawn: { at: object | null; wheelTravel: number; tilt: number; load: number; cargo: Cargo | null };
}

// ---- Wheels -------------------------------------------------------------------

/**
 * Engines run on spoked wheels, coaches on solid (Mansell-pattern) discs and
 * wagons on three-hole discs. Wheel geometry lies in the xy plane, its axle
 * along z, and is shared between every wheel of the same kind.
 */
type WheelStyle = 'spoked' | 'disc' | 'holed';

/** Quartered cranks: the right-hand (+z) crank leads the left by 90°. */
export const CRANK_PHASE = { [-1]: 0, [1]: Math.PI / 2 } as Record<number, number>;
/** Crank throw: half the 26 in stroke of both engines' cylinders. */
const CRANK_THROW = 13 * INCH;
const TYRE_DEPTH = 0.15;
/** The flange on the inner edge of each tyre: how far it stands proud of the tread, and how thick it is, m. */
const FLANGE_DEPTH = 0.03;
const FLANGE_THICKNESS = 0.028;

/** A flat shape extruded `depth` along z, centred on z = 0. */
function slab(shape: THREE.Shape, depth: number, curveSegments = 32): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments });
  g.translate(0, 0, -depth / 2);
  return g;
}

const annulus = (outer: number, inner: number, from = 0, to = Math.PI * 2): THREE.Shape => {
  const s = new THREE.Shape();
  if (to - from >= Math.PI * 2 - 1e-9) {
    s.absarc(0, 0, outer, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
    s.holes.push(hole);
  } else {
    s.absarc(0, 0, outer, from, to, false);
    s.absarc(0, 0, inner, to, from, true);
    s.closePath();
  }
  return s;
};

/** One geometry of several, for a single draw call. Positions and normals only. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const count = flat.reduce((n, p) => n + p.attributes.position!.count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  let at = 0;
  for (const p of flat) {
    position.set(p.attributes.position!.array as Float32Array, at);
    normal.set(p.attributes.normal!.array as Float32Array, at);
    at += p.attributes.position!.count * 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  for (const p of [...parts, ...flat]) p.dispose();
  return g;
}

const wheelGeometries = new Map<string, THREE.BufferGeometry>();

/**
 * A wheel. `weightAt`: on a coupled wheel, the angle of its balance weight
 * (opposite the crank), and the crank boss goes opposite that.
 */
function wheelGeometry(radius: number, style: WheelStyle, weightAt: number | null): THREE.BufferGeometry {
  const key = `${radius.toFixed(3)}:${style}:${weightAt?.toFixed(3) ?? '-'}`;
  const cached = wheelGeometries.get(key);
  if (cached) return cached;
  // A good solid tyre: deep across the face, and wide.
  const rimInner = radius * 0.82;
  const parts = [slab(annulus(radius, rimInner), TYRE_DEPTH)];
  // The rim's outer edge, chamfered off a little proud of the face.
  parts.push(slab(annulus(radius - 0.012, rimInner - 0.015), TYRE_DEPTH + 0.03));
  const hub = new THREE.CylinderGeometry(radius * 0.19, radius * 0.22, 0.16, 20);
  hub.rotateX(Math.PI / 2);
  parts.push(hub);
  if (style === 'spoked') {
    // Roughly the spoke counts of the day: 18 on a 5 ft 9 in wheel, 15 on 4 ft 7 in, 10 on a bogie wheel.
    const n = Math.max(8, Math.round(radius * 21));
    const inner = radius * 0.18;
    const length = rimInner - inner + 0.02;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // Spokes taper outwards; a box with its outer face narrowed does that.
      const spoke = new THREE.BoxGeometry(length, Math.max(0.045, radius * 0.075), 0.06);
      const p = spoke.attributes.position!;
      for (let j = 0; j < p.count; j++) if (p.getX(j) > 0) p.setY(j, p.getY(j) * 0.6);
      spoke.computeVertexNormals();
      spoke.translate(inner + length / 2, 0, 0);
      spoke.rotateZ(a);
      parts.push(spoke);
    }
  } else {
    const disc = new THREE.Shape();
    disc.absarc(0, 0, rimInner + 0.01, 0, Math.PI * 2, false);
    if (style === 'holed') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
        const hole = new THREE.Path();
        hole.absarc(Math.cos(a) * radius * 0.52, Math.sin(a) * radius * 0.52, radius * 0.15, 0, Math.PI * 2, true);
        disc.holes.push(hole);
      }
    }
    parts.push(slab(disc, 0.05));
    // A raised ring where the disc meets the tyre, so a disc wheel isn't featureless.
    parts.push(slab(annulus(rimInner + 0.01, rimInner - 0.04), 0.09));
  }
  if (weightAt !== null) {
    // The crescent balance weight filling the spokes opposite the crank.
    const span = 0.75;
    parts.push(slab(annulus(rimInner + 0.01, radius * 0.5, weightAt - span / 2, weightAt + span / 2), 0.09, 12));
    const boss = new THREE.CylinderGeometry(0.12, 0.14, 0.14, 16);
    boss.rotateX(Math.PI / 2);
    boss.translate(Math.cos(weightAt + Math.PI) * CRANK_THROW, Math.sin(weightAt + Math.PI) * CRANK_THROW, 0);
    parts.push(boss);
  }
  const g = merge(parts);
  wheelGeometries.set(key, g);
  return g;
}

/** Marks a mesh whose geometry other views share, so disposing a view leaves it be. */
const shared = <T extends THREE.Mesh>(m: T): T => {
  m.userData.sharedGeometry = true;
  return m;
};

const AXLE = new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8).rotateX(Math.PI / 2);

/** The flange, a ring a little bigger than the tread, by radius. */
const flanges = new Map<string, THREE.BufferGeometry>();
function flangeGeometry(radius: number): THREE.BufferGeometry {
  const key = radius.toFixed(3);
  let g = flanges.get(key);
  if (!g) flanges.set(key, (g = slab(annulus(radius + FLANGE_DEPTH, radius - 0.04), FLANGE_THICKNESS, 48)));
  return g;
}

/**
 * A pair of wheels on their axle. For coupled wheels, `pinLength` is how far
 * each crank pin stands out from the wheel face: longer where a connecting
 * rod drives it outside the coupling rod.
 */
function wheelset(radius: number, style: WheelStyle, coupled: { pinLength: number } | null): THREE.Group {
  const key = `${radius}:${style}:${coupled?.pinLength ?? '-'}`;
  let g = wheelsets.get(key);
  if (!g) wheelsets.set(key, (g = buildWheelset(radius, style, coupled)));
  return g.clone();
}
const wheelsets = new Map<string, THREE.Group>();

function buildWheelset(radius: number, style: WheelStyle, coupled: { pinLength: number } | null): THREE.Group {
  const g = new THREE.Group();
  g.add(shared(new THREE.Mesh(AXLE, MATERIALS.wheel)));
  for (const side of [-1, 1]) {
    const crank = CRANK_PHASE[side]!;
    const wheel = shared(new THREE.Mesh(wheelGeometry(radius, style, coupled ? crank + Math.PI : null), MATERIALS.wheel));
    wheel.position.z = side * WHEEL_GAUGE_HALF;
    g.add(wheel);
    // The flange runs on the inside of the rail head, at the tyre's inner edge.
    const flange = shared(new THREE.Mesh(flangeGeometry(radius), MATERIALS.wheel));
    flange.position.z = side * (WHEEL_GAUGE_HALF - TYRE_DEPTH / 2 + FLANGE_THICKNESS / 2);
    g.add(flange);
    if (coupled) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, coupled.pinLength, 10), MATERIALS.rod);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(Math.cos(crank) * CRANK_THROW, Math.sin(crank) * CRANK_THROW, side * (WHEEL_GAUGE_HALF + coupled.pinLength / 2));
      g.add(pin);
    }
  }
  bakeStatic(g, null);
  return g;
}

/** Where a side's crank pin is, relative to its axle, with the wheels turned by `angle`. */
const crankPin = (side: number, angle: number) => {
  const a = CRANK_PHASE[side]! + angle;
  return { x: Math.cos(a) * CRANK_THROW, y: Math.sin(a) * CRANK_THROW };
};

/** Outside cylinders' centre line height, and the connecting rod's length, m. */
interface OutsideMotion {
  y: number;
  conRod: number;
  /** The axle the connecting rods drive, if not the middle coupled one (an 0-4-0's rear axle). */
  main?: number;
}

/** Coupling rods (and, on an engine with outside cylinders, connecting rods) that follow the cranks round. */
function motion(body: THREE.Group, coupled: number[], radius: number, outside: OutsideMotion | null): ((angle: number) => void) | null {
  if (coupled.length < 2) return null;
  const front = Math.max(...coupled);
  const back = Math.min(...coupled);
  const centre = (front + back) / 2;
  const rodZ = WHEEL_GAUGE_HALF + 0.17;
  const rods = [-1, 1].map((side) => {
    const rod = box(front - back + 0.32, 0.11, 0.05, MATERIALS.rod, centre, radius, side * rodZ);
    body.add(rod);
    return { side, rod };
  });

  // Outside cylinders: a connecting rod from the crosshead to the middle coupled axle.
  const main = outside?.main ?? [...coupled].sort((a, b) => a - b)[Math.floor(coupled.length / 2)]!;
  const conRods = outside
    ? [-1, 1].map((side) => {
        const rod = box(outside.conRod, 0.13, 0.05, MATERIALS.rod, 0, 0, side * (rodZ + 0.1));
        const crosshead = box(0.32, 0.22, 0.14, MATERIALS.rod, 0, 0, side * (rodZ + 0.1));
        body.add(rod, crosshead);
        return { side, rod, crosshead };
      })
    : [];

  return (angle) => {
    for (const { side, rod } of rods) {
      const p = crankPin(side, angle);
      rod.position.set(centre + p.x, radius + p.y, side * rodZ);
    }
    for (const { side, rod, crosshead } of conRods) {
      const { y: cy, conRod } = outside!;
      const p = crankPin(side, angle);
      const px = main + p.x;
      const py = radius + p.y;
      const dy = cy - py;
      const xc = px + Math.sqrt(conRod * conRod - dy * dy);
      crosshead.position.x = xc;
      crosshead.position.y = cy;
      rod.position.set((px + xc) / 2, (py + cy) / 2, rod.position.z);
      rod.rotation.z = Math.atan2(dy, xc - px);
    }
  };
}

/** The 2-6-4T's outside cylinders: centre line height, and connecting rod length, m. */
const CYLINDER_Y = 0.95;
const CON_ROD = 2.45;

/** An engine's outside motion, if it has outside cylinders: the crosshead runs about a metre behind the cylinder's middle. */
function outsideMotion(spec: VehicleSpec, coupled: number[]): OutsideMotion | null {
  const d = TENDER_ENGINES[spec.name];
  if (d) {
    if (!d.cylinders.outside) return null;
    const main = [...coupled].sort((a, b) => a - b)[Math.floor(coupled.length / 2)]!;
    return { y: d.cylinders.y, conRod: d.cylinders.x - 1.05 - main };
  }
  if (isWorksEngine(spec)) {
    const main = Math.min(...coupled);
    return { y: WORKS.cylinder.y, conRod: WORKS.cylinder.x - WORKS.cylinder.length / 2 - 0.62 - main, main };
  }
  if (spec.name === LARGE_PRAIRIE.name) return { y: PRAIRIE.cylinder.y, conRod: PRAIRIE.cylinder.x - 1.05 - [...coupled].sort((a, b) => a - b)[1]! };
  return spec.kind === 'tank-engine' && isBigEngine(spec) ? { y: CYLINDER_Y, conRod: CON_ROD } : null;
}

/** How far the buffer beam stands proud of the frames' ends, so their faces never meet in one plane, m. */
const BEAM_PROUD = 0.012;

function buffers(group: THREE.Group, halfLength: number, beam = true, ends = [-1, 1]) {
  for (const end of ends) {
    for (const side of [-1, 1]) {
      // The shank runs from inside the beam to inside the head: no face of it
      // lies in the plane of the beam's front or the head's back, which would flicker.
      const x = end * (halfLength - BUFFER_LENGTH / 2 - 0.03);
      group.add(cylinderX(0.1, BUFFER_LENGTH, MATERIALS.ironwork, x, BUFFER_HEIGHT, side * BUFFER_SPREAD, 12));
      group.add(cylinderX(0.2, 0.05, MATERIALS.bufferHead, end * (halfLength - 0.025), BUFFER_HEIGHT, side * BUFFER_SPREAD));
    }
    if (beam) {
      group.add(box(0.2, 0.35, 2.5, MATERIALS.bufferBeam, end * (halfLength - BUFFER_LENGTH - 0.1 + BEAM_PROUD), BUFFER_HEIGHT, 0));
    }
  }
}

const LAMP_BODY = mat(0x151413, 0.6, 0.3);
const lensMaterials = new Map<number, THREE.MeshStandardMaterial>();
/**
 * A paraffin lamp on a lamp iron at end (+1 front, -1 rear), lit at dusk:
 * white on an engine, red for a tail lamp.
 */
function oilLamp(group: THREE.Group, end: number, x: number, y: number, z: number, colour: number): void {
  group.add(box(0.2, 0.3, 0.2, LAMP_BODY, x, y, z));
  let lens = lensMaterials.get(colour);
  if (!lens) lensMaterials.set(colour, (lens = glowAtNight(mat(colour, 0.3), colour, 1.6)));
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.075, 16).rotateY((end * Math.PI) / 2), lens);
  glass.position.set(x + end * 0.101, y, z);
  const halo = haloSprite(colour === TAIL_LAMP ? colour : 0xffd8a0, 0.9, 0.8);
  halo.position.set(x + end * 0.2, y, z);
  group.add(glass, halo);
}
const TAIL_LAMP = 0xff2a14;
const HEAD_LAMP = OIL.getHex();

function openWagon(v: Vehicle): { body: THREE.Group; load: THREE.Object3D } {
  const g = new THREE.Group();
  const headstocks = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  g.add(box(headstocks - 0.1, 0.3, 2.0, MATERIALS.ironwork, 0, 0.95, 0));
  const bodyHeight = 1.15;
  const colour = wagonColour(v.label);
  // The sides carry the owner's livery: the name, the home town, the number and the load.
  const sides = withNormals(mat(0xffffff, 0.85), wagonSideNormal(), 1);
  sides.map = wagonSide(v.label, headstocks, bodyHeight, 12);
  const ends = withNormals(mat(colour), planksNormal('horizontal'), 1);
  const floorY = 1.1;
  // Walls as four slabs so the load shows inside: planked, strapped and with doors on the sides.
  g.add(box(headstocks, bodyHeight, 0.08, sides, 0, floorY + bodyHeight / 2, 1.2));
  g.add(box(headstocks, bodyHeight, 0.08, sides, 0, floorY + bodyHeight / 2, -1.2));
  for (const end of [-1, 1]) {
    const wall = new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(0.08, bodyHeight, 2.4), [1, bodyHeight], false), ends);
    wall.position.set((end * headstocks) / 2, floorY + bodyHeight / 2, 0);
    g.add(wall);
  }
  g.add(box(headstocks, 0.06, 2.4, mat(colour), 0, floorY, 0));
  const load = stacked(`open ${headstocks}`, () => openLoads(headstocks, floorY, bodyHeight));
  g.add(load);
  buffers(g, v.halfLength, false);
  return { body: g, load };
}

/**
 * An open wagon's load, one for each cargo, only that carried shown
 * (`showLoad`): coal heaped to the top of the sides; merchandise under a
 * sheet, roped, standing above them; timber in lengths, stacked high;
 * bricks and stone lower, being heavier; and a jumble of scrap.
 */
function openLoads(length: number, floorY: number, sides: number): THREE.Group {
  const loads = new THREE.Group();
  const add = (cargo: Cargo, ...parts: THREE.Object3D[]) => {
    const part = new THREE.Group();
    part.add(...parts);
    part.userData.cargo = cargo;
    loads.add(part);
  };
  const inside = length - 0.2;
  add('coal', box(inside, 0.9, 2.3, MATERIALS.coal, 0, floorY + 0.65, 0));
  // The sheet over a ridge, tied down at the sides.
  const top = floorY + sides + 0.3;
  const sheet = box(inside, sides + 0.3, 2.34, MATERIALS.sheet, 0, floorY + (sides + 0.3) / 2, 0);
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, inside, 10, 1, false, 0, Math.PI), MATERIALS.sheet);
  ridge.rotation.set(0, 0, Math.PI / 2);
  ridge.scale.set(1, 1, 0.6);
  ridge.position.set(0, top - 0.02, 0);
  const ropes = [-0.35, 0, 0.35].map((f) => box(0.03, 0.04, 2.4, MATERIALS.coupling, f * inside, top + 0.29, 0));
  add('merchandise', sheet, ridge, ...ropes);
  // Planks in two stacks, up to a little over the sides.
  const planks: THREE.Object3D[] = [];
  for (let layer = 0; layer < 9; layer++) for (const z of [-0.55, 0.55]) planks.push(box(inside - 0.1 - (layer % 2) * 0.3, 0.13, 1.0, MATERIALS.timber, 0, floorY + 0.1 + layer * 0.15, z));
  add('timber', ...planks);
  // Bricks stacked in blocks, with gaps between.
  add('bricks', ...[-0.33, 0, 0.33].map((f) => box(inside / 3 - 0.15, 0.7, 2.2, MATERIALS.bricks, f * inside, floorY + 0.38, 0)));
  // Roadstone, heaped: a bed of it, and lumps on the top.
  const lumps: THREE.Object3D[] = [box(inside, 0.65, 2.3, MATERIALS.stone, 0, floorY + 0.5, 0)];
  for (let i = 0; i < 18; i++) {
    const lump = box(0.35 + (i % 3) * 0.15, 0.25, 0.3 + (i % 4) * 0.1, MATERIALS.stone, ((i * 0.43) % 1 - 0.5) * (inside - 0.6), floorY + 0.85 + (i % 2) * 0.06, ((i * 0.71) % 1 - 0.5) * 1.8);
    lump.rotation.set(i * 0.9, i * 1.7, i * 0.5);
    lumps.push(lump);
  }
  add('stone', ...lumps);
  // A colliery's dirt, for the tip: grey shale, lower than the coal.
  add('dirt', box(inside, 0.6, 2.3, MATERIALS.dirt, 0, floorY + 0.42, 0));
  // Ash and clinker from under the boilers: light stuff, heaped high.
  add('ash', box(inside, 0.8, 2.3, MATERIALS.ash, 0, floorY + 0.6, 0));
  // Scrap: odd pieces at all angles.
  const scrap: THREE.Object3D[] = [];
  for (let i = 0; i < 14; i++) {
    const piece = box(0.4 + (i % 4) * 0.35, 0.12 + (i % 3) * 0.1, 0.25 + (i % 5) * 0.12, MATERIALS.scrap, ((i * 0.37) % 1 - 0.5) * (inside - 1), floorY + 0.3 + (i % 4) * 0.18, ((i * 0.61) % 1 - 0.5) * 1.6);
    piece.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    scrap.push(piece);
  }
  add('scrap', ...scrap);
  return loads;
}

const stacks = new Map<string, THREE.Group>();
/**
 * A wagon's loads, built once for every wagon like it, each a mesh to a
 * material: most wagons never carry most of them, and a stack of timber's
 * eighteen planks.
 */
function stacked(key: string, build: () => THREE.Group): THREE.Group {
  let s = stacks.get(key);
  if (!s) {
    stacks.set(key, (s = build()));
    for (const part of s.children) bakeStatic(part as THREE.Group, null);
  }
  return s.clone();
}

/** Shows the part of an open wagon's load for what it carries. */
function showLoad(load: THREE.Object3D, cargo: Cargo): void {
  for (const part of load.children) if (part.userData.cargo) part.visible = part.userData.cargo === cargo;
}

/** An ore hopper: plated sides above, and sloped in below between the wheels; heaped ore, or pale limestone, not up to the top. */
function hopperWagon(v: Vehicle): { body: THREE.Group; load: THREE.Object3D } {
  const g = new THREE.Group();
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  const [length, width, foot, knee, top] = [frame - 0.5, 2.35, 0.55, 1.6, 2.6];
  for (const z of [-0.95, 0.95]) g.add(box(frame, 0.3, 0.16, MATERIALS.ironwork, 0, 0.95, z));
  for (const end of [-1, 1]) g.add(box(0.16, 0.34, 2.2, MATERIALS.ironwork, end * (frame / 2 - 0.08), 0.97, 0));
  const plate = mat(wagonColour(v.label), 0.8);
  const sides = mat(0xffffff, 0.85);
  sides.map = wagonSide(v.label, length, top - knee, 20);
  for (const z of [-1, 1]) g.add(box(length, top - knee, 0.06, sides, 0, (knee + top) / 2, (z * width) / 2));
  for (const x of [-1, 1]) g.add(box(0.06, top - knee, width, plate, (x * length) / 2, (knee + top) / 2, 0));
  // The slopes: a four-sided funnel, seen from inside as well when it's empty.
  const funnel = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2 * 0.45, knee - foot, 4, 1, false).toNonIndexed().rotateY(Math.PI / 4).scale(length, 1, width);
  funnel.computeVertexNormals();
  const slopes = new THREE.Mesh(funnel, plate);
  slopes.position.y = (foot + knee) / 2;
  g.add(slopes);
  // Stanchions up the sides.
  for (const f of [-0.5, -0.17, 0.17, 0.5]) for (const z of [-1, 1]) g.add(box(0.1, top - 0.9, 0.08, MATERIALS.ironwork, f * (length - 0.1), (top + 0.9) / 2, z * (width / 2 + 0.06)));
  const load = stacked(`hopper ${length}`, () => {
    const loads = new THREE.Group();
    for (const [cargo, material] of [['ore', MATERIALS.ore], ['stone', MATERIALS.stone]] as const) {
      const part = new THREE.Group();
      part.userData.cargo = cargo;
      part.add(box(length - 0.1, 0.6, width - 0.1, material, 0, knee + 0.2, 0));
      for (let i = 0; i < 16; i++) {
        const lump = box(0.5 + (i % 3) * 0.2, 0.3, 0.5 + (i % 4) * 0.12, material, ((i * 0.43) % 1 - 0.5) * (length - 1), knee + 0.5 + (i % 2) * 0.1, ((i * 0.71) % 1 - 0.5) * (width - 0.8));
        lump.rotation.set(i * 0.9, i * 1.7, i * 0.5);
        part.add(lump);
      }
      loads.add(part);
    }
    return loads;
  });
  g.add(load);
  buffers(g, v.halfLength, false);
  return { body: g, load };
}

/** Above the rails: a ladle's trunnions, which it tips about, m; and how far it's rolled out and up, clear of the frame, when it's right over. */
const TRUNNION = 2.05;
const ROLL = { out: 1, up: 0.3, at: 1.75 };

/**
 * A ladle wagon: a round pot, wider at the lip, hung by its trunnions
 * between two pedestals on a heavy frame; what's in it glowing at the top,
 * and running from the lip when it's tipped, to the wagon's left.
 */
function ladleWagon(v: Vehicle): { body: THREE.Group; load: THREE.Object3D; pot: { group: THREE.Object3D; pour: THREE.Object3D } } {
  const g = new THREE.Group();
  const hot = v.spec.axleOffsets.length > 2;
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  const r = hot ? 1.3 : 1.15;
  const reach = r + 0.35;
  for (const z of [-0.95, 0.95]) g.add(box(frame, 0.4, 0.22, MATERIALS.ironwork, 0, 1.05, z));
  // The frame's closed at each end beyond the pot, under a plate platform.
  for (const end of [-1, 1]) {
    const inner = reach + 0.35;
    g.add(box(frame / 2 - inner, 0.12, 2.3, MATERIALS.ironwork, (end * (frame / 2 + inner)) / 2, 1.3, 0));
    g.add(box(0.5, TRUNNION - 1.2, 1.5, MATERIALS.ironwork, end * reach, (TRUNNION + 1.2) / 2, 0));
    g.add(cylinderX(0.3, 0.4, MATERIALS.castIron, end * reach, TRUNNION, 0, 14));
  }
  // The pot, about its trunnions: so that it can be turned.
  const group = new THREE.Group();
  group.position.y = TRUNNION;
  const [foot, lip] = [-0.95, hot ? 0.95 : 0.75];
  const wall = new THREE.Mesh(
    new THREE.LatheGeometry([[0, foot], [r * 0.6, foot], [r * 0.82, foot + 0.3], [r, lip], [r - 0.16, lip], [r * 0.7, foot + 0.4], [0, foot + 0.3]].map(([x, y]) => new THREE.Vector2(x!, y!)), 24),
    MATERIALS.castIron,
  );
  group.add(wall, cylinderX(0.16, 2 * reach, MATERIALS.castIron, 0, 0, 0, 10));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.04, r + 0.02, 0.28, 24, 1, true), MATERIALS.ironwork);
  group.add(band);
  const load = new THREE.Group();
  for (const cargo of ['iron', 'slag'] as const) {
    const top = new THREE.Mesh(new THREE.CircleGeometry(r - 0.17, 24).rotateX(-Math.PI / 2), MATERIALS[cargo]);
    top.position.y = lip - 0.2;
    top.userData.cargo = cargo;
    load.add(top);
  }
  group.add(load);
  // What runs out of it: down from where the lip is when it's over, to the foot of the bank beside the line.
  const pour = new THREE.Group();
  const [c, s] = [Math.cos(ROLL.at), Math.sin(ROLL.at)];
  const spout = new THREE.Vector3(0, TRUNNION + ROLL.up + lip * c - r * s + 0.1, -ROLL.out - lip * s - r * c + 0.1);
  const ground = new THREE.Vector3(0, 0.05, spout.z - 0.45);
  for (const [a, b, w] of [
    [spout, ground, 0.45],
    [ground, new THREE.Vector3(0, 0.05, ground.z - 1.1), 1.1],
  ] as const) {
    const run = box(w, 0.12, a.distanceTo(b), MATERIALS.slag, 0, 0, 0);
    run.position.lerpVectors(a, b, 0.5);
    run.lookAt(b);
    pour.add(run);
  }
  const glow = haloSprite(0xff7a30, 6, 0.55);
  glow.position.set(0, 1, spout.z - 0.3);
  pour.add(glow);
  pour.visible = false;
  g.add(group, pour);
  buffers(g, v.halfLength, false);
  return { body: g, load, pot: { group, pour } };
}

/** A casting car: a low thick deck with four ingot moulds stood on it, the steel glowing at the tops of them. */
function ingotCar(v: Vehicle): { body: THREE.Group; load: THREE.Object3D } {
  const g = new THREE.Group();
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  g.add(box(frame, 0.45, 2.1, MATERIALS.ironwork, 0, 1.0, 0));
  const load = new THREE.Group();
  const pitch = (frame - 0.2) / 4;
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * pitch;
    g.add(box(pitch - 0.14, 0.14, 1.2, MATERIALS.castIron, x, 1.29, 0));
    // Four walls, thick, so that it's hollow when it's empty.
    const w = pitch - 0.2;
    for (const s of [-1, 1]) {
      g.add(box(w, 1.75, 0.14, MATERIALS.castIron, x, 2.2, s * 0.43));
      g.add(box(0.14, 1.75, 0.8, MATERIALS.castIron, x + s * (w / 2 - 0.07), 2.2, 0));
    }
    load.add(box(w - 0.28, 1.6, 0.72, MATERIALS.ingot, x, 2.15, 0));
  }
  g.add(load);
  buffers(g, v.halfLength, false);
  return { body: g, load };
}

/**
 * A goods brake van: a boarded body on a heavy frame, with an open veranda
 * at each end (the LMS standard van) or one, at the rear (the Midland's and
 * the North Western's), and on the Midland's a lookout ducket each side.
 * The Great Western's Toad has a long one, waist-high boards along it and
 * the roof over all.
 */
function brakeVan(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  const toad = v.spec.name === TOAD.name;
  const single = toad || v.spec.name.startsWith('ex-');
  const paintwork = toad ? GWR_VAN : MATERIALS.van;
  const duckets = v.spec.name.includes('MR');
  g.add(box(frame, 0.3, 2.2, MATERIALS.ironwork, 0, 0.95, 0));
  // Boarded vertically: the van's boxes are textured in metres.
  const boarded = (l: number, h: number, w: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(l, h, w), [1, 1], false), paintwork);
    mesh.position.set(x, y, z);
    return mesh;
  };
  g.add(boarded(frame, 0.08, 2.4, 0, 1.15, 0));
  const veranda = (toad ? 8.5 : 3) * FOOT;
  const body = frame - (single ? 1 : 2) * veranda;
  // With one veranda, at the rear, the body runs to the front end.
  const centre = single ? veranda / 2 : 0;
  g.add(boarded(body, 2.0, 2.3, centre, 2.2, 0));
  const roofLength = single ? body + veranda + 0.2 : body + 0.4;
  g.add(box(roofLength, 0.12, 2.5, MATERIALS.roof, single ? 0 : 0, 3.25, 0));
  // Veranda end walls (and the roof's support over a single veranda).
  for (const end of single ? [-1] : [-1, 1]) {
    g.add(boarded(0.08, 1.0, 2.3, end * (frame / 2 - 0.05), 1.7, 0));
  }
  if (single) for (const side of [-1, 1]) g.add(box(0.08, 2.0, 0.08, MATERIALS.ironwork, -frame / 2 + 0.1, 2.2, side * 1.1));
  if (toad) {
    // The veranda's sides, but for a way up each side by the cabin; posts, white grab rails, and steps the length of the van.
    for (const side of [-1, 1]) {
      g.add(boarded(veranda - 0.75, 1.0, 0.07, -frame / 2 + (veranda - 0.75) / 2, 1.7, side * 1.13));
      g.add(box(0.08, 2.0, 0.08, MATERIALS.ironwork, -frame / 2 + veranda - 0.75, 2.2, side * 1.1));
      for (const x of [-frame / 2 + veranda - 0.68, -frame / 2 + veranda - 0.06]) g.add(box(0.035, 1.1, 0.035, LIME, x, 2.0, side * 1.2));
      g.add(box(frame - 0.6, 0.05, 0.28, MATERIALS.ironwork, 0, 0.55, side * 1.18));
    }
    // The guard's brake, a wheel on its column.
    g.add(box(0.07, 1.0, 0.07, MATERIALS.ironwork, -frame / 2 + 0.75, 1.7, 0));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.022, 6, 20).rotateX(Math.PI / 2), MATERIALS.ironwork).translateX(-frame / 2 + 0.75).translateY(2.22));
  }
  if (duckets) for (const side of [-1, 1]) g.add(boarded(0.9, 1.0, 0.25, centre + body * 0.15, 2.55, side * 1.25));
  // The stove's chimney through the roof.
  g.add(cylinderX(0.06, 0.4, MATERIALS.black, centre - body * 0.2, 3.45, 0.5, 10).rotateZ(Math.PI / 2));
  decal(g, () => vanLettering(v.label, body, 2.0, 20), body, 2.0, centre, 2.2, 1.156);
  buffers(g, v.halfLength);
  return g;
}

/** The floor and solebars of a four-wheeled wagon `headstocks` long, as the open wagon's. */
function wagonFrame(g: THREE.Group, headstocks: number, width = 2.0): void {
  g.add(box(headstocks - 0.1, 0.3, width, MATERIALS.ironwork, 0, 0.95, 0));
}

/** A van's roof: a shallow arc across, a little over the body. */
function vanRoof(g: THREE.Group, length: number, width: number, eaves: number, m: THREE.Material = MATERIALS.roof): void {
  const roof = cylinderX(width / 2 + 0.06, length + 0.12, m, 0, eaves, 0, 24);
  roof.scale.set(0.2, 1, 1);
  g.add(roof);
}

/** Limewash, on the inside of a cattle wagon. */
const LIME = mat(0xb8b3a4, 0.95);
const VAN_ENDS = withNormals(mat(0x6f6b64, 0.85), planksNormal('vertical'), 1);
/** The Great Western's darker grey. */
const GWR_VAN = withNormals(mat(0x4b4f50, 0.85), planksNormal('vertical'), 1);
const vanEnds = (v: Vehicle) => (parseLabel(v.label).owner === 'GWR' ? GWR_VAN : VAN_ENDS);
const vanSides = new Map<string, THREE.MeshStandardMaterial>();
/** A goods van's side, painted from its label over the planked relief. */
function goodsSideMaterial(v: Vehicle, length: number, height: number, cattle: boolean): THREE.MeshStandardMaterial {
  const key = `${v.label}:${cattle}`;
  let m = vanSides.get(key);
  if (!m) {
    m = withNormals(mat(0xffffff, 0.85), wagonSideNormal(), 1);
    m.map = goodsVanSide(v.label, length, height, Math.round(v.spec.capacity / 1016), cattle);
    vanSides.set(key, m);
  }
  return m;
}

/** An LMS covered goods van: a planked body with doors in the middle, strapped, under a curved roof. */
function coveredVan(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const headstocks = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  wagonFrame(g, headstocks);
  const floorY = 1.1;
  const height = 2.05;
  const side = goodsSideMaterial(v, headstocks, height, false);
  const ends = vanEnds(v);
  const body = new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(headstocks, height, 2.4), [1, 1], false), [ends, ends, MATERIALS.roof, MATERIALS.ironwork, side, side]);
  // The sides' map spans the whole face; the ends tile in metres.
  const uv = body.geometry.attributes.uv!;
  for (let i = 16; i < 24; i++) {
    const k = (i - 16) % 4;
    uv.setXY(i, k % 2, k < 2 ? 1 : 0);
  }
  body.position.set(0, floorY + height / 2, 0);
  g.add(body);
  vanRoof(g, headstocks, 2.4, floorY + height);
  // Ventilators high on each end.
  for (const end of [-1, 1]) g.add(box(0.06, 0.3, 0.9, MATERIALS.ironwork, end * (headstocks / 2 + 0.03), floorY + height - 0.3, 0));
  buffers(g, v.halfLength, false);
  return g;
}

/**
 * A cattle wagon: close-boarded and limewashed low down, open rails above
 * so the beasts get air, a partition, a curved roof, and the end boarded up.
 */
function cattleWagon(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const headstocks = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  wagonFrame(g, headstocks);
  const floorY = 1.1;
  const lower = 1.0;
  const height = 2.1;
  const ends = vanEnds(v);
  const side = goodsSideMaterial(v, headstocks, lower, true);
  for (const z of [-1.18, 1.18]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(headstocks, lower, 0.08), [MATERIALS.van, MATERIALS.van, MATERIALS.van, MATERIALS.van, side, side]);
    wall.position.set(0, floorY + lower / 2, z);
    g.add(wall);
    // Rails above, and stanchions between them.
    for (const y of [lower + 0.35, lower + 0.7, height - 0.08]) g.add(box(headstocks, 0.11, 0.07, ends, 0, floorY + y, z));
    for (let x = -headstocks / 2 + 0.05; x <= headstocks / 2; x += headstocks / 6) g.add(box(0.1, height - lower, 0.09, MATERIALS.ironwork, x, floorY + lower + (height - lower) / 2, z));
  }
  for (const end of [-1, 1]) g.add(new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(0.08, height, 2.4), [1, 1], false), ends).translateX(end * (headstocks / 2)).translateY(floorY + height / 2));
  // Inside: a limewashed floor, and the partition making two pens.
  g.add(box(headstocks - 0.1, 0.05, 2.3, LIME, 0, floorY + 0.03, 0));
  g.add(box(0.06, height - 0.2, 2.3, ends, headstocks * 0.12, floorY + height / 2, 0));
  vanRoof(g, headstocks, 2.4, floorY + height);
  buffers(g, v.halfLength, false);
  return g;
}

const CONTAINER_END = mat(0x5e1715, 0.7);
/** A Conflat: a planked flat truck with a door-to-door container chained down on it (the container is its load). */
function conflat(v: Vehicle): { body: THREE.Group; load: THREE.Object3D } {
  const g = new THREE.Group();
  const headstocks = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  wagonFrame(g, headstocks);
  const floorY = 1.1;
  g.add(new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(headstocks, 0.1, 2.4), [1, 1], false), VAN_ENDS).translateY(floorY));
  // Low ends to keep the container from shifting.
  for (const end of [-1, 1]) g.add(box(0.08, 0.3, 2.4, MATERIALS.ironwork, end * (headstocks / 2 - 0.04), floorY + 0.2, 0));
  const load = new THREE.Group();
  const cl = 4.6;
  const ch = 2.25;
  const side = register(withNormals(new THREE.MeshStandardMaterial({ map: containerSide(v.label, cl, ch), roughness: 0.6 }), planksNormal('vertical'), 0.6));
  const container = new THREE.Mesh(new THREE.BoxGeometry(cl, ch, 2.15), [CONTAINER_END, CONTAINER_END, MATERIALS.roof, MATERIALS.ironwork, side, side]);
  container.position.set(0, floorY + 0.05 + ch / 2, 0);
  load.add(container);
  const roof = cylinderX(1.12, cl + 0.06, MATERIALS.roof, 0, floorY + 0.05 + ch, 0, 20);
  roof.scale.set(0.12, 1, 1);
  load.add(roof);
  // Chains at the corners.
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) load.add(box(0.05, 0.7, 0.05, MATERIALS.coupling, ex * (cl / 2 + 0.25), floorY + 0.4, ez * 1.05).rotateZ(ex * 0.5));
  bakeStatic(load, null);
  g.add(load);
  buffers(g, v.halfLength, false);
  return { body: g, load };
}

/**
 * A bogie bolster: a long deck on two diamond-frame bogies, with
 * bolsters across it and stanchions at their ends; its load is a stack
 * of rails.
 */
function bogieBolster(v: Vehicle): { body: THREE.Group; load: THREE.Object3D } {
  const g = new THREE.Group();
  const headstocks = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  const deck = 1.15;
  g.add(box(headstocks - 0.1, 0.4, 2.2, MATERIALS.ironwork, 0, deck - 0.2, 0));
  g.add(new THREE.Mesh(scaleBoxUVs(new THREE.BoxGeometry(headstocks, 0.08, 2.45), [1, 1], false), VAN_ENDS).translateY(deck));
  const axles = v.spec.axleOffsets;
  const centre = (axles[0]! + axles[1]!) / 2;
  for (const x of [centre, -centre]) {
    for (const side of [-1, 1]) {
      // The diamond: top and bottom bars meeting at the axleboxes.
      const z = side * 0.95;
      const half = (axles[0]! - axles[1]!) / 2;
      g.add(box(2 * half + 0.4, 0.07, 0.05, MATERIALS.ironwork, x, 0.85, z));
      for (const end of [-1, 1]) {
        g.add(box(half + 0.1, 0.07, 0.05, MATERIALS.ironwork, x + (end * half) / 2, 0.55, z).rotateZ(end * 0.35));
        g.add(box(0.25, 0.3, 0.12, MATERIALS.ironwork, x + end * half, 0.47, side * 1.0));
      }
    }
    g.add(box(0.35, 0.25, 1.9, MATERIALS.ironwork, x, 0.78, 0));
  }
  // Bolsters across the deck with a stanchion at each end.
  const bolsters = [-0.36, -0.12, 0.12, 0.36].map((f) => f * headstocks);
  for (const x of bolsters) {
    g.add(box(0.25, 0.2, 2.45, MATERIALS.ironwork, x, deck + 0.14, 0));
    for (const side of [-1, 1]) g.add(box(0.08, 0.7, 0.08, MATERIALS.ironwork, x, deck + 0.55, side * 1.18));
  }
  const load = new THREE.Group();
  for (let layer = 0; layer < 3; layer++) {
    for (let k = 0; k < 8 - layer; k++) load.add(box(headstocks - 0.6, 0.15, 0.14, MATERIALS.rails, 0, deck + 0.32 + layer * 0.16, (k - (7 - layer) / 2) * 0.27));
  }
  bakeStatic(load, null);
  g.add(load);
  buffers(g, v.halfLength, false);
  return { body: g, load };
}

/** What a passenger-rated van is drawn as. */
const parcelsKind = (spec: VehicleSpec): ParcelsVan => (spec.name.includes('fish') ? 'fish' : spec.name.includes('Siphon') ? 'siphon' : spec.axleOffsets.length === 3 ? 'six-wheel' : 'bogie');
const parcelsSides = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A passenger-rated van in crimson lake: a fish van, a six-wheeled or a
 * bogie brake van, with the guard's duckets on the brakes and a roof like
 * a coach's. The bogie van's bogies are framed as the coaches'.
 */
function passengerVan(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const kind = parcelsKind(v.spec);
  const guards = kind === 'bogie' || kind === 'six-wheel';
  const end = v.spec.name.startsWith('GWR') ? GWR_COACH_END : COACH_END;
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  const length = frame - 0.3;
  const height = kind === 'fish' ? 2.3 : 2.5;
  const width = kind === 'bogie' ? 2.75 : 2.6;
  const floor = COACH.floor;
  g.add(box(frame - 0.2, 0.4, 2.2, MATERIALS.ironwork, 0, 0.95, 0));
  if (kind === 'bogie') {
    const bogieCentre = (v.spec.axleOffsets[0]! + v.spec.axleOffsets[1]!) / 2;
    for (const x of [bogieCentre, -bogieCentre]) {
      for (const side of [-1, 1]) g.add(box(3.6, 0.24, 0.08, MATERIALS.ironwork, x, 0.6, side * 0.93));
      g.add(box(0.4, 0.25, 1.9, MATERIALS.ironwork, x, 0.72, 0));
    }
  } else {
    // Axleguards and springs on the solebars.
    for (const x of v.spec.axleOffsets) for (const side of [-1, 1]) g.add(box(0.9, 0.12, 0.1, MATERIALS.ironwork, x, 0.85, side * 1.02));
  }
  const key = `${kind}:${v.label}`;
  let side = parcelsSides.get(key);
  if (!side) {
    side = register(new THREE.MeshStandardMaterial({ map: passengerVanSide(kind, v.label, length, height), roughness: 0.5 }));
    // The guard's lamp, lit at dusk.
    if (guards) glowAtNight(side, 0xffc890, 0.35, passengerVanSide(kind, v.label, length, height, true));
    parcelsSides.set(key, side);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(length, height, width), [end, end, end, end, side, side]);
  body.position.y = floor + height / 2;
  g.add(body);
  if (guards) {
    // The guard's duckets, in the middle each side.
    for (const s of [-1, 1]) g.add(box(0.75, 1.0, 0.2, end, 0.55, floor + height * 0.62, s * (width / 2 + 0.1)));
  } else {
    // Louvred ventilators on the ends.
    for (const e of [-1, 1]) g.add(box(0.05, 0.6, 1.4, MATERIALS.ironwork, e * (length / 2 + 0.03), floor + height - 0.45, 0));
  }
  const roof = cylinderX(width / 2 + 0.05, length + 0.1, MATERIALS.roof, 0, floor + height, 0, 24);
  roof.scale.set(0.24, 1, 1);
  g.add(roof);
  buffers(g, v.halfLength);
  return g;
}

/** Where the chimney, safety valves and whistle are on an engine, in its own frame. */
export interface EngineFittings {
  chimney: { x: number; y: number };
  safetyValves: { x: number; y: number };
  whistle: { x: number; y: number };
  /** The tank fillers, one each side (±z), where a water column's bag goes in. */
  filler: { x: number; y: number; z: number };
  /** The mouths of the cylinder cocks' drain pipes. */
  cocks: DrainCock[];
}

/** One cylinder cock's drain: where it lets out (z to the right), which end of which cylinder it's from, and that cylinder's crank. */
export interface DrainCock {
  x: number;
  y: number;
  z: number;
  end: 1 | -1;
  /** The crank pin's angle with the wheels as they were built. */
  crank: number;
}

/** Outside cylinders drain below each end; from inside ones the pipes come out low down ahead of the wheels, side by side. */
function drainCocks(cyl: { x: number; y: number; r: number; outside: boolean }, count: number): DrainCock[] {
  const out: DrainCock[] = [];
  for (const side of [-1, 1] as const) {
    for (const end of [-1, 1] as const) {
      out.push(
        cyl.outside
          ? { x: cyl.x + end * 0.48, y: cyl.y - cyl.r - 0.14, z: side * 1.14, end, crank: CRANK_PHASE[side]! }
          : { x: cyl.x + 0.3, y: 0.42, z: side * (end > 0 ? 0.62 : 0.5), end, crank: CRANK_PHASE[side]! },
      );
    }
  }
  // A third cylinder, inside: its crank between the others'.
  if (count > 2) for (const end of [-1, 1] as const) out.push({ x: cyl.x + 1.0, y: 0.42, z: end * 0.3, end, crank: (5 * Math.PI) / 4 });
  return out;
}

/** The cocks' pipes, down to where they let out. */
function drainPipes(g: THREE.Group, spec: VehicleSpec): void {
  for (const c of engineFittings(spec).cocks) {
    const side = Math.sign(c.z);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8), MATERIALS.ironwork);
    pipe.position.set(c.x, c.y + 0.1, c.z);
    // Turned out at the foot, away from the wheels.
    const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.1, 8), MATERIALS.ironwork);
    mouth.rotation.x = Math.PI / 2;
    mouth.position.set(c.x, c.y, c.z + side * 0.03);
    g.add(pipe, mouth);
  }
}

/** A big engine (over 12 m) is drawn as the 2-6-4T, a small one as the Jinty. */
const isBigEngine = (spec: VehicleSpec) => spec.lengthOverBuffers > 12;
/** The works's own engine, the Barclay saddle tank. */
const isWorksEngine = (spec: VehicleSpec) => spec.name === BARCLAY_0_4_0ST.name;

export function engineFittings(spec: VehicleSpec): EngineFittings {
  const d = TENDER_ENGINES[spec.name];
  if (d) {
    const tender = spec.tender ? spec.tender.lengthOverBuffers : 7;
    return {
      chimney: { x: d.chimney.x, y: d.boiler.y + d.boiler.r1 + d.chimney.height },
      safetyValves: { x: d.safetyValves, y: d.paint === 'green' ? barrelTop(d) + 0.45 : d.firebox.top + 0.3 },
      whistle: { x: d.whistle.x, y: d.firebox.top + 0.45 },
      // On the tender, its back: no column fills it from beside the engine.
      filler: { x: -spec.lengthOverBuffers / 2 - tender + 1, y: spec.tender ? TENDER_SHAPES[tenderStyle(spec.tender)].sideTop + 0.1 : 3.0, z: 0.4 },
      cocks: drainCocks(d.cylinders, spec.traction!.steam.cylinders),
    };
  }
  if (isWorksEngine(spec)) {
    const w = WORKS;
    return {
      chimney: { x: w.chimney.x, y: w.boiler.y + w.smokebox.r + w.chimney.height },
      safetyValves: { x: w.cab.front + 0.3, y: w.tank.top + 0.3 },
      whistle: { x: w.cab.front + 0.12, y: w.cab.eaves + 0.1 },
      // The saddle tank's filler, on top at the front.
      filler: { x: w.tank.front - 0.35, y: w.tank.top + 0.05, z: 0 },
      cocks: drainCocks({ x: w.cylinder.x, y: w.cylinder.y, r: w.cylinder.r, outside: true }, 2),
    };
  }
  if (spec.name === PANNIER.name) {
    const p = PANNIER_TANK;
    return {
      chimney: { x: p.chimney, y: p.boilerY + p.boilerR + 0.72 },
      safetyValves: { x: p.valves, y: p.boilerY + p.boilerR + 0.44 },
      whistle: { x: PANNIER_CAB.front + 0.15, y: 3.8 },
      filler: { x: p.tank.front - 0.9, y: p.tank.top + 0.1, z: 0.9 },
      cocks: drainCocks({ x: 3.2, y: 0.8, r: 0.3, outside: false }, 2),
    };
  }
  if (spec.name === LARGE_PRAIRIE.name) {
    const p = PRAIRIE;
    return {
      chimney: { x: p.smokebox.x, y: p.boiler.y + p.boiler.r1 + 0.64 },
      safetyValves: { x: p.valves, y: p.boiler.y + p.boiler.r0 + 0.4 },
      whistle: { x: PRAIRIE_CAB.front + 0.15, y: 3.85 },
      filler: { x: 1.7, y: p.tankTop + 0.1, z: 1.05 },
      cocks: drainCocks({ x: p.cylinder.x, y: p.cylinder.y, r: p.cylinder.r, outside: true }, 2),
    };
  }
  return isBigEngine(spec)
    ? { chimney: { x: 5.0, y: 4.0 }, safetyValves: { x: -1.25, y: 3.65 }, whistle: { x: -1.5, y: 4.05 }, filler: { x: 2.38, y: 3.3, z: 1.08 }, cocks: drainCocks({ x: 3.95, y: CYLINDER_Y, r: 0.34, outside: true }, 2) }
    : { chimney: { x: 3.25, y: 3.85 }, safetyValves: { x: -1.25, y: 3.45 }, whistle: { x: -1.65, y: 3.95 }, filler: { x: 2.1, y: 3.0, z: 1.0 }, cocks: drainCocks({ x: 3.5, y: 0.8, r: 0.3, outside: false }, 2) };
}

// ---- Engines ----------------------------------------------------------------------
//
// Both engines are built from the same parts, shaped as the real things were:
// a boiler with a Belpaire firebox (square-shouldered, flat-topped) behind
// it and a smokebox on a saddle ahead, turned fittings (chimney, dome, pop
// safety valves), side tanks with rounded front corners, a bunker with its
// rear corners rounded and coal rails round the top, and a cab with a
// curved roof. The running plate carries a valance along each side, with
// steps under the cab and at the front, and sandboxes ahead of the tanks.

/** A turned part, its profile given as [radius, height] pairs from the bottom. */
function turned(profile: Array<[number, number]>, m: THREE.Material, x: number, y: number, z = 0, segments = 24): THREE.Mesh {
  const g = new THREE.LatheGeometry(
    profile.map(([r, h]) => new THREE.Vector2(r, h)),
    segments,
  );
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  return mesh;
}

/** Points round a quarter circle, from angle a0 to a1 (radians), centre (cx, cy). */
function arc(cx: number, cy: number, r: number, a0: number, a1: number, n = 6): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/** A plated slab: a side-view shape extruded `depth` across the engine, at z. */
function platedShape(shape: THREE.Shape, depth: number, z: number, m: THREE.Material = paint.plate): THREE.Mesh {
  const mesh = new THREE.Mesh(scaleShapeUVs(slab(shape, depth, 12), PLATE_TILE), m);
  mesh.position.z = z;
  return mesh;
}

/** The chimney: a flared base on the smokebox, a tapering barrel and a rolled lip. */
function chimney(x: number, base: number, height: number, r: number): THREE.Mesh {
  return turned(
    [
      [r * 1.55, -0.18],
      [r * 1.5, 0.02],
      [r * 1.1, 0.1],
      [r * 0.98, 0.18],
      [r * 0.92, height - 0.2],
      [r * 1.06, height - 0.1],
      [r * 1.13, height - 0.03],
      [r * 1.1, height],
      [r * 0.84, height],
      [r * 0.8, height - 0.15],
    ],
    MATERIALS.black,
    x,
    base,
    0,
    28,
  );
}

/** Swindon's chimney: the same, drawn in to a deep polished copper cap. */
function copperChimney(g: THREE.Group, x: number, base: number, height: number, r: number): void {
  g.add(
    turned([[r * 1.55, -0.18], [r * 1.5, 0.02], [r * 1.12, 0.1], [r * 1.0, 0.18], [r * 0.94, height - 0.2]], MATERIALS.black, x, base, 0, 28),
    turned([[r * 0.94, height - 0.2], [r * 1.0, height - 0.16], [r * 1.2, height - 0.08], [r * 1.24, height - 0.03], [r * 1.18, height], [r * 0.86, height], [r * 0.82, height - 0.15]], COPPER, x, base, 0, 28),
  );
}

/** Its safety valves, in a tall polished brass bonnet on the barrel, with the feed pipes down each side from it. */
function brassBonnet(g: THREE.Group, x: number, base: number, r: number): void {
  g.add(turned([[0.27, -0.1], [0.25, 0.02], [0.18, 0.12], [0.155, 0.3], [0.17, 0.42], [0.18, 0.45], [0.13, 0.46], [0.12, 0.4]], MATERIALS.brass, x, base, 0, 24));
  for (const side of [-1, 1]) g.add(box(0.07, 0.6, 0.05, paint.boiler, x, base - 0.31, side * (r * 0.75)).rotateX(side * 0.6));
}

/** Its number, cast in brass, on each side of the cab; and painted on the buffer beam at `front`. */
function swindonNumber(g: THREE.Group, number: string, x: number, y: number, z: number, front: number): void {
  const plate = register(new THREE.MeshStandardMaterial({ map: cabNumberPlate(number), roughness: 0.4, metalness: 0.5 }));
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.25, 0.02), [MATERIALS.brass, MATERIALS.brass, MATERIALS.brass, MATERIALS.brass, plate, plate]);
    m.position.set(x, y, side * (z + 0.008));
    g.add(m);
  }
  const painted = register(new THREE.MeshStandardMaterial({ map: engineLettering(number, 0.62, 0.24, 0.2, null), transparent: true, roughness: 0.6 }));
  painted.depthWrite = false;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.24).rotateY(Math.PI / 2), painted);
  m.position.set(front + 0.03, BUFFER_HEIGHT, 0.42);
  g.add(m);
}

/** A nameplate curved over a splasher: `R` from the wheel's centre at (x, y), its letters round the arch. */
function archedPlate(g: THREE.Group, name: string, x: number, y: number, R: number, z: number): void {
  const height = 0.17;
  const length = Math.min(1.9, 0.3 + name.length * 0.085);
  const span = length / (R + height / 2);
  const face = new THREE.RingGeometry(R, R + height, 24, 1, Math.PI / 2 - span / 2, span);
  const at = face.getAttribute('position');
  const uv = face.getAttribute('uv');
  for (let i = 0; i < at.count; i++) {
    const [px, py] = [at.getX(i), at.getY(i)];
    uv.setXY(i, 0.5 - (Math.atan2(py, px) - Math.PI / 2) / span, (Math.hypot(px, py) - R) / height);
  }
  const plate = register(new THREE.MeshStandardMaterial({ map: namePlate(name, length, height), roughness: 0.4, metalness: 0.5 }));
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(face, plate);
    if (side < 0) m.rotation.y = Math.PI;
    m.position.set(x, y, side * z);
    g.add(m);
  }
}

/** The dome: a flared skirt on the boiler, straight sides and a rounded cap. */
function dome(x: number, base: number, r: number, height: number): THREE.Mesh {
  const cap = height - r;
  const profile: Array<[number, number]> = [
    [r * 1.3, -0.15],
    [r * 1.22, 0],
    [r * 1.05, 0.07],
    [r, 0.14],
    ...arc(0, cap, r, 0, Math.PI / 2, 8),
  ];
  return turned(profile, MATERIALS.black, x, base);
}

/** Ross pop safety valves: a pair of brass columns on a casing. */
function popValves(g: THREE.Group, x: number, base: number): void {
  g.add(box(0.36, 0.12, 0.5, MATERIALS.black, x, base + 0.06, 0));
  for (const z of [-0.12, 0.12]) {
    g.add(
      turned(
        [
          [0.07, 0],
          [0.06, 0.12],
          [0.085, 0.2],
          [0.08, 0.26],
          [0, 0.27],
        ],
        MATERIALS.brass,
        x,
        base + 0.12,
        z,
        14,
      ),
    );
  }
}

/** The whistle: a brass bell on a stem, above the cab front. */
function whistle(g: THREE.Group, x: number, base: number, top: number): void {
  g.add(
    turned(
      [
        [0.02, 0],
        [0.02, top - base - 0.22],
        [0.05, top - base - 0.2],
        [0.05, top - base - 0.02],
        [0.03, top - base],
        [0, top - base],
      ],
      MATERIALS.brass,
      x,
      base,
      0,
      12,
    ),
  );
}

/**
 * The smokebox on its saddle, with a dished door, a dart handle and the
 * door's hinge straps; `front` is the face of the door.
 */
function smokebox(g: THREE.Group, x: number, length: number, y: number, r: number, frameTop: number): void {
  g.add(cylinderX(r, length, MATERIALS.black, x, y, 0, 32));
  g.add(box(length * 0.8, y - frameTop, r * 1.3, MATERIALS.black, x, (y + frameTop) / 2, 0)); // the saddle
  const front = x + length / 2;
  const door = turned(
    [
      [r * 1.02, 0],
      [r * 0.98, 0.03],
      [r * 0.8, 0.07],
      [r * 0.45, 0.1],
      [0, 0.11],
    ],
    MATERIALS.black,
    0,
    0,
  );
  door.rotation.z = -Math.PI / 2;
  door.position.set(front, y, 0);
  g.add(door);
  // A ring round the door's edge, the dart in the middle and two hinge straps.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, 0.03, 8, 32).rotateY(Math.PI / 2), MATERIALS.ironwork);
  ring.position.set(front + 0.02, y, 0);
  g.add(ring);
  g.add(cylinderX(0.05, 0.12, MATERIALS.rod, front + 0.14, y, 0, 10));
  g.add(box(0.03, 0.04, 0.42, MATERIALS.rod, front + 0.2, y, 0));
  for (const dy of [-0.32, 0.32]) g.add(box(0.03, 0.06, r * 1.3, MATERIALS.ironwork, front + 0.07, y + dy * r, -r * 0.35));
}

/**
 * A Belpaire firebox: flat on top and square at the shoulders, just above
 * the boiler, running from the cab front forward `length`.
 */
function belpaire(g: THREE.Group, cabFront: number, length: number, bottom: number, top: number, halfWidth: number): void {
  const s = new THREE.Shape();
  const r = 0.28;
  s.moveTo(-halfWidth, bottom);
  s.lineTo(halfWidth, bottom);
  s.lineTo(halfWidth, top - r);
  s.quadraticCurveTo(halfWidth, top, halfWidth - r, top);
  s.lineTo(-halfWidth + r, top);
  s.quadraticCurveTo(-halfWidth, top, -halfWidth, top - r);
  s.closePath();
  const geometry = scaleShapeUVs(new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, curveSegments: 8 }), [BOILER_TILE, BOILER_TILE]);
  // The shape is across the engine; extruded along +z, turned to run along -x from the front.
  geometry.rotateY(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, paint.boiler);
  mesh.position.x = cabFront + length;
  g.add(mesh);
}

/**
 * An engine's livery: "LMS" on the tank sides (lined out in red on a
 * passenger engine), the number on the bunker sides, and the number again
 * on a cast plate on the smokebox door.
 */
function engineLivery(
  g: THREE.Group,
  v: Vehicle,
  tank: { x0: number; x1: number; y0: number; y1: number; z: number },
  bunkerSide: { x0: number; x1: number; y0: number; y1: number; z: number },
  plate: { x: number; y: number },
  lined: boolean,
): void {
  const { number } = parseLabel(v.label);
  const panel = (p: typeof tank, text: string, size: number) => {
    const length = p.x1 - p.x0;
    const height = p.y1 - p.y0;
    decal(g, () => engineLettering(text, length, height, size, lined ? 0.08 : null), length, height, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, p.z);
  };
  panel(tank, 'LMS', 0.36);
  panel(bunkerSide, number, 0.3);
  const cast = register(new THREE.MeshStandardMaterial({ map: smokeboxPlate(number), roughness: 0.45, metalness: 0.4 }));
  const p = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.46), [cast, MATERIALS.black, MATERIALS.black, MATERIALS.black, MATERIALS.black, MATERIALS.black]);
  p.position.set(plate.x, plate.y, 0);
  g.add(p);
}

/** Handrails along each side of the boiler on stanchions, and across the smokebox front. */
function handrails(g: THREE.Group, x0: number, x1: number, y: number, z: number): void {
  for (const side of [-1, 1]) {
    g.add(cylinderX(0.016, x1 - x0, MATERIALS.rod, (x0 + x1) / 2, y, side * z, 8));
    for (let x = x0 + 0.3; x < x1; x += 1.1) g.add(box(0.03, 0.03, 0.1, MATERIALS.rod, x, y, side * (z - 0.05)));
  }
}

/**
 * A side tank seen from the side: from `back` to `front`, standing on the
 * running plate at `bottom`, `top` high, the front top corner rounded (or,
 * with `slope`, cut down in a slope for the driver's view).
 */
function sideTank(g: THREE.Group, back: number, front: number, bottom: number, top: number, z: number, width: number, slope = 0): void {
  const s = new THREE.Shape();
  const r = 0.32;
  s.moveTo(back, bottom);
  s.lineTo(front, bottom);
  s.lineTo(front, top - slope - r);
  s.quadraticCurveTo(front, top - slope, front - r, top - slope + r * 0.2);
  if (slope > 0) s.lineTo(front - slope * 2.2, top);
  s.lineTo(back, top);
  s.closePath();
  g.add(platedShape(s, width, z));
  // The filler on top, towards the front, and a beading strip along the top edge.
  g.add(cylinderX(0.15, 0.1, MATERIALS.black, front - 0.9 - slope * 2.2, top + 0.05, z, 14).rotateZ(Math.PI / 2));
  g.add(box(front - back - r - slope * 2.2, 0.04, width + 0.04, MATERIALS.ironwork, (back + front - r - slope * 2.2) / 2, top + 0.02, z));
}

/** The bunker, its back corners rounded in plan, with coal rails round the top and the coal heaped inside. */
function bunker(g: THREE.Group, front: number, back: number, bottom: number, top: number, halfWidth: number): void {
  const s = new THREE.Shape();
  const r = 0.3;
  // Plan: x along, the shape's y across (z).
  s.moveTo(front, -halfWidth);
  s.lineTo(front, halfWidth);
  s.lineTo(back + r, halfWidth);
  s.quadraticCurveTo(back, halfWidth, back, halfWidth - r);
  s.lineTo(back, -halfWidth + r);
  s.quadraticCurveTo(back, -halfWidth, back + r, -halfWidth);
  s.closePath();
  const geometry = scaleShapeUVs(new THREE.ExtrudeGeometry(s, { depth: top - bottom, bevelEnabled: false, curveSegments: 8 }), PLATE_TILE);
  // Stand it up: extrusion along z becomes up, the shape's y becomes z.
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, paint.plate);
  mesh.position.y = bottom;
  // rotateX(-90°) sends shape y to -z; the shape is symmetrical, so no matter.
  g.add(mesh);
  // Coal rails: three bars round the sides and back, on short stanchions.
  for (const k of [1, 2, 3]) {
    const y = top + k * 0.1;
    for (const side of [-1, 1]) g.add(box(front - back - 0.2, 0.025, 0.025, MATERIALS.black, (front + back) / 2 + 0.1, y, side * (halfWidth - 0.03)));
    g.add(box(0.025, 0.025, 2 * halfWidth - 0.3, MATERIALS.black, back + 0.03, y, 0));
  }
  for (const side of [-1, 1]) for (const x of [front - 0.1, (front + back) / 2, back + 0.2]) g.add(box(0.03, 0.32, 0.03, MATERIALS.black, x, top + 0.16, side * (halfWidth - 0.03)));
  // The coal: a heap, not a slab.
  const heap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), MATERIALS.coal);
  heap.scale.set((front - back) / 2 - 0.1, 0.35, halfWidth - 0.1);
  heap.position.set((front + back) / 2, top - 0.05, 0);
  g.add(heap);
}

/**
 * The running plate with its valance: level at `y` from the back to `dropAt`,
 * then (for an engine with outside cylinders) curving down to `dropTo` ahead
 * of them, on to the front buffer beam. Steps hang below it at `steps` ([x, the plate's height there]).
 */
function runningPlate(g: THREE.Group, back: number, front: number, y: number, halfWidth: number, steps: Array<[number, number]>, drop?: { at: number; to: number }): void {
  const s = new THREE.Shape();
  const T = 0.07; // the plate
  const V = 0.2; // the valance's depth below it
  const top: Array<[number, number]> = [[back, y]];
  if (drop) {
    top.push([drop.at, y]);
    const r = (y - drop.to) / 2;
    top.push(...arc(drop.at, y - r, r, Math.PI / 2, 0, 5).slice(1));
    top.push(...arc(drop.at + 2 * r, drop.to + r, r, Math.PI, Math.PI * 1.5, 5).slice(1));
  }
  top.push([front, drop ? drop.to : y]);
  s.moveTo(top[0]![0], top[0]![1]);
  for (const [x, yy] of top.slice(1)) s.lineTo(x, yy);
  for (const [x, yy] of [...top].reverse()) s.lineTo(x, yy - T);
  s.closePath();
  const plate = slab(s, 2 * halfWidth, 6);
  g.add(new THREE.Mesh(plate, MATERIALS.black));
  // The valance: the same line, deeper, just at the edges.
  const v = new THREE.Shape();
  v.moveTo(top[0]![0], top[0]![1]);
  for (const [x, yy] of top.slice(1)) v.lineTo(x, yy);
  for (const [x, yy] of [...top].reverse()) v.lineTo(x, yy - V);
  v.closePath();
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(slab(v, 0.04, 6), MATERIALS.black);
    m.position.z = side * (halfWidth - 0.02);
    g.add(m);
  }
  // Steps: a hanger plate with two treads, each side.
  for (const [x, top] of steps) {
    for (const side of [-1, 1]) {
      const y = top;
      g.add(box(0.06, 0.75, 0.03, MATERIALS.black, x - 0.2, y - 0.45, side * (halfWidth - 0.05)));
      g.add(box(0.06, 0.75, 0.03, MATERIALS.black, x + 0.2, y - 0.45, side * (halfWidth - 0.05)));
      for (const dy of [0.35, 0.72]) g.add(box(0.46, 0.03, 0.2, MATERIALS.black, x, y - dy, side * (halfWidth - 0.12)));
    }
  }
}

/** A sandbox on the running plate, each side. */
function sandboxes(g: THREE.Group, x: number, y: number, z: number): void {
  for (const side of [-1, 1]) {
    g.add(box(0.42, 0.34, 0.3, MATERIALS.black, x, y + 0.17, side * z));
    g.add(cylinderX(0.06, 0.04, MATERIALS.ironwork, x, y + 0.36, side * z).rotateZ(Math.PI / 2));
  }
}

/**
 * A window in a cab's front or back sheet, z across from the centreline
 * (one each side) and y up, its middle where a man looks through it:
 * round, of radius r, or a tall pane. A pane has a level sill, upright
 * sides and rounded corners, its top `outer` high at the side nearest the
 * cab's side and `inner` at the side nearest the boiler, so that it can
 * slope with the roof.
 */
export interface Lookout {
  z: number;
  y: number;
  r?: number;
  pane?: { half: number; sill: number; outer: number; inner: number; corner: number };
}

/** A lookout's outline, across (x) and up, on one side (±1), `grow` bigger all round. */
export function lookoutOutline<T extends THREE.Path>(path: T, l: Lookout, side: number, grow = 0): T {
  if (!l.pane) {
    path.absarc(side * l.z, l.y, (l.r ?? 0.2) + grow, 0, Math.PI * 2, true);
    return path;
  }
  const { half, sill, outer, inner, corner } = l.pane;
  const [a, b] = [side * (l.z - half - grow), side * (l.z + half + grow)];
  const points = [[a, sill - grow], [b, sill - grow], [b, outer + grow], [a, inner + grow]].map(([x, y]) => new THREE.Vector2(x, y));
  points.forEach((p, i) => {
    const towards = (q: THREE.Vector2) => p.clone().add(q.clone().sub(p).setLength(corner + grow));
    const from = towards(points[(i + 3) % 4]!);
    const to = towards(points[(i + 1) % 4]!);
    if (i === 0) path.moveTo(from.x, from.y);
    else path.lineTo(from.x, from.y);
    path.quadraticCurveTo(p.x, p.y, to.x, to.y);
  });
  path.closePath();
  return path;
}

/** A cab's shape: as `JINTY_CAB`, plus the side opening (from the back, along, and up). */
export interface CabSpec {
  front: number;
  back: number;
  halfWidth: number;
  floor: number;
  eaves: number;
  lookout: Lookout;
  rise: number;
  opening: { x0: number; x1: number; y0: number; y1: number };
  /** The back sheet's height: low over a bunker, or full. */
  backSheet: number;
  /** No back sheet: the cab is open to the tender behind. */
  openBack?: boolean;
  /** A glazed window ahead of the opening, along from the back and up like it. */
  window?: { x0: number; x1: number; y0: number; y1: number };
  /** The opening is cut into the side sheet's back edge, its corners rounded (x0 is then 0). */
  cutaway?: boolean;
  /** The opening is a window whose glass slides ahead, behind the fixed window's: framed. */
  sliding?: boolean;
  /** How far the roof reaches back past the side sheets, over the gap to the tender. */
  roofReach?: number;
}

/**
 * A cab side's sheet, in x from the cab's back and y up from the rails,
 * with its window and opening cut: from `bottom` to the eaves, standing
 * `inset` in from its ends (the lining inside the cab is cut to the same).
 */
export function cabSide(c: CabSpec, bottom: number, inset = 0): THREE.Shape {
  const { x0, x1, y0, y1 } = c.opening;
  const length = c.front - c.back;
  const s = new THREE.Shape();
  s.moveTo(inset, bottom);
  s.lineTo(length - inset, bottom);
  s.lineTo(length - inset, c.eaves);
  s.lineTo(inset, c.eaves);
  if (c.cutaway) {
    const r = 0.28;
    s.lineTo(inset, y1);
    s.lineTo(x1 - r, y1);
    s.quadraticCurveTo(x1, y1, x1, y1 - r);
    s.lineTo(x1, y0 + r);
    s.quadraticCurveTo(x1, y0, x1 - r, y0);
    s.lineTo(inset, y0);
  }
  s.closePath();
  const hole = (o: { x0: number; x1: number; y0: number; y1: number }, r: number) => {
    const p = new THREE.Path();
    p.moveTo(o.x0, o.y0);
    p.lineTo(o.x0, o.y1 - r);
    p.quadraticCurveTo(o.x0, o.y1, o.x0 + r, o.y1);
    p.lineTo(o.x1 - r, o.y1);
    p.quadraticCurveTo(o.x1, o.y1, o.x1, o.y1 - r);
    p.lineTo(o.x1, o.y0);
    p.closePath();
    s.holes.push(p);
  };
  if (!c.cutaway) hole({ x0, x1, y0, y1 }, c.sliding ? 0.03 : 0.18);
  if (c.window) hole(c.window, c.sliding ? 0.03 : 0.12);
  return s;
}

/**
 * Covers over the tops of the coupled wheels that reach up through a cab's
 * floor, in its front corners: low boxes against the sides.
 */
function wheelCovers(g: THREE.Group, spec: VehicleSpec, c: CabSpec): void {
  const under = c.floor + 0.05; // the top of the boards
  spec.axleOffsets.forEach((x, i) => {
    const r = (spec.wheelDiameters?.[i] ?? spec.wheelDiameter) / 2 + FLANGE_DEPTH;
    if (2 * r <= under) return;
    const reach = Math.sqrt(r * r - (under - r) ** 2);
    const x1 = Math.min(c.front, x + reach);
    const x0 = Math.max(c.back, x - reach);
    if (x1 - x0 < 0.02) return;
    const high = Math.min(Math.max(x, x0), x1);
    const top = r + Math.sqrt(r * r - (high - x) ** 2) + 0.03;
    for (const side of [-1, 1]) g.add(box(x1 - x0 + 0.03, top - c.floor, c.halfWidth - 0.73, MATERIALS.black, (x0 + x1 - 0.03) / 2, (top + c.floor) / 2, side * ((c.halfWidth + 0.61) / 2)));
  });
}

/**
 * The Jinty's cab, hollow so it can be stood in: the spectacle plate at the
 * front with its tall lookouts, side sheets with their big openings, the
 * back sheet against the bunker, and a roof curved across. Dimensions are in
 * `JINTY_CAB`; the fittings inside belong to the footplate (render/cab.ts).
 */
export const JINTY_CAB = {
  front: -1.65,
  back: -3.65,
  halfWidth: 1.3,
  floor: 1.34,
  eaves: 3.62,
  /** The spectacle plate's lookouts: tall, with rounded corners, above the tanks. */
  lookout: { z: 0.94, y: 3.2, pane: { half: 0.15, sill: 2.94, outer: 3.48, inner: 3.48, corner: 0.1 } },
};

export const SHEET = 0.05;
/** A cab window's glass, seen through from both sides. */
const cabGlass = mat(0xb9c8c8, 0.08);
cabGlass.transparent = true;
cabGlass.opacity = 0.22;
cabGlass.depthWrite = false;
cabGlass.side = THREE.DoubleSide;

/**
 * A plate in the vehicle's yz plane (across the engine) with a lookout each side, at
 * `x`. With `roof` its top follows the curved roof up to the crown, so it
 * meets the roof all the way across.
 */
function crossPlate(
  width: number,
  bottom: number,
  top: number,
  look: Lookout,
  x: number,
  m: THREE.Material,
  roof?: { halfWidth: number; rise: number },
) {
  const s = new THREE.Shape();
  s.moveTo(-width, bottom);
  s.lineTo(width, bottom);
  if (roof) {
    const R = (roof.halfWidth ** 2 + roof.rise ** 2) / (2 * roof.rise);
    const y = (z: number) => top + roof.rise - R + Math.sqrt(R * R - z * z);
    for (let k = 0; k <= 16; k++) {
      const z = width - (2 * width * k) / 16;
      s.lineTo(z, y(z));
    }
  } else {
    s.lineTo(width, top);
    s.lineTo(-width, top);
  }
  s.closePath();
  for (const side of [-1, 1]) s.holes.push(lookoutOutline(new THREE.Path(), look, side));
  const g = scaleShapeUVs(slab(s, SHEET, 24), PLATE_TILE);
  // Shape x is across the engine: turning it about y puts it on -z, which suits a symmetrical plate.
  g.rotateY(Math.PI / 2);
  const mesh = new THREE.Mesh(g, m);
  mesh.position.x = x;
  return mesh;
}

/** The curved roof: an arc of a big circle across the cab, `rise` above the eaves at the middle. */
function curvedRoof(length: number, halfWidth: number, eaves: number, rise: number, m: THREE.Material): THREE.Mesh {
  const R = (halfWidth * halfWidth + rise * rise) / (2 * rise);
  const half = Math.asin(halfWidth / R);
  const g = slab(annulus(R + 0.04, R, Math.PI / 2 - half, Math.PI / 2 + half), length, 24);
  g.translate(0, eaves + rise - R, 0);
  g.rotateY(Math.PI / 2);
  return new THREE.Mesh(g, m);
}


/**
 * A cab, hollow so it can be stood in: the spectacle plate at the front with
 * its lookouts, side sheets with their big openings, the back sheet
 * against the bunker, a roof curved across with a rain strip and a
 * ventilator, and a boarded floor.
 */
function cabShell(c: CabSpec): THREE.Group {
  const g = new THREE.Group();
  const look = c.lookout;
  // Spectacle plate, cut round the firebox (the backhead fills the gap below).
  // The roof's underside, which the front and back sheets rise to meet.
  const under = { halfWidth: c.halfWidth + 0.1, rise: c.rise };
  g.add(crossPlate(c.halfWidth, c.floor, c.eaves, look, c.front, paint.plate, under));
  if (look.pane) {
    // The frames of its windows, through the plate and the lining inside.
    for (const side of [-1, 1]) {
      const frame = lookoutOutline(new THREE.Shape(), look, side, 0.022);
      frame.holes.push(lookoutOutline(new THREE.Path(), look, side, -0.008));
      const mesh = new THREE.Mesh(slab(frame, 0.1, 6).rotateY(Math.PI / 2), MATERIALS.black);
      mesh.position.x = c.front - 0.01;
      g.add(mesh);
    }
  }
  // Back sheet, with lookouts over the bunker.
  if (!c.openBack) g.add(crossPlate(c.halfWidth, c.backSheet, c.eaves, { z: 0.62, y: (c.backSheet + c.eaves) / 2 + 0.05, r: 0.16 }, c.back, paint.plate, under));
  const length = c.front - c.back;
  for (const side of [-1, 1]) {
    const { x0, x1, y0, y1 } = c.opening;
    const z = side * (c.halfWidth - SHEET / 2);
    const sheet = new THREE.Mesh(scaleShapeUVs(slab(cabSide(c, c.floor - 0.06), SHEET, 8), PLATE_TILE), paint.plate);
    sheet.position.set(c.back, 0, z);
    g.add(sheet);
    // Handrails for climbing up: each side of the opening, or at the cab's open back edge.
    for (const x of c.openBack ? [c.back + 0.02] : [c.back + x0 - 0.04, c.back + x1 + 0.04]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 8), MATERIALS.brass);
      rail.position.set(x, c.floor + 0.55, side * (c.halfWidth + 0.04));
      g.add(rail);
    }
    // The sill, and round framed windows the frames, with the glass in the fixed one.
    g.add(box(x1 - x0, 0.03, 0.03, MATERIALS.ironwork, c.back + (x0 + x1) / 2, y0 - 0.02, side * c.halfWidth));
    const framed = [...(c.window ? [c.window] : []), ...(c.sliding ? [c.opening] : [])];
    for (const f of framed) {
      const x = c.back + (f.x0 + f.x1) / 2;
      const y = (f.y0 + f.y1) / 2;
      const w = f.x1 - f.x0;
      const h = f.y1 - f.y0;
      for (const e of [f.x0 + 0.012, f.x1 - 0.012]) g.add(box(0.035, h, 0.07, MATERIALS.black, c.back + e, y, z));
      for (const e of [f.y0 + 0.012, f.y1 - 0.012]) g.add(box(w, 0.035, 0.07, MATERIALS.black, x, e, z));
      if (f === c.window) g.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(x, y, z), cabGlass));
    }
    // The rain strip along the roof's edge.
    g.add(box(length + 0.2, 0.04, 0.04, MATERIALS.black, (c.front + c.back) / 2, c.eaves + 0.06, side * (c.halfWidth + 0.05)));
  }
  // An open cab's roof reaches back over the gap to the tender.
  const reach = c.roofReach ?? 0;
  const roof = curvedRoof(length + 0.25 + reach, c.halfWidth + 0.1, c.eaves, c.rise, MATERIALS.roof);
  roof.position.x = (c.front + c.back - reach) / 2;
  g.add(roof);
  // A sliding ventilator on the roof's crown.
  g.add(box(0.7, 0.08, 0.5, MATERIALS.roof, (c.front + c.back) / 2 - 0.2, c.eaves + c.rise + 0.07, 0));
  // The floor of the footplate: wooden boards over the steel.
  g.add(box(length - 0.05, 0.04, 2 * c.halfWidth - 0.1, mat(0x3a2e22, 0.95), (c.front + c.back) / 2, c.floor + 0.02, 0));
  return g;
}

export const JINTY_SHELL: CabSpec = { ...JINTY_CAB, rise: 0.2, opening: { x0: 0.28, x1: 1.6, y0: 2.38, y1: 3.36 }, backSheet: 2.9 };

/** The 2-6-4T's cab, its floor on the running plate, its front over the back of the last coupled wheels. */
const FOWLER_4P_CAB: CabSpec = {
  front: -2.55,
  back: -4.65,
  halfWidth: 1.37,
  floor: 1.46,
  eaves: 3.62,
  // Above the side tanks, beside the firebox.
  lookout: { z: 0.99, y: 3.32, pane: { half: 0.16, sill: 3.22, outer: 3.66, inner: 3.66, corner: 0.09 } },
  rise: 0.34,
  opening: { x0: 0.25, x1: 1.45, y0: 2.5, y1: 3.4 },
  backSheet: 3.0,
};

/**
 * The Fowler 2-6-4T: long side tanks cut down in a slope at the front, a
 * roomy cab and a big bunker, outside cylinders under a running plate that
 * drops ahead of them, a pony truck in front and a bogie under the bunker.
 */
function passengerTank(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const L = v.spec.lengthOverBuffers;
  const frame = L - 2 * BUFFER_LENGTH;
  const black = MATERIALS.black;
  const plateY = 1.46;
  g.add(box(frame, 0.55, 1.2, black, 0, 1.05, 0)); // frames, inside the wheels
  const cab = FOWLER_4P_CAB;
  runningPlate(g, -frame / 2, frame / 2, plateY, 1.35, [[cab.back + 0.85, plateY], [5.0, 1.18]], { at: 4.55, to: 1.18 });
  const boilerR = 0.8;
  const boilerY = 2.62;
  g.add(boilerX(boilerR, 4.3, 2.0, boilerY)); // the barrel, from the firebox to the smokebox
  belpaire(g, cab.front, 0.45 - cab.front, plateY, boilerY + boilerR + 0.1, 0.8);
  smokebox(g, 4.95, 1.3, boilerY, boilerR + 0.06, 1.33);
  g.add(chimney(5.0, boilerY + boilerR + 0.02, 0.5, 0.24));
  g.add(dome(1.9, boilerY + boilerR - 0.05, 0.38, 0.62));
  popValves(g, -1.6, boilerY + boilerR + 0.1);
  whistle(g, cab.front + 0.12, boilerY + boilerR + 0.1, 3.95);
  handrails(g, cab.front + 0.1, 5.4, boilerY + 0.42, boilerR + 0.1);
  // Side tanks, cut down at the front so the driver can see past.
  for (const side of [-1, 1]) sideTank(g, cab.front + 0.02, 4.05, plateY, 3.2, side * 1.08, 0.6, 0.35);
  sandboxes(g, 4.45, plateY, 0.95);
  g.add(cabShell(cab));
  wheelCovers(g, v.spec, cab);
  // The backhead, all a hollow cab shows of the boiler.
  g.add(box(0.1, 1.5, 1.5, MATERIALS.ironwork, cab.front - 0.06, plateY + 0.95, 0));
  bunker(g, cab.back, -6.45, plateY, 3.15, 1.33);
  engineLivery(
    g,
    v,
    { x0: cab.front + 0.3, x1: 3.3, y0: plateY + 0.1, y1: 3.1, z: 1.383 },
    { x0: -6.12, x1: cab.back - 0.05, y0: plateY + 0.1, y1: 3.05, z: 1.334 },
    { x: 4.95 + 0.65 + 0.12, y: boilerY + 0.5 },
    true,
  );
  // Outside cylinders, steeply inclined on the real thing; level here.
  for (const side of [-1, 1]) {
    g.add(cylinderX(0.34, 1.1, black, 3.95, CYLINDER_Y, side * 1.1, 20));
    for (const end of [-1, 1]) g.add(cylinderX(0.37, 0.06, MATERIALS.ironwork, 3.95 + end * 0.55, CYLINDER_Y, side * 1.1, 20));
    // Slide bars, above and below the crosshead's path.
    for (const dy of [-0.14, 0.14]) g.add(box(0.95, 0.05, 0.06, MATERIALS.rod, 2.93, CYLINDER_Y + dy, side * 1.02));
  }
  drainPipes(g, v.spec);
  buffers(g, v.halfLength);
  return g;
}

/**
 * The Jinty (LMS 3F 0-6-0T): short side tanks with rounded fronts beside a
 * small boiler with a Belpaire firebox, inside cylinders, and the hollow cab
 * the footplate is built in (`JINTY_CAB`).
 */
function tankEngine(v: Vehicle): THREE.Group {
  if (isWorksEngine(v.spec)) return worksEngine(v);
  if (v.spec.name === PANNIER.name) return pannierTank(v);
  if (v.spec.name === LARGE_PRAIRIE.name) return largePrairie(v);
  if (isBigEngine(v.spec)) return passengerTank(v);
  const g = new THREE.Group();
  const L = v.spec.lengthOverBuffers;
  const frame = L - 2 * BUFFER_LENGTH;
  const black = MATERIALS.black;
  const c = JINTY_SHELL;
  g.add(box(frame, 0.5, 1.2, black, 0, 1.0, 0)); // frames, inside the wheels
  runningPlate(g, -frame / 2, frame / 2, c.floor, 1.3, [[-2.7, c.floor], [3.35, c.floor]]);
  const boilerR = 0.72;
  const boilerY = 2.35;
  g.add(boilerX(boilerR, 4.1, 0.65, boilerY)); // the barrel
  belpaire(g, c.front, 1.45, c.floor, boilerY + boilerR + 0.1, 0.72);
  smokebox(g, 3.2, 1.0, boilerY, boilerR + 0.06, 1.25);
  g.add(chimney(3.25, boilerY + boilerR + 0.02, 0.73, 0.23));
  g.add(dome(0.9, boilerY + boilerR - 0.05, 0.36, 0.6));
  popValves(g, -1.25, boilerY + boilerR + 0.1);
  whistle(g, -1.65, c.eaves - 0.1, 3.95);
  handrails(g, -1.5, 3.6, boilerY + 0.4, boilerR + 0.08);
  // Side tanks alongside the boiler.
  for (const side of [-1, 1]) sideTank(g, c.front + 0.02, 3.0, c.floor, 2.9, side * 1.0, 0.55);
  sandboxes(g, 3.35, c.floor, 0.95);
  g.add(cabShell(c));
  wheelCovers(g, v.spec, c);
  bunker(g, c.back, -5.0, c.floor, 2.9, 1.27);
  engineLivery(
    g,
    v,
    { x0: -1.4, x1: 2.6, y0: c.floor + 0.1, y1: 2.8, z: 1.278 },
    { x0: -4.68, x1: c.back - 0.05, y0: c.floor + 0.1, y1: 2.8, z: 1.274 },
    { x: 3.2 + 0.5 + 0.12, y: boilerY + 0.46 },
    false,
  );
  // Cylinders between the frames: inside cylinders, so only their drain pipes show.
  drainPipes(g, v.spec);
  buffers(g, v.halfLength);
  return g;
}

// ---- The Great Western's tanks ------------------------------------------------------

/** A tank side's lettering, and the number on the cab or bunker, as Swindon had them. */
function swindonLivery(g: THREE.Group, v: Vehicle, tank: { x0: number; x1: number; y0: number; y1: number; z: number }, plate: { x: number; y: number; z: number }): void {
  const [length, height] = [tank.x1 - tank.x0, tank.y1 - tank.y0];
  decal(g, () => engineLettering('GREAT WESTERN', length, height, 0.24, null), length, height, (tank.x0 + tank.x1) / 2, (tank.y0 + tank.y1) / 2, tank.z);
  swindonNumber(g, parseLabel(v.label).number, plate.x, plate.y, plate.z, v.halfLength - BUFFER_LENGTH);
}

const PANNIER_TANK = { boilerY: 2.3, boilerR: 0.7, chimney: 3.35, dome: 1.35, valves: 0.3, tank: { front: 3.8, bottom: 1.86, top: 3.0, inner: 0.56, outer: 1.2 } };
const PANNIER_CAB: CabSpec = {
  front: -1.2,
  back: -3.0,
  halfWidth: 1.27,
  floor: 1.34,
  eaves: 3.46,
  // Over the panniers.
  lookout: { z: 0.86, y: 3.25, pane: { half: 0.17, sill: 3.08, outer: 3.4, inner: 3.42, corner: 0.08 } },
  rise: 0.3,
  opening: { x0: 0.3, x1: 1.3, y0: 2.4, y1: 3.24 },
  backSheet: 2.9,
};

/**
 * The 57xx: its water in two panniers slung from the boiler, clear of the
 * running plate so that a man can get at the motion between the frames; a
 * dome, the brass bonnet behind it, and an enclosed cab.
 */
function pannierTank(v: Vehicle): THREE.Group {
  return inPaint(GREEN_PAINT, () => {
    const g = new THREE.Group();
    const p = PANNIER_TANK;
    const c = PANNIER_CAB;
    const half = v.spec.lengthOverBuffers / 2 - BUFFER_LENGTH;
    const top = p.boilerY + p.boilerR;
    g.add(box(2 * half, 0.5, 1.2, MATERIALS.black, 0, 1.0, 0)); // frames, inside the wheels
    runningPlate(g, -half, half, c.floor, 1.3, [[-2.15, c.floor], [3.55, c.floor]]);
    g.add(boilerX(p.boilerR, 3.0, 1.55, p.boilerY));
    belpaire(g, c.front, 1.4, c.floor, top + 0.06, 0.6);
    smokebox(g, 3.4, 0.9, p.boilerY, p.boilerR + 0.04, 1.25);
    g.add(chimney(p.chimney, top + 0.02, 0.7, 0.21));
    g.add(dome(p.dome, top - 0.05, 0.34, 0.6));
    brassBonnet(g, p.valves, top, p.boilerR);
    whistle(g, c.front + 0.15, top + 0.04, 3.8);
    // The panniers: their section, across and up, run along the boiler.
    const t = p.tank;
    const r = 0.2;
    for (const side of [-1, 1]) {
      const s = new THREE.Shape();
      s.moveTo(t.inner, t.bottom);
      s.lineTo(t.outer - r, t.bottom);
      s.quadraticCurveTo(t.outer, t.bottom, t.outer, t.bottom + r);
      s.lineTo(t.outer, t.top - r);
      s.quadraticCurveTo(t.outer, t.top, t.outer - r, t.top);
      s.lineTo(t.inner - 0.2, t.top);
      s.closePath();
      const length = t.front - c.front - 0.02;
      const geometry = scaleShapeUVs(new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, curveSegments: 6 }), PLATE_TILE);
      // Across becomes across on this side or the other: turned about, not mirrored, so its faces still look out.
      geometry.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const m = new THREE.Mesh(geometry, paint.plate);
      m.position.x = side > 0 ? t.front : c.front + 0.02;
      g.add(m);
      g.add(cylinderX(0.15, 0.1, MATERIALS.black, t.front - 0.9, t.top + 0.05, side * 0.9, 14).rotateZ(Math.PI / 2));
    }
    handrails(g, c.front + 0.2, 3.7, t.top - 0.12, t.outer + 0.05);
    sandboxes(g, 3.6, c.floor, 1.0);
    g.add(cabShell(c));
    wheelCovers(g, v.spec, c);
    bunker(g, c.back, -half + 0.02, c.floor, 2.9, 1.24);
    swindonLivery(g, v, { x0: c.front + 0.4, x1: t.front - 0.3, y0: t.bottom + 0.22, y1: t.top - 0.22, z: t.outer + 0.004 }, { x: (c.back - half) / 2, y: 2.35, z: 1.24 });
    drainPipes(g, v.spec);
    buffers(g, v.halfLength);
    return g;
  });
}

const PRAIRIE = {
  plateY: 1.46,
  boiler: { y: 2.55, r0: 0.8, r1: 0.7, x0: -0.15, x1: 3.55 },
  smokebox: { x: 4.1, length: 1.25 },
  valves: 1.75,
  tankTop: 3.0,
  cylinder: { x: 3.95, y: 1.0, r: 0.34 },
};
const PRAIRIE_CAB: CabSpec = {
  front: -2.1,
  back: -4.1,
  halfWidth: 1.33,
  floor: 1.46,
  eaves: 3.5,
  lookout: { z: 0.99, y: 3.25, pane: { half: 0.16, sill: 3.08, outer: 3.44, inner: 3.46, corner: 0.08 } },
  rise: 0.32,
  opening: { x0: 0.3, x1: 1.45, y0: 2.45, y1: 3.28 },
  backSheet: 2.95,
};

/** The Large Prairie: a domeless taper boiler, long side tanks sloped at the front, outside cylinders, and a pony truck at each end. */
function largePrairie(v: Vehicle): THREE.Group {
  return inPaint(GREEN_PAINT, () => {
    const g = new THREE.Group();
    const p = PRAIRIE;
    const b = p.boiler;
    const c = PRAIRIE_CAB;
    const half = v.spec.lengthOverBuffers / 2 - BUFFER_LENGTH;
    g.add(box(2 * half, 0.55, 1.2, MATERIALS.black, 0, 1.05, 0)); // frames, inside the wheels
    runningPlate(g, -half, half, p.plateY, 1.33, [[c.back + 0.85, p.plateY], [5.15, 1.2]], { at: 4.75, to: 1.2 });
    g.add(taperBoiler(b.r0, b.r1, b.x0, b.x1, b.y));
    belpaire(g, c.front, b.x0 - c.front + 0.02, p.plateY, b.y + b.r0 + 0.08, b.r0);
    smokebox(g, p.smokebox.x, p.smokebox.length, b.y, b.r1 + 0.05, 1.4);
    copperChimney(g, p.smokebox.x, b.y + b.r1 + 0.04, 0.6, 0.22);
    brassBonnet(g, p.valves, b.y + (b.r0 + b.r1) / 2, (b.r0 + b.r1) / 2);
    whistle(g, c.front + 0.15, b.y + b.r0 + 0.06, 3.85);
    handrails(g, c.front + 0.1, 4.6, b.y + 0.4, b.r0 + 0.08);
    for (const side of [-1, 1]) sideTank(g, c.front + 0.02, 3.15, p.plateY, p.tankTop, side * 1.05, 0.56, 0.35);
    sandboxes(g, 3.6, p.plateY, 0.98);
    g.add(cabShell(c));
    wheelCovers(g, v.spec, c);
    // The backhead, all a hollow cab shows of the boiler.
    g.add(box(0.1, 1.5, 1.4, MATERIALS.ironwork, c.front - 0.06, p.plateY + 0.95, 0));
    bunker(g, c.back, -half + 0.02, p.plateY, 2.95, 1.3);
    const cyl = p.cylinder;
    for (const side of [-1, 1]) {
      g.add(cylinderX(cyl.r, 1.1, MATERIALS.black, cyl.x, cyl.y, side * 1.1, 20));
      for (const end of [-1, 1]) g.add(cylinderX(cyl.r + 0.03, 0.06, MATERIALS.ironwork, cyl.x + end * 0.55, cyl.y, side * 1.1, 20));
      for (const dy of [-0.14, 0.14]) g.add(box(1.0, 0.05, 0.06, MATERIALS.rod, cyl.x - 1.05, cyl.y + dy, side * 1.02));
    }
    swindonLivery(g, v, { x0: c.front + 0.3, x1: 2.3, y0: p.plateY + 0.1, y1: p.tankTop - 0.1, z: 1.335 }, { x: (c.back - half) / 2, y: 2.3, z: 1.3 });
    drainPipes(g, v.spec);
    buffers(g, v.halfLength);
    return g;
  });
}

// ---- The works's engine ------------------------------------------------------------
//
// An Andrew Barclay 0-4-0 saddle tank: a short boiler with the tank slung
// over it like a saddle, sides hanging down past its middle; a smokebox
// and a tall chimney ahead, a dome on the tank, the safety valves on the
// firebox in front of the cab, and outside cylinders low down at the front
// driving the rear wheels. A small cab with round spectacles over the
// tank, and a bunker behind. Painted and lettered in the works's colours.

const WORKS = {
  plateY: 1.12,
  boiler: { y: 1.9, r: 0.6 },
  smokebox: { x: 2.2, length: 0.85, r: 0.66 },
  chimney: { x: 2.25, height: 0.98, r: 0.19 },
  /** The saddle tank: across ±halfWidth, sides from `bottom` to `shoulder`, rising in a curve to `top`; from the cab to `front`. */
  tank: { front: 1.74, halfWidth: 1.0, bottom: 1.5, shoulder: 2.12, top: 2.78 },
  cylinder: { x: 2.35, y: 0.7, r: 0.23, length: 0.8 },
  bunker: { back: -2.98, top: 2.25, halfWidth: 1.05 },
  cab: {
    front: -0.95,
    back: -2.6,
    halfWidth: 1.2,
    floor: 1.12,
    eaves: 3.3,
    lookout: { z: 0.62, y: 2.95, r: 0.17 },
    rise: 0.2,
    opening: { x0: 0.15, x1: 1.25, y0: 2.07, y1: 3.15 },
    backSheet: 2.3,
  } as CabSpec,
};

/** The saddle tank's cross-section, across (x) and up (y). */
function saddleSection(): THREE.Shape {
  const t = WORKS.tank;
  const s = new THREE.Shape();
  s.moveTo(-t.halfWidth, t.bottom);
  s.lineTo(t.halfWidth, t.bottom);
  s.lineTo(t.halfWidth, t.shoulder);
  // Over the top: half an ellipse from shoulder to shoulder.
  const rise = t.top - t.shoulder;
  for (let i = 1; i < 24; i++) {
    const a = (Math.PI * i) / 24;
    s.lineTo(t.halfWidth * Math.cos(a), t.shoulder + rise * Math.sin(a));
  }
  s.lineTo(-t.halfWidth, t.shoulder);
  s.closePath();
  return s;
}

function worksEngine(v: Vehicle): THREE.Group {
  const works = parseWorksEngine(v.label);
  const livery = worksLivery(works?.kind ?? 'colliery', works?.works ?? v.label);
  return inPaint(worksPaint(livery.body), () => {
    const g = new THREE.Group();
    const w = WORKS;
    const c = w.cab;
    const half = v.spec.lengthOverBuffers / 2;
    const frame = 2 * (half - BUFFER_LENGTH);
    const black = MATERIALS.black;
    // Frames inside the wheels, deep at this size, and the running plate over them.
    g.add(box(frame, 0.45, 1.1, black, 0, 0.84, 0));
    runningPlate(g, -frame / 2, frame / 2, w.plateY, 1.2, [[-1.9, w.plateY]]);
    // Boiler and firebox under the tank; the barrel shows below it.
    g.add(boilerX(w.boiler.r, w.tank.front - c.front, (w.tank.front + c.front) / 2, w.boiler.y));
    smokebox(g, w.smokebox.x, w.smokebox.length, w.boiler.y, w.smokebox.r, w.plateY);
    g.add(chimney(w.chimney.x, w.boiler.y + w.smokebox.r - 0.02, w.chimney.height, w.chimney.r));
    // The saddle tank, its ends flat.
    const t = w.tank;
    const length = t.front - c.front - 0.02;
    const geometry = scaleShapeUVs(new THREE.ExtrudeGeometry(saddleSection(), { depth: length, bevelEnabled: false, curveSegments: 8 }), PLATE_TILE);
    geometry.rotateY(-Math.PI / 2);
    const tank = new THREE.Mesh(geometry, paint.plate);
    tank.position.x = c.front + 0.02 + length;
    g.add(tank);
    // The filler on top at the front, the dome amidships, the safety valves on the firebox ahead of the cab.
    g.add(turned([[0.2, 0], [0.2, 0.1], [0.22, 0.12], [0, 0.13]], MATERIALS.black, t.front - 0.35, t.top - 0.04, 0, 14));
    g.add(dome((c.front + t.front) / 2 + 0.15, t.top - 0.05, 0.3, 0.42));
    popValves(g, c.front + 0.3, t.top - 0.1);
    whistle(g, c.front + 0.12, t.top - 0.05, c.eaves + 0.25);
    // Handrails along the tank sides.
    for (const side of [-1, 1]) g.add(cylinderX(0.016, length - 0.3, MATERIALS.rod, (c.front + t.front) / 2, t.shoulder + 0.08, side * (t.halfWidth + 0.06), 8));
    // Outside cylinders, low at the front, with their slide bars back towards the leading wheels.
    const cyl = w.cylinder;
    for (const side of [-1, 1]) {
      g.add(cylinderX(cyl.r, cyl.length, paint.plate, cyl.x, cyl.y, side * 1.02, 20));
      for (const end of [-1, 1]) g.add(cylinderX(cyl.r + 0.025, 0.05, MATERIALS.ironwork, cyl.x + end * (cyl.length / 2 - 0.02), cyl.y, side * 1.02, 20));
      for (const dy of [-0.1, 0.1]) g.add(box(0.85, 0.04, 0.05, MATERIALS.rod, cyl.x - cyl.length / 2 - 0.42, cyl.y + dy, side * 1.0));
    }
    drainPipes(g, v.spec);
    // The cab, the backhead inside, and the bunker behind.
    g.add(cabShell(c));
    g.add(box(0.1, t.top - c.floor - 0.4, 1.2, MATERIALS.ironwork, c.front - 0.06, (t.top + c.floor) / 2 - 0.2, 0));
    bunker(g, c.back, w.bunker.back, c.floor, w.bunker.top, w.bunker.halfWidth);
    // Her works's name and number on the tank sides.
    const panel = { x0: c.front + 0.2, x1: t.front - 0.2, y0: t.bottom + 0.04, y1: t.shoulder - 0.02 };
    decal(
      g,
      () => worksTankSide(works?.works ?? v.label, works?.number ?? 1, panel.x1 - panel.x0, panel.y1 - panel.y0, livery),
      panel.x1 - panel.x0,
      panel.y1 - panel.y0,
      (panel.x0 + panel.x1) / 2,
      (panel.y0 + panel.y1) / 2,
      t.halfWidth + 0.006,
    );
    buffers(g, half);
    return g;
  });
}

// ---- Tender engines ---------------------------------------------------------------
//
// The tender engines are built from the same parts as the tanks, to a
// drawing per class: where the boiler, firebox and cab are, how high the
// running plate runs (low over splashers on the Fowler engines, high over
// the wheels on Stanier's), the cylinders, and the paint. Each is drawn
// from its front buffers back to its drawbar; the tender is a vehicle of
// its own, coupled close behind.

interface TenderEngineDesign {
  /** Running plate height ahead of the cab, and where (for outside cylinders) it drops at the front. */
  plateY: number;
  drop?: { at: number; to: number };
  /** Boiler barrel: centre height, radius at the firebox end and at the smokebox (smaller on a taper boiler), from x0 to x1. */
  boiler: { y: number; r0: number; r1: number; x0: number; x1: number };
  /** The Belpaire firebox's flat top and half width; it runs from the cab front to the barrel. */
  firebox: { top: number; halfWidth: number };
  smokebox: { x: number; length: number };
  chimney: { x: number; height: number; r: number };
  dome?: { x: number; r: number; height: number };
  /** A top feed's casing on the barrel, at x (Stanier's engines, in place of a dome). */
  topFeed?: number;
  safetyValves: number;
  /** A brass bell above the cab front, or Stanier's hooter on the firebox. */
  whistle: { x: number; hooter: boolean };
  cab: CabSpec;
  /** Cylinders: centre along and height, bore radius; outside the frames, or inside where they don't show. */
  cylinders: { x: number; y: number; r: number; outside: boolean };
  paint: 'black' | 'crimson' | 'green';
  /** Lining on the cab and tender panels. */
  lining: EngineLining | null;
  /** The cast number plate on the smokebox door: on Fowler's engines, not Stanier's. */
  smokeboxPlate: boolean;
  smokeDeflectors?: { x0: number; x1: number; y0: number; y1: number };
}

/** A front window beside the firebox: level at the sill, upright at the sides, its top sloping with the roof. */
const slopedLookout = (halfWidth: number, eaves: number): Lookout => ({
  z: halfWidth - 0.28,
  y: eaves - 0.3,
  pane: { half: 0.13, sill: eaves - 0.82, outer: eaves - 0.17, inner: eaves + 0.03, corner: 0.04 },
});

/**
 * A tender engine's cab, open at the back to the tender. Side-on
 * photographs set where they stand: the cab front well behind the rear
 * coupled axle, so the wheels are ahead of the cab, their backs just
 * reaching under its front.
 */
const tenderCab = (c: Pick<CabSpec, 'front' | 'back' | 'floor' | 'eaves' | 'opening'> & Partial<CabSpec>): CabSpec => ({
  halfWidth: 1.28,
  lookout: slopedLookout(c.halfWidth ?? 1.28, c.eaves),
  rise: 0.34,
  backSheet: c.eaves,
  openBack: true,
  roofReach: 0.35,
  ...c,
});

/** Stanier's cab side: a tall window, and behind it another whose glass slides, the number below them. */
const stanierCab = (front: number, back: number): CabSpec =>
  tenderCab({
    front,
    back,
    halfWidth: 1.33,
    floor: 1.62,
    eaves: 3.58,
    window: { x0: 0.73, x1: 1.26, y0: 2.56, y1: 3.36 },
    opening: { x0: 0.14, x1: 0.69, y0: 2.56, y1: 3.36 },
    sliding: true,
  });

/** The drawings, by class name (`VehicleSpec.name`). */
const TENDER_ENGINES: Record<string, TenderEngineDesign> = {
  'LMS 4F 0-6-0': {
    plateY: 1.25,
    boiler: { y: 2.5, r0: 0.74, r1: 0.74, x0: -0.8, x1: 2.95 },
    firebox: { top: 3.34, halfWidth: 0.74 },
    smokebox: { x: 3.4, length: 0.9 },
    chimney: { x: 3.45, height: 0.68, r: 0.22 },
    dome: { x: 1.15, r: 0.36, height: 0.58 },
    safetyValves: -1.75,
    whistle: { x: -3.0, hooter: false },
    cab: tenderCab({ front: -3.15, back: -4.5, floor: 1.25, eaves: 3.45, rise: 0.3, lookout: { z: 0.96, y: 3.15, pane: { half: 0.14, sill: 2.66, outer: 3.4, inner: 3.4, corner: 0.12 } }, opening: { x0: 0, x1: 0.55, y0: 2.4, y1: 3.3 }, cutaway: true }),
    cylinders: { x: 3.4, y: 0.75, r: 0.3, outside: false },
    paint: 'black',
    lining: null,
    smokeboxPlate: true,
  },
  'LMS 5MT 2-6-0 "Crab"': {
    plateY: 2.0,
    drop: { at: 4.05, to: 1.28 },
    boiler: { y: 2.78, r0: 0.8, r1: 0.8, x0: -1.1, x1: 3.15 },
    firebox: { top: 3.68, halfWidth: 0.8 },
    smokebox: { x: 3.7, length: 1.1 },
    chimney: { x: 3.8, height: 0.42, r: 0.23 },
    dome: { x: 1.0, r: 0.36, height: 0.42 },
    safetyValves: -2.2,
    whistle: { x: -3.85, hooter: false },
    cab: tenderCab({
      front: -4.0,
      back: -5.45,
      floor: 1.6,
      eaves: 3.5,
      window: { x0: 0.72, x1: 1.0, y0: 2.62, y1: 3.25 },
      opening: { x0: 0.35, x1: 0.68, y0: 2.62, y1: 3.25 },
      sliding: true,
      // The long roof, reaching back over the tender's front.
      roofReach: 0.6,
    }),
    // The big cylinders, steeply inclined on the real engine: level here.
    cylinders: { x: 3.35, y: 1.15, r: 0.4, outside: true },
    paint: 'black',
    lining: null,
    smokeboxPlate: true,
  },
  'LMS 6P Royal Scot 4-6-0': {
    plateY: 1.75,
    drop: { at: 5.05, to: 1.32 },
    boiler: { y: 2.86, r0: 0.86, r1: 0.86, x0: -1.5, x1: 3.6 },
    firebox: { top: 3.78, halfWidth: 0.86 },
    smokebox: { x: 4.2, length: 1.25 },
    chimney: { x: 4.3, height: 0.3, r: 0.25 },
    safetyValves: -2.5,
    whistle: { x: -4.6, hooter: false },
    cab: tenderCab({
      front: -4.75,
      back: -6.25,
      floor: 1.6,
      eaves: 3.58,
      // A tall window, and behind it the side cut away to the back edge.
      window: { x0: 0.82, x1: 1.28, y0: 2.55, y1: 3.28 },
      opening: { x0: 0, x1: 0.55, y0: 2.5, y1: 3.36 },
      cutaway: true,
    }),
    cylinders: { x: 3.4, y: 1.0, r: 0.34, outside: true },
    paint: 'crimson',
    lining: 'crimson',
    smokeboxPlate: true,
    // Deflectors beside the smokebox, put on from 1931 to lift the drifting exhaust off the driver's view.
    smokeDeflectors: { x0: 3.55, x1: 5.45, y0: 1.85, y1: 3.45 },
  },
  'LMS 5MT 4-6-0 "Black Five"': {
    plateY: 1.98,
    drop: { at: 5.0, to: 1.32 },
    boiler: { y: 2.8, r0: 0.86, r1: 0.74, x0: -1.55, x1: 3.2 },
    firebox: { top: 3.72, halfWidth: 0.86 },
    smokebox: { x: 3.9, length: 1.4 },
    chimney: { x: 4.0, height: 0.42, r: 0.24 },
    topFeed: 1.45,
    safetyValves: -2.1,
    whistle: { x: -2.65, hooter: true },
    cab: stanierCab(-4.65, -6.13),
    cylinders: { x: 3.25, y: 1.02, r: 0.35, outside: true },
    paint: 'black',
    lining: 'red',
    smokeboxPlate: false,
  },
  'LMS 5XP Jubilee 4-6-0': {
    plateY: 1.98,
    drop: { at: 5.1, to: 1.32 },
    boiler: { y: 2.86, r0: 0.86, r1: 0.76, x0: -1.6, x1: 3.4 },
    firebox: { top: 3.78, halfWidth: 0.86 },
    smokebox: { x: 4.1, length: 1.4 },
    chimney: { x: 4.2, height: 0.36, r: 0.24 },
    topFeed: 1.5,
    safetyValves: -2.2,
    whistle: { x: -2.75, hooter: true },
    cab: stanierCab(-4.75, -6.25),
    cylinders: { x: 3.4, y: 1.02, r: 0.33, outside: true },
    paint: 'crimson',
    lining: 'crimson',
    smokeboxPlate: false,
  },
  'GWR 4300 2-6-0': {
    plateY: 1.5,
    drop: { at: 4.05, to: 1.24 },
    boiler: { y: 2.6, r0: 0.82, r1: 0.7, x0: -1.55, x1: 2.9 },
    firebox: { top: 3.5, halfWidth: 0.82 },
    smokebox: { x: 3.42, length: 1.2 },
    chimney: { x: 3.45, height: 0.62, r: 0.22 },
    safetyValves: 0.9,
    whistle: { x: -3.6, hooter: false },
    cab: tenderCab({ front: -3.72, back: -4.95, floor: 1.5, eaves: 3.45, rise: 0.3, opening: { x0: 0, x1: 0.62, y0: 2.45, y1: 3.28 }, cutaway: true }),
    cylinders: { x: 2.95, y: 1.0, r: 0.35, outside: true },
    paint: 'green',
    lining: null,
    smokeboxPlate: false,
  },
  'GWR 4900 Hall 4-6-0': {
    plateY: 1.6,
    drop: { at: 4.85, to: 1.24 },
    boiler: { y: 2.7, r0: 0.86, r1: 0.76, x0: -1.55, x1: 3.45 },
    firebox: { top: 3.65, halfWidth: 0.86 },
    smokebox: { x: 4.12, length: 1.4 },
    chimney: { x: 4.15, height: 0.5, r: 0.23 },
    safetyValves: 1.1,
    whistle: { x: -4.3, hooter: false },
    cab: tenderCab({ front: -4.42, back: -5.85, floor: 1.6, eaves: 3.5, window: { x0: 0.78, x1: 1.22, y0: 2.6, y1: 3.2 }, opening: { x0: 0, x1: 0.55, y0: 2.5, y1: 3.3 }, cutaway: true }),
    cylinders: { x: 3.2, y: 1.02, r: 0.35, outside: true },
    paint: 'green',
    lining: null,
    smokeboxPlate: false,
  },
  'GWR 4073 Castle 4-6-0': {
    plateY: 1.65,
    drop: { at: 5.2, to: 1.28 },
    boiler: { y: 2.76, r0: 0.88, r1: 0.8, x0: -1.25, x1: 3.75 },
    firebox: { top: 3.72, halfWidth: 0.88 },
    smokebox: { x: 4.4, length: 1.3 },
    chimney: { x: 4.45, height: 0.42, r: 0.25 },
    safetyValves: 1.35,
    whistle: { x: -4.25, hooter: false },
    cab: tenderCab({ front: -4.36, back: -5.95, floor: 1.62, eaves: 3.52, window: { x0: 0.88, x1: 1.36, y0: 2.6, y1: 3.22 }, opening: { x0: 0, x1: 0.6, y0: 2.5, y1: 3.32 }, cutaway: true }),
    cylinders: { x: 3.4, y: 1.05, r: 0.32, outside: true },
    paint: 'green',
    lining: 'green',
    smokeboxPlate: false,
  },
};

/** Where the top of the barrel is, at a Swindon engine's safety valves. */
const barrelTop = ({ boiler: b, safetyValves: x }: TenderEngineDesign): number => b.y + b.r0 + ((b.r1 - b.r0) * (x - b.x0)) / (b.x1 - b.x0);

/** The design to build a tender engine to: its class's, or the 4F's for one not drawn. */
const designOf = (spec: VehicleSpec) => TENDER_ENGINES[spec.name] ?? TENDER_ENGINES['LMS 4F 0-6-0']!;

/**
 * An engine's cab, in its body's frame: where the footplate's fittings
 * (render/cab.ts) and the crew's places (render/cabView.ts) go, the
 * backhead standing just behind `front`.
 */
export function footplateOf(spec: VehicleSpec): CabSpec {
  if (spec.kind === 'tender-engine') return designOf(spec).cab;
  if (isWorksEngine(spec)) return WORKS.cab;
  if (spec.name === PANNIER.name) return PANNIER_CAB;
  if (spec.name === LARGE_PRAIRIE.name) return PRAIRIE_CAB;
  return isBigEngine(spec) ? FOWLER_4P_CAB : JINTY_SHELL;
}

/** A taper boiler's barrel along x: radius r0 at x0 (the firebox end), r1 at x1. */
function taperBoiler(r0: number, r1: number, x0: number, x1: number, y: number): THREE.Mesh {
  // A cylinder's top (+y) turns to −x: the firebox end.
  const mesh = new THREE.Mesh(scaleCylinderUVs(new THREE.CylinderGeometry(r0, r1, x1 - x0, 32), BOILER_TILE), paint.boiler);
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, y, 0);
  return mesh;
}

/** Splashers over the coupled wheels that stand above the running plate: arched covers each side, as far back as the cab. */
function splashers(g: THREE.Group, axles: number[], radius: number, plateY: number, m: THREE.Material, cabFront: number, beading: THREE.Material = MATERIALS.black): void {
  const R = radius + 0.08;
  if (radius + R <= plateY) return;
  const a0 = Math.asin(Math.max(-1, Math.min(1, (plateY - radius) / R)));
  for (const x of axles) {
    const s = new THREE.Shape();
    const a1 = Math.min(Math.PI - a0, Math.acos(Math.max(-1, (cabFront - x) / R)));
    const pts = arc(x, radius, R, a0, a1, 16);
    s.moveTo(pts[0]![0], plateY);
    for (const [px, py] of pts) s.lineTo(px, Math.max(plateY, py));
    s.lineTo(pts[pts.length - 1]![0], plateY);
    s.closePath();
    for (const side of [-1, 1]) {
      const mesh = new THREE.Mesh(scaleShapeUVs(slab(s, 0.36, 16), PLATE_TILE), m);
      mesh.position.z = side * 0.78;
      g.add(mesh);
      // The beading round its edge.
      const bead = new THREE.Mesh(new THREE.TorusGeometry(R, 0.018, 6, 24, a1 - a0), beading);
      bead.rotation.z = a0;
      bead.position.set(x, radius, side * 0.965);
      g.add(bead);
    }
  }
}

/** Stanier's hooter: a long brass bell standing on the firebox, deeper-voiced than the Midland bell. */
function hooter(g: THREE.Group, x: number, base: number): void {
  g.add(
    turned(
      [
        [0.025, 0],
        [0.025, 0.08],
        [0.055, 0.1],
        [0.055, 0.42],
        [0.035, 0.45],
        [0, 0.46],
      ],
      MATERIALS.brass,
      x,
      base,
      0,
      12,
    ),
  );
}

/**
 * A tender engine, to its class's drawing: frames and running plate (with
 * splashers where the wheels stand above it), the boiler with its
 * Belpaire firebox, smokebox and fittings, the cab open to the tender,
 * outside cylinders and their slide bars, and its livery: "LMS" goes on
 * the tender, the number on the cab side, and a named engine's nameplate
 * over its middle splasher.
 */
function tenderEngineBody(v: Vehicle): THREE.Group {
  const d = designOf(v.spec);
  /** A Great Western engine: copper cap, brass bonnet, no dome, and its number cast in brass. */
  const swindon = d.paint === 'green';
  return inPaint(PAINTS[d.paint], () => {
    const g = new THREE.Group();
    const L = v.spec.lengthOverBuffers;
    const front = L / 2 - BUFFER_LENGTH;
    const back = -L / 2;
    const black = MATERIALS.black;
    const c = d.cab;
    const b = d.boiler;
    const radius = v.spec.wheelDiameter / 2;
    const coupled = v.spec.axleOffsets.filter((_, i) => (v.spec.wheelDiameters?.[i] ?? v.spec.wheelDiameter) === v.spec.wheelDiameter);

    // Frames inside the wheels, up to the running plate.
    const frameTop = Math.min(d.plateY, 1.5);
    g.add(box(front - back, frameTop - 0.6, 1.2, black, (front + back) / 2, (frameTop + 0.6) / 2, 0));
    const frontStep: [number, number] = [front - 0.55, d.drop ? d.drop.to : d.plateY];
    if (d.plateY > c.floor + 0.05) {
      // High running plate ahead of the cab; the footplate drops to the cab floor behind it.
      runningPlate(g, c.front, front, d.plateY, 1.35, [frontStep], d.drop);
      runningPlate(g, back, c.front + 0.02, c.floor, 1.35, [[c.back + 0.45, c.floor]]);
      for (const side of [-1, 1]) g.add(box(0.05, d.plateY - c.floor, 0.3, black, c.front + 0.02, (d.plateY + c.floor) / 2, side * 1.2));
    } else {
      runningPlate(g, back, front, d.plateY, 1.35, [[c.back + 0.45, c.floor], frontStep], d.drop);
    }
    splashers(g, coupled, radius, d.plateY, paint.plate, c.front, swindon ? MATERIALS.brass : MATERIALS.black);

    // The boiler: barrel, firebox, smokebox and fittings.
    g.add(taperBoiler(b.r0, b.r1, b.x0, b.x1, b.y));
    belpaire(g, c.front, b.x0 - c.front + 0.02, Math.max(d.plateY, c.floor), d.firebox.top, d.firebox.halfWidth);
    const saddleFoot = (d.drop && d.smokebox.x > d.drop.at ? d.drop.to : d.plateY) - 0.05;
    smokebox(g, d.smokebox.x, d.smokebox.length, b.y, b.r1 + 0.06, Math.min(saddleFoot, b.y - b.r1));
    if (swindon) copperChimney(g, d.chimney.x, b.y + b.r1 + 0.04, d.chimney.height, d.chimney.r);
    else g.add(chimney(d.chimney.x, b.y + b.r1 + 0.04, d.chimney.height, d.chimney.r));
    if (d.dome) g.add(dome(d.dome.x, b.y + b.r0 - 0.05, d.dome.r, d.dome.height));
    if (d.topFeed !== undefined) {
      // The top feed's casing, and the pipes from it down each side.
      const r = b.r0 + ((b.r1 - b.r0) * (d.topFeed - b.x0)) / (b.x1 - b.x0);
      g.add(turned([[0.3, -0.12], [0.28, 0.02], [0.2, 0.12], [0.12, 0.16], [0, 0.17]], paint.boiler, d.topFeed, b.y + r - 0.04));
      for (const side of [-1, 1]) g.add(box(0.06, 0.6, 0.05, MATERIALS.rod, d.topFeed, b.y + r - 0.35, side * (r * 0.75)).rotateX(side * 0.6));
    }
    if (swindon) brassBonnet(g, d.safetyValves, barrelTop(d) - 0.03, barrelTop(d) - b.y);
    else popValves(g, d.safetyValves, d.firebox.top);
    if (d.whistle.hooter) hooter(g, d.whistle.x, d.firebox.top);
    else whistle(g, d.whistle.x, c.eaves - 0.1, c.eaves + 0.25);
    handrails(g, c.front + 0.2, d.smokebox.x + d.smokebox.length / 2 - 0.15, b.y + 0.48, b.r0 + 0.1);
    if (d.smokeDeflectors) {
      const s = d.smokeDeflectors;
      for (const side of [-1, 1]) {
        const shape = new THREE.Shape();
        shape.moveTo(s.x0, s.y0);
        shape.lineTo(s.x1, s.y0);
        shape.lineTo(s.x1, s.y1 - 0.5);
        shape.quadraticCurveTo(s.x1, s.y1, s.x1 - 0.4, s.y1);
        shape.lineTo(s.x0 + 0.25, s.y1);
        shape.lineTo(s.x0, s.y1 - 0.4);
        shape.closePath();
        g.add(platedShape(shape, 0.03, side * 1.3, paint.plate));
        // Brackets back to the smokebox.
        g.add(box(0.05, 0.05, 0.35, black, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2 + 0.4, side * 1.12));
      }
    }

    // The cab, open at the back, and the backhead inside.
    g.add(cabShell(c));
    wheelCovers(g, v.spec, c);
    g.add(box(0.1, d.firebox.top - c.floor - 0.4, 1.4, MATERIALS.ironwork, c.front - 0.06, (d.firebox.top + c.floor) / 2 - 0.1, 0));
    // The fall plate, the width of the footplate over the gap to the tender's front.
    const fall0 = back - TENDER_SETBACK;
    const fall1 = c.back + 0.12;
    const fallWidth = 2 * (v.spec.tender ? TENDER_SHAPES[tenderStyle(v.spec.tender)].halfWidth : 1.08) - 0.04;
    g.add(box(fall1 - fall0, 0.025, fallWidth, MATERIALS.ironwork, (fall0 + fall1) / 2, c.floor + 0.045, 0));

    // Cylinders: outside, with covers and slide bars back to the crosshead.
    const cyl = d.cylinders;
    if (cyl.outside) {
      for (const side of [-1, 1]) {
        g.add(cylinderX(cyl.r, 1.1, black, cyl.x, cyl.y, side * 1.12, 20));
        for (const end of [-1, 1]) g.add(cylinderX(cyl.r + 0.03, 0.06, MATERIALS.ironwork, cyl.x + end * 0.55, cyl.y, side * 1.12, 20));
        // The valve chest above it.
        g.add(cylinderX(cyl.r * 0.55, 1.0, black, cyl.x, cyl.y + cyl.r + 0.12, side * 1.12, 14));
        for (const dy of [-0.14, 0.14]) g.add(box(1.0, 0.05, 0.06, MATERIALS.rod, cyl.x - 1.05, cyl.y + dy, side * 1.02));
      }
    }
    drainPipes(g, v.spec);

    // Livery: the number on the cab side, lined like the tender if lined.
    const { number, name } = parseLabel(v.label);
    // Across the side, under the windows.
    const x0 = c.back + 0.1;
    const x1 = c.front - 0.08;
    const y0 = c.floor + 0.12;
    const y1 = c.opening.y0 - 0.06;
    decal(g, () => engineLettering(swindon ? '' : number, x1 - x0, y1 - y0, 0.3, d.lining ? 0.05 : null, d.lining ?? 'red'), x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, c.halfWidth + 0.004);
    if (swindon) swindonNumber(g, number, (x0 + x1) / 2, (y0 + y1) / 2, c.halfWidth, front);
    if (d.smokeboxPlate) {
      const cast = register(new THREE.MeshStandardMaterial({ map: smokeboxPlate(number), roughness: 0.45, metalness: 0.4 }));
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.46), [cast, black, black, black, black, black]);
      p.position.set(d.smokebox.x + d.smokebox.length / 2 + 0.12, b.y + b.r1 * 0.62, 0);
      g.add(p);
    }
    if (name) {
      // The nameplate over the middle coupled wheel, above the splasher.
      const mid = [...coupled].sort((a, b2) => a - b2)[Math.floor(coupled.length / 2)]!;
      if (swindon) {
        archedPlate(g, name, mid, radius, radius + 0.1, 0.975);
        buffers(g, v.halfLength, true, [1]);
        return g;
      }
      const length = Math.min(1.9, 0.3 + name.length * 0.085);
      const plate = register(new THREE.MeshStandardMaterial({ map: namePlate(name, length, 0.17, d.paint === 'crimson' ? '#2a0807' : '#151312'), roughness: 0.4, metalness: 0.5 }));
      const top = Math.max(d.plateY, 2 * radius + 0.08);
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(length, 0.17, 0.02), [black, black, black, black, plate, plate]);
        m.position.set(mid, top + 0.1, side * 0.97);
        g.add(m);
      }
    }
    buffers(g, v.halfLength, true, [1]);
    return g;
  });
}

// ---- Tenders ----------------------------------------------------------------------

type TenderStyle = 'fowler' | 'fowler-high' | 'stanier' | 'churchward' | 'collett';
/**
 * Half width over the tank, the heights of its flat sides and of its top,
 * and how far the sides curve in above the flat. Stanier's are as wide and
 * high as the cab, curving in like its roof; Fowler's are narrower, their
 * tops a little below the eaves, with coal rails or plates above.
 */
const TENDER_SHAPES: Record<TenderStyle, { halfWidth: number; tankTop: number; sideTop: number; curveIn: number }> = {
  fowler: { halfWidth: 1.08, tankTop: 3.12, sideTop: 3.12, curveIn: 0 },
  'fowler-high': { halfWidth: 1.08, tankTop: 3.46, sideTop: 3.46, curveIn: 0 },
  stanier: { halfWidth: 1.31, tankTop: 3.12, sideTop: 3.56, curveIn: 0.34 },
  // The Great Western's: Churchward's low, with a fender round the coal, and Collett's high and flush.
  churchward: { halfWidth: 1.18, tankTop: 2.86, sideTop: 2.86, curveIn: 0 },
  collett: { halfWidth: 1.22, tankTop: 3.2, sideTop: 3.2, curveIn: 0 },
};
/** Where the tank's sides are cut down at its front, level with the cab's window sills, and how far back the cut runs. */
const TENDER_CUT = { y: 2.6, flat: 0.12, length: 0.55 };

/**
 * A tender's tank, its sides cut down in a curve at the front (and, with
 * `rear`, at the back) from x0 at the back to x1 at the front: each side a
 * skin from the deck up over its curve, a top across, and the ends.
 */
function tenderTank(shape: (typeof TENDER_SHAPES)[TenderStyle], deck: number, x0: number, x1: number, rear: boolean): THREE.BufferGeometry {
  const { halfWidth: hw, tankTop, sideTop, curveIn } = shape;
  const H = sideTop - tankTop;
  const across = (y: number) => (y <= tankTop || H === 0 ? hw : hw - curveIn * (1 - Math.sqrt(Math.max(0, 1 - ((y - tankTop) / H) ** 2))));
  const cut = (d: number) => {
    const t = Math.min(1, Math.max(0, (d - TENDER_CUT.flat) / (TENDER_CUT.length - TENDER_CUT.flat)));
    return TENDER_CUT.y + (sideTop - TENDER_CUT.y) * t * t * (3 - 2 * t);
  };
  const ends = Array.from({ length: 13 }, (_, i) => (TENDER_CUT.length * i) / 12);
  const stations = [...(rear ? ends.map((d) => x0 + d) : [x0]), ...ends.map((d) => x1 - d).reverse()];
  const top = (x: number) => Math.min(cut(x1 - x), rear ? cut(x - x0) : sideTop);
  const rows = [deck, TENDER_CUT.y, tankTop, ...(H > 0 ? [1, 2, 3, 4, 5, 6].map((i) => tankTop + H * Math.sin((i * Math.PI) / 12)) : [])];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  type P = [number, number, number];
  const quad = (p: [P, P, P, P], n: (q: P) => P, st: (q: P) => [number, number]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]!);
      nor.push(...n(p[i]!));
      uv.push(...st(p[i]!));
    }
  };
  const normalAt = (y: number, side: number): P => {
    if (y <= tankTop || H === 0) return [0, 0, side];
    const t = Math.min(0.999, (y - tankTop) / H);
    const slope = (curveIn * t) / (H * Math.sqrt(1 - t * t)); // how fast it comes in, going up
    const l = Math.hypot(1, slope);
    return [0, slope / l, side / l];
  };
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = stations[i]!;
    const b = stations[i + 1]!;
    const ha = top(a);
    const hb = top(b);
    for (const side of [-1, 1]) {
      for (let j = 0; j + 1 < rows.length; j++) {
        const at = (x: number, h: number, row: number): P => {
          const y = Math.min(row, h);
          return [x, y, side * across(y)];
        };
        const p: P[] = [at(a, ha, rows[j]!), at(b, hb, rows[j]!), at(b, hb, rows[j + 1]!), at(a, ha, rows[j + 1]!)];
        if (side < 0) p.reverse();
        quad(p as [P, P, P, P], (q) => normalAt(q[1], side), (q) => [q[0], q[1]]);
      }
    }
    const l = Math.hypot(b - a, hb - ha) || 1;
    const n: P = [-(hb - ha) / l, (b - a) / l, 0];
    quad([[a, ha, across(ha)], [b, hb, across(hb)], [b, hb, -across(hb)], [a, ha, -across(ha)]], () => n, (q) => [q[0], q[2]]);
  }
  for (const [x, dir] of [[x0, -1], [x1, 1]] as const) {
    for (let j = 0; j + 1 < rows.length; j++) {
      const ya = Math.min(rows[j]!, top(x));
      const yb = Math.min(rows[j + 1]!, top(x));
      const p: P[] = [[x, ya, across(ya)], [x, ya, -across(ya)], [x, yb, -across(yb)], [x, yb, across(yb)]];
      if (dir < 0) p.reverse();
      quad(p as [P, P, P, P], () => [dir, 0, 0], (q) => [q[2], q[1]]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return scaleShapeUVs(g, PLATE_TILE);
}
/**
 * How far the tender's front plate stands back from its drawbar end: close
 * up behind the cab, with just the room the two need to turn on the
 * sharpest curve (150 m: the corners close by 7 cm).
 */
const TENDER_SETBACK = 0.2;
/** Where a tender's front plate is, along its body: the cab's back wall, the coal coming through it. */
export const tenderFrontOf = (tender: VehicleSpec): number => tender.lengthOverBuffers / 2 - TENDER_SETBACK;
const tenderStyle = (spec: VehicleSpec): TenderStyle => (spec.name.includes('Churchward') ? 'churchward' : spec.name.includes('Collett') ? 'collett' : spec.name.includes('Stanier') ? 'stanier' : spec.name.includes('high') ? 'fowler-high' : 'fowler');

let tenderFrontPaint: THREE.Material | undefined;

/**
 * A tender, in the paint of the engine it runs with: outside frames with
 * the axleboxes and springs, the tank round the coal space, and "LMS" on
 * the side. Fowler's is narrow with a flared top and coal rails (or, behind
 * a Royal Scot, high flush sides); Stanier's has the cab's own profile,
 * its sides curving in at the top. The sides are cut down at the front,
 * beside the footplate's way in, and its front plate stands close up
 * behind the cab, as high as the eaves, holding back the coal.
 */
function tenderBody(v: Vehicle, engine: VehicleSpec | undefined): THREE.Group {
  const d = engine ? TENDER_ENGINES[engine.name] : undefined;
  return inPaint(PAINTS[d?.paint ?? 'black'], () => {
    const g = new THREE.Group();
    const style = tenderStyle(v.spec);
    const half = v.spec.lengthOverBuffers / 2;
    const rear = -half + BUFFER_LENGTH;
    const black = MATERIALS.black;
    const shape = TENDER_SHAPES[style];
    const { halfWidth: hw, tankTop, sideTop, curveIn } = shape;
    // The tank stands behind the front plate.
    const face = tenderFrontOf(v.spec);
    const tankFront = face - 0.04;
    const deck = 1.32;
    const radius = v.spec.wheelDiameter / 2;
    // Outside frames, the wheels' tops showing below them, with axleboxes and springs.
    for (const side of [-1, 1]) {
      g.add(box(tankFront - rear, 0.42, 0.05, black, (tankFront + rear) / 2, deck - 0.24, side * 0.98));
      for (const x of v.spec.axleOffsets) {
        g.add(box(0.32, 0.36, 0.14, MATERIALS.ironwork, x, radius + 0.05, side * 1.0));
        g.add(box(0.95, 0.09, 0.1, MATERIALS.ironwork, x, radius + 0.3, side * 1.03));
      }
    }
    g.add(box(tankFront - rear, 0.08, 2 * hw + 0.08, black, (tankFront + rear) / 2, deck, 0));
    g.add(new THREE.Mesh(tenderTank(shape, deck + 0.02, rear, tankFront, style === 'stanier'), paint.plate));
    if (style !== 'stanier') {
      // The flared coping round the top, as far as the cut at the front.
      const x0 = rear;
      const x1 = tankFront - TENDER_CUT.length;
      for (const side of [-1, 1]) g.add(box(x1 - x0, 0.1, 0.08, black, (x0 + x1) / 2, tankTop + 0.03, side * (hw + 0.03)).rotateX(-side * 0.5));
      if (style === 'churchward') {
        // The fender: plates standing up round the coal.
        for (const side of [-1, 1]) g.add(box(3.4, 0.3, 0.03, paint.plate, x1 - 1.7, tankTop + 0.2, side * (hw - 0.08)));
        g.add(box(0.03, 0.3, 2 * hw - 0.16, paint.plate, x1 - 3.4, tankTop + 0.2, 0));
      }
      if (style === 'fowler') {
        // Three coal rails above it round the coal space.
        for (const k of [1, 2, 3]) for (const side of [-1, 1]) g.add(box(2.9, 0.03, 0.03, black, x1 - 1.45, tankTop + k * 0.12, side * (hw - 0.02)));
        for (const side of [-1, 1]) for (const x of [x1 - 0.05, x1 - 1.45, x1 - 2.85]) g.add(box(0.03, 0.38, 0.03, black, x, tankTop + 0.18, side * (hw - 0.02)));
      }
    }
    // The coal space's sides, inside the cut at the front.
    const inner = hw - 0.28;
    g.add(box(TENDER_CUT.length, sideTop - TENDER_CUT.y, 2 * inner - 0.02, black, tankFront - TENDER_CUT.length / 2, (sideTop + TENDER_CUT.y) / 2 - 0.02, 0));
    // The front plate, up to the cab's eaves with its corners rounded off, and
    // down past the footplate's floor: what the crew see behind them.
    const eaves = d?.cab.eaves ?? 3.75;
    const plateTop = Math.max(eaves, sideTop) + 0.06;
    const r = 0.3;
    const plate = new THREE.Shape();
    const wide = hw - 0.01;
    // As wide as the tank up to the cut in its sides, then as the coal space.
    plate.moveTo(-wide, deck - 0.2);
    plate.lineTo(wide, deck - 0.2);
    plate.lineTo(wide, TENDER_CUT.y);
    plate.lineTo(inner, TENDER_CUT.y);
    plate.lineTo(inner, plateTop - r);
    plate.quadraticCurveTo(inner, plateTop, inner - r, plateTop);
    plate.lineTo(-inner + r, plateTop);
    plate.quadraticCurveTo(-inner, plateTop, -inner, plateTop - r);
    plate.lineTo(-inner, TENDER_CUT.y);
    plate.lineTo(-wide, TENDER_CUT.y);
    plate.closePath();
    const front = new THREE.Mesh(scaleShapeUVs(new THREE.ExtrudeGeometry(plate, { depth: 0.04, bevelEnabled: false, curveSegments: 6 }), PLATE_TILE).rotateY(-Math.PI / 2), (tenderFrontPaint ??= tenderPlate(deck - 0.2, plateNormal())));
    front.position.x = face;
    g.add(front);
    // The coal, heaped in the coal space behind it; the tank top and its filler at the back.
    const coalBase = sideTop - 0.1;
    const heap = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), MATERIALS.coal);
    heap.scale.set(1.9, plateTop + 0.12 - coalBase, hw - curveIn - 0.06);
    heap.position.set(tankFront - 1.94, coalBase, 0);
    g.add(heap);
    g.add(cylinderX(0.28, 0.12, black, rear + 1.0, sideTop + 0.05, 0, 16).rotateZ(Math.PI / 2));
    // Handrails at the front corners, for the crew climbing up.
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 8), MATERIALS.brass);
      rail.position.set(tankFront - 0.08, deck + 0.75, side * (hw + 0.04));
      g.add(rail);
    }
    // "LMS" on the side, lined if the engine is.
    const x0 = rear + 0.25;
    const x1 = tankFront - 0.2;
    const y0 = deck + 0.12;
    const y1 = TENDER_CUT.y - 0.08;
    decal(g, () => engineLettering(style === 'churchward' || style === 'collett' ? 'GREAT WESTERN' : 'LMS', x1 - x0, y1 - y0, style === 'churchward' || style === 'collett' ? 0.26 : 0.4, d?.lining ? 0.06 : null, d?.lining ?? 'red'), x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, hw + 0.004);
    buffers(g, v.halfLength, true, [-1]);
    return g;
  });
}

/** LMS crimson lake, with its gold and black lining. */
const CRIMSON = '#6b1c1a';
/** The Great Western's chocolate and cream. */
const CHOCOLATE = '#4a2a1a';
const CREAM = '#d9c79a';
const COACH = { body: 17.37, height: 2.55, floor: 1.15, width: 2.75 };
const coachSides = new Map<string, THREE.CanvasTexture>();

/**
 * One side of a non-corridor coach, from its front end (+x) at the left of
 * the canvas: a door to every compartment, each with its droplight between
 * two quarter-lights. A brake third has the guard's van at one end: double
 * doors, a small window and the duckets the guard looks out of.
 */
function coachSide(brake: boolean, lit = false, swindon = false): THREE.CanvasTexture {
  const key = `${brake ? 'brake' : 'third'}${lit ? ':lit' : ''}${swindon ? ':gwr' : ''}`;
  const cached = coachSides.get(key);
  if (cached) return cached;
  const w = 1024;
  const h = 160;
  const ppm = w / COACH.body;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Lit, it is the light from the compartments: windows glowing, the rest dark.
  const paint = (colour: string) => (lit ? '#000' : colour);
  const glass = lit ? '#ffd79a' : '#2a2e31';
  ctx.fillStyle = paint(swindon ? CHOCOLATE : CRIMSON);
  ctx.fillRect(0, 0, w, h);
  if (swindon) {
    // Cream from the waist to the cantrail.
    ctx.fillStyle = paint(CREAM);
    ctx.fillRect(0, h * 0.1, w, h * 0.46);
  }
  const windowTop = h * 0.16;
  const windowBottom = h * 0.5;
  const compartments = brake ? 6 : 9;
  const compartment = (brake ? COACH.body * 0.64 : COACH.body) / compartments;
  // Compartments run from the left; a brake's van fills the right-hand end.
  for (let i = 0; i < compartments; i++) {
    const x0 = i * compartment * ppm;
    const cw = compartment * ppm;
    const door = 0.66 * ppm;
    const dx = x0 + (cw - door) / 2;
    if (!swindon) {
      ctx.fillStyle = paint('#5a1716');
      ctx.fillRect(dx, h * 0.08, door, h * 0.86); // the door, a shade darker
    }
    ctx.strokeStyle = paint('#1a0a08');
    ctx.lineWidth = 2;
    ctx.strokeRect(dx, h * 0.08, door, h * 0.86);
    ctx.fillStyle = glass;
    ctx.fillRect(dx + 5, windowTop, door - 10, windowBottom - windowTop); // droplight
    ctx.fillRect(x0 + 6, windowTop + 4, (cw - door) / 2 - 12, windowBottom - windowTop - 8); // quarter-lights
    ctx.fillRect(dx + door + 6, windowTop + 4, (cw - door) / 2 - 12, windowBottom - windowTop - 8);
    ctx.fillStyle = paint('#c9a54a');
    ctx.fillRect(dx + door - 8, h * 0.55, 3, 8); // door handle
  }
  if (brake) {
    const x0 = compartments * compartment * ppm;
    const vw = w - x0;
    for (const at of [0.28, 0.52]) {
      ctx.strokeStyle = paint('#1a0a08');
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + vw * at, h * 0.08, vw * 0.22, h * 0.86); // double doors
    }
    // The guard's van is dimmer: one lamp.
    ctx.fillStyle = lit ? '#7a5a34' : '#2a2e31';
    ctx.fillRect(x0 + vw * 0.08, windowTop, vw * 0.12, windowBottom - windowTop);
    ctx.fillRect(x0 + vw * 0.82, windowTop, vw * 0.1, windowBottom - windowTop);
  }
  // Lining: a gold line along the waist and above the windows, black edged.
  for (const y of [h * 0.1, h * 0.56]) {
    ctx.fillStyle = paint('#111');
    ctx.fillRect(0, y - 2, w, 5);
    ctx.fillStyle = paint('#c9a54a');
    ctx.fillRect(0, y, w, 2);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  coachSides.set(key, t);
  return t;
}

const coachReliefs = new Map<string, THREE.CanvasTexture>();

/**
 * The relief of a coach side, laid out as `coachSide` paints it: doors
 * outlined by their gaps, windows sunk in the body, the waist and cantrail
 * mouldings standing proud, door handles and the guard's duckets.
 */
function coachRelief(brake: boolean): THREE.CanvasTexture {
  const key = brake ? 'brake' : 'third';
  const cached = coachReliefs.get(key);
  if (cached) return cached;
  const t = normalMap(
    1024,
    160,
    4,
    (ctx, w, h) => {
      const ppm = w / COACH.body;
      const level = (v: number) => `rgb(${v},${v},${v})`;
      const windowTop = h * 0.16;
      const windowBottom = h * 0.5;
      const sunk = (x: number, y: number, ww: number, hh: number) => {
        // A bevelled reveal, then the glass well back.
        ctx.fillStyle = level(90);
        ctx.fillRect(x - 2, y - 2, ww + 4, hh + 4);
        ctx.fillStyle = level(40);
        ctx.fillRect(x + 2, y + 2, ww - 4, hh - 4);
      };
      const compartments = brake ? 6 : 9;
      const compartment = (brake ? COACH.body * 0.64 : COACH.body) / compartments;
      for (let i = 0; i < compartments; i++) {
        const x0 = i * compartment * ppm;
        const cw = compartment * ppm;
        const door = 0.66 * ppm;
        const dx = x0 + (cw - door) / 2;
        ctx.strokeStyle = level(30);
        ctx.lineWidth = 3;
        ctx.strokeRect(dx, h * 0.08, door, h * 0.86);
        sunk(dx + 5, windowTop, door - 10, windowBottom - windowTop);
        sunk(x0 + 6, windowTop + 4, (cw - door) / 2 - 12, windowBottom - windowTop - 8);
        sunk(dx + door + 6, windowTop + 4, (cw - door) / 2 - 12, windowBottom - windowTop - 8);
        ctx.fillStyle = level(230);
        ctx.fillRect(dx + door - 9, h * 0.55, 5, 9); // door handle
        // The grab rail beside each door.
        ctx.fillRect(dx - 6, h * 0.3, 3, h * 0.36);
      }
      if (brake) {
        const x0 = compartments * compartment * ppm;
        const vw = w - x0;
        ctx.strokeStyle = level(30);
        ctx.lineWidth = 3;
        for (const at of [0.28, 0.52]) ctx.strokeRect(x0 + vw * at, h * 0.08, vw * 0.22, h * 0.86);
        sunk(x0 + vw * 0.08, windowTop, vw * 0.12, windowBottom - windowTop);
        sunk(x0 + vw * 0.82, windowTop, vw * 0.1, windowBottom - windowTop);
      }
      // Waist and cantrail mouldings, rounded.
      for (const y of [h * 0.1, h * 0.56]) {
        const g = ctx.createLinearGradient(0, y - 4, 0, y + 5);
        g.addColorStop(0, level(128));
        g.addColorStop(0.5, level(220));
        g.addColorStop(1, level(128));
        ctx.fillStyle = g;
        ctx.fillRect(0, y - 4, w, 9);
      }
    },
    false,
  );
  t.anisotropy = 8;
  coachReliefs.set(key, t);
  return t;
}

/** A 57 ft non-corridor coach; a brake's van at the `vanEnd`. */
function coach(v: Vehicle, vanEnd: VehicleEnd): THREE.Group {
  const g = new THREE.Group();
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  g.add(box(frame - 0.2, 0.4, 2.2, MATERIALS.ironwork, 0, 0.95, 0));
  // Bogies: frames round each pair of wheels.
  const bogieCentre = (v.spec.axleOffsets[0]! + v.spec.axleOffsets[1]!) / 2;
  // Bogies: a side frame outside each pair of wheels, and a bolster across.
  for (const x of [bogieCentre, -bogieCentre]) {
    for (const side of [-1, 1]) g.add(box(3.6, 0.24, 0.08, MATERIALS.ironwork, x, 0.6, side * 0.93));
    g.add(box(0.4, 0.25, 1.9, MATERIALS.ironwork, x, 0.72, 0));
  }

  const brake = v.spec.kind === 'brake-coach';
  const swindon = v.spec.name.startsWith('GWR');
  const end = swindon ? GWR_COACH_END : COACH_END;
  // A box's +z face shows the canvas with its left edge at the rear (-x),
  // its -z face with its left edge at the front. The van is drawn at the
  // canvas's right, so mirror whichever side would put it at the wrong end.
  const vanFront = vanEnd === 'front';
  const plusZ = coachMaterial(brake, !vanFront, swindon);
  const minusZ = coachMaterial(brake, vanFront, swindon);
  const y = COACH.floor + COACH.height / 2;
  const body = new THREE.Mesh(new THREE.BoxGeometry(COACH.body, COACH.height, COACH.width), [
    end,
    end,
    end,
    end,
    plusZ,
    minusZ,
  ]);
  body.position.y = y;
  g.add(body);
  // Lettering and the class on the doors. Compartments run from the end away from the van.
  const compartments = brake ? 6 : 9;
  const compartment = (brake ? COACH.body * 0.64 : COACH.body) / compartments;
  const start = vanFront ? -1 : 1;
  const doorX = Array.from({ length: compartments }, (_, i) => start * (COACH.body / 2 - (i + 0.5) * compartment));
  decal(
    g,
    (side) => coachLettering(v.label, COACH.body, COACH.height, doorX.map((x) => (side > 0 ? x + COACH.body / 2 : COACH.body / 2 - x) / COACH.body)),
    COACH.body,
    COACH.height,
    0,
    y,
    COACH.width / 2 + 0.004,
  );
  const roof = cylinderX(COACH.width / 2 + 0.05, COACH.body + 0.1, MATERIALS.roof, 0, COACH.floor + COACH.height, 0, 24);
  roof.scale.set(0.24, 1, 1);
  g.add(roof);
  buffers(g, v.halfLength);
  return g;
}

const COACH_END = mat(0x6b1c1a, 0.75);
const GWR_COACH_END = mat(0x3a2116, 0.75);
const coachMaterials = new Map<string, THREE.Material>();
/** A coach side's material, mirrored end to end if asked. */
function coachMaterial(brake: boolean, mirror: boolean, swindon: boolean): THREE.Material {
  const key = `${brake}:${mirror}:${swindon}`;
  let m = coachMaterials.get(key);
  if (!m) {
    const mirrored = (t: THREE.Texture) => {
      if (!mirror) return t;
      const c = t.clone();
      c.wrapS = THREE.RepeatWrapping;
      c.repeat.x = -1;
      c.offset.x = 1;
      c.needsUpdate = true;
      return c;
    };
    m = register(withNormals(new THREE.MeshStandardMaterial({ map: mirrored(coachSide(brake, false, swindon)), roughness: 0.5 }), mirrored(coachRelief(brake)), 1));
    // The compartment lights, on at dusk.
    glowAtNight(m as THREE.MeshStandardMaterial, 0xffd49a, 0.4, mirrored(coachSide(brake, true, swindon)));
    coachMaterials.set(key, m);
  }
  return m;
}

export interface ViewOptions {
  /** For a brake coach: which end its guard's van is at. */
  vanEnd?: VehicleEnd;
  /** For a tender: the engine it runs with, whose paint it wears. */
  engine?: VehicleSpec;
}

export function createVehicleView(v: Vehicle, options: ViewOptions = {}): VehicleView {
  const root = new THREE.Group();
  root.name = v.label;
  const body = new THREE.Group();
  body.position.y = RAIL_TOP;
  root.add(body);

  let load: THREE.Object3D | null = null;
  let pot: VehicleView['pot'] = null;
  switch (v.spec.kind) {
    case 'tank-engine':
      body.add(tankEngine(v));
      break;
    case 'tender-engine':
      body.add(tenderEngineBody(v));
      break;
    case 'tender':
      body.add(tenderBody(v, options.engine));
      break;
    case 'brake-van':
      body.add(brakeVan(v));
      break;
    case 'covered-van':
      body.add(coveredVan(v));
      break;
    case 'cattle-wagon':
      body.add(cattleWagon(v));
      break;
    case 'passenger-van':
      body.add(passengerVan(v));
      break;
    case 'flat-wagon': {
      const w = v.spec.axleOffsets.length > 2 ? bogieBolster(v) : conflat(v);
      body.add(w.body);
      load = w.load;
      break;
    }
    case 'coach':
    case 'brake-coach':
      body.add(coach(v, options.vanEnd ?? 'rear'));
      break;
    case 'hopper-wagon': {
      const w = hopperWagon(v);
      body.add(w.body);
      load = w.load;
      break;
    }
    case 'ladle-wagon': {
      const w = ladleWagon(v);
      body.add(w.body);
      ({ load, pot } = w);
      break;
    }
    case 'ingot-car': {
      const w = ingotCar(v);
      body.add(w.body);
      load = w.load;
      break;
    }
    case 'open-wagon': {
      const w = openWagon(v);
      body.add(w.body);
      load = w.load;
      break;
    }
  }

  const engine = v.spec.kind === 'tank-engine' || v.spec.kind === 'tender-engine';
  // Lamps: an engine carries a pair on each buffer beam (a tender engine
  // on its front, and on the back of its tender), a goods brake van a tail lamp.
  const beam = v.spec.lengthOverBuffers / 2 - BUFFER_LENGTH - 0.15;
  const lampEnds = v.spec.kind === 'tank-engine' ? [-1, 1] : v.spec.kind === 'tender-engine' ? [1] : v.spec.kind === 'tender' ? [-1] : [];
  for (const end of lampEnds) for (const side of [-1, 1]) oilLamp(body, end, end * beam, BUFFER_HEIGHT + 0.35, side * 0.75, HEAD_LAMP);
  if (v.spec.kind === 'brake-van') oilLamp(body, -1, -beam, BUFFER_HEIGHT + 0.35, -0.85, TAIL_LAMP);
  // Everything so far stays put on the body: bake it down to a mesh per material.
  bakeStatic(body, pot?.group ?? load);

  const style: WheelStyle = engine || v.spec.kind === 'tender' ? 'spoked' : v.spec.kind.endsWith('coach') || v.spec.kind === 'passenger-van' ? 'disc' : 'holed';
  const coupled: number[] = [];
  const wheelsets = v.spec.axleOffsets.map((offset, i) => {
    const diameter = v.spec.wheelDiameters?.[i] ?? v.spec.wheelDiameter;
    const radius = diameter / 2;
    // The coupled wheels are the ones of the driving diameter; carrying wheels are smaller.
    const isCoupled = engine && diameter === v.spec.wheelDiameter;
    if (isCoupled) coupled.push(offset);
    const ws = wheelset(radius, style, isCoupled ? { pinLength: 0.3 } : null);
    ws.position.set(offset, radius, 0);
    body.add(ws);
    return { ws, scale: v.spec.wheelDiameter / diameter };
  });

  // Where its parts are is worked out again only when it's changed (`updateVehicleView`).
  const drawn: VehicleView['drawn'] = { at: null, wheelTravel: 0, tilt: 0, load: 0, cargo: null };
  return {
    vehicle: v,
    root,
    live: false,
    drawn,
    wheelsets: wheelsets.map((w) => w.ws),
    wheelScale: wheelsets.map((w) => w.scale),
    load,
    pot,
    motion: motion(body, coupled, v.spec.wheelDiameter / 2, outsideMotion(v.spec, coupled)),
  };
}

/**
 * Merge every mesh under `group` (except under `keep`) into one mesh per
 * material, in the group's own frame. A vehicle is built from hundreds of
 * small parts, each its own draw call and its own matrix to update every
 * frame; baked, it's a handful. Vehicles alike then share the one geometry
 * (`pooled`), so it's only held, and sent to the graphics card, once.
 */
function bakeStatic(group: THREE.Group, keep: THREE.Object3D | null): void {
  group.updateMatrixWorld(true);
  const toGroup = group.matrixWorld.clone().invert();
  const kept = new Set<THREE.Object3D>();
  keep?.traverse((o) => kept.add(o));
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const baked: THREE.Mesh[] = [];
  const m = new THREE.Matrix4();
  group.traverse((o) => {
    if (kept.has(o) || !(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
    // Something hidden may be shown later: leave it be.
    for (let p: THREE.Object3D | null = o; p && p !== group; p = p.parent) if (!p.visible) return;
    m.multiplyMatrices(toGroup, o.matrixWorld);
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(m);
    // A mirrored part's triangles wind the other way: turn them back.
    if (m.determinant() < 0) {
      for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) {
        const n = a.itemSize;
        const arr = a.array;
        for (let t = 0; t < a.count; t += 3) {
          for (let k = 0; k < n; k++) {
            const i1 = (t + 1) * n + k;
            const i2 = (t + 2) * n + k;
            const x = arr[i1]!;
            arr[i1] = arr[i2]!;
            arr[i2] = x;
          }
        }
      }
    }
    const add = (material: THREE.Material, part: THREE.BufferGeometry) => {
      const list = byMaterial.get(material);
      if (list) list.push(part);
      else byMaterial.set(material, [part]);
    };
    // One with a material to each face: each face to the mesh of its own.
    if (Array.isArray(o.material)) {
      for (const { start, count, materialIndex } of o.geometry.groups) add(o.material[materialIndex ?? 0]!, slice(g, start, count));
      g.dispose();
    } else add(o.material as THREE.Material, g);
    baked.push(o);
  });
  // The parts' own geometry was never drawn, so holds nothing on the GPU: let it go.
  for (const o of baked) o.removeFromParent();
  // Drop the groups left empty.
  const empty: THREE.Object3D[] = [];
  group.traverse((o) => {
    if (o !== group && o.type === 'Group' && !kept.has(o) && !hasMesh(o)) empty.push(o);
  });
  for (const o of empty) o.removeFromParent();
  for (const [material, parts] of byMaterial) {
    const mesh = shared(new THREE.Mesh(pooled(mergeLike(parts)), material));
    mesh.name = 'baked';
    group.add(mesh);
  }
}

const hasMesh = (o: THREE.Object3D): boolean => o instanceof THREE.Mesh || o.children.some(hasMesh);

/** Some of a non-indexed geometry's triangles, as one of their own. */
function slice(g: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes) as Array<[string, THREE.BufferAttribute]>) {
    out.setAttribute(name, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize));
  }
  return out;
}

const pool = new Map<string, THREE.BufferGeometry[]>();
/** The geometry just like this one, if there's been one; or this one, from now on. */
function pooled(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const arrays = (x: THREE.BufferGeometry) => Object.values(x.attributes).map((a) => (a as THREE.BufferAttribute).array as Float32Array);
  const mine = arrays(g);
  let hash = 2166136261;
  for (const a of mine) for (const n of new Uint32Array(a.buffer, a.byteOffset, a.length)) hash = Math.imul(hash ^ n, 16777619);
  const key = `${Object.keys(g.attributes).join()}:${g.attributes.position!.count}:${hash}`;
  const like = pool.get(key) ?? [];
  const same = like.find((x) => arrays(x).every((a, i) => a.every((n, k) => n === mine[i]![k])));
  if (same) {
    g.dispose();
    return same;
  }
  pool.set(key, [...like, g]);
  return g;
}

/** Merge non-indexed geometries, keeping position, normal and uv (filled in where a part has none). */
function mergeLike(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const count = parts.reduce((n, p) => n + p.attributes.position!.count, 0);
  const out: Record<'position' | 'normal' | 'uv', Float32Array> = {
    position: new Float32Array(count * 3),
    normal: new Float32Array(count * 3),
    uv: new Float32Array(count * 2),
  };
  const anyUv = parts.some((p) => p.attributes.uv);
  let at = 0;
  for (const p of parts) {
    if (!p.attributes.normal) p.computeVertexNormals();
    out.position.set(p.attributes.position!.array as Float32Array, at * 3);
    out.normal.set(p.attributes.normal!.array as Float32Array, at * 3);
    if (p.attributes.uv) out.uv.set(p.attributes.uv.array as Float32Array, at * 2);
    at += p.attributes.position!.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(out.normal, 3));
  if (anyUv) g.setAttribute('uv', new THREE.BufferAttribute(out.uv, 2));
  g.computeBoundingSphere();
  return g;
}

/** Take a view's meshes out of the scene and free what only it uses. */
export function disposeVehicleView(view: VehicleView): void {
  view.root.removeFromParent();
  view.root.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.sharedGeometry) o.geometry.dispose();
  });
}

/** The line a wagon's rolled about in a tippler, above its track's level, m. */
export const TIP_AXIS = 1.75;

/**
 * Put a vehicle's view where it is. Nearly all of them stand still, or are
 * lost in the fog beyond `far` from the camera: those are left as they were,
 * and the lost ones not drawn.
 */
export function updateVehicleView(view: VehicleView, railway: Railway, camera?: THREE.Vector3, far = Infinity): void {
  const { vehicle: v, drawn, root } = view;
  const still = drawn.at === v.position && drawn.wheelTravel === v.wheelTravel && drawn.tilt === v.tilt && drawn.load === v.load && drawn.cargo === v.cargo;
  if (!view.live) {
    root.updateMatrixWorld = leaveBe;
    const pose = still || !camera ? null : railway.bodyPose(v);
    if (camera) {
      const { x, y, z } = pose ?? root.position;
      root.visible = Math.hypot(x - camera.x, y - camera.y, z - camera.z) - v.halfLength < far;
    }
    // (Moving, out of sight: where it is will do, so it's known when it comes into sight.)
    if (pose && !root.visible) {
      root.position.set(pose.x, pose.y, pose.z);
      drawn.at = null;
    }
    if (still || !root.visible) return;
  }
  drawn.at = v.position;
  drawn.wheelTravel = v.wheelTravel;
  drawn.tilt = v.tilt;
  drawn.load = v.load;
  drawn.cargo = v.cargo;
  place(view, railway);
  if (!view.live) THREE.Group.prototype.updateMatrixWorld.call(root, true);
}

/** three's own update of where its parts are, each frame, isn't needed. */
const leaveBe = (): void => {};

function place(view: VehicleView, railway: Railway): void {
  const v = view.vehicle;
  const pose = railway.bodyPose(v);
  view.root.position.set(pose.x, pose.y, pose.z);
  // (Rolled about its own length first, then turned to lie along the line.)
  view.root.rotation.set(view.pot ? 0 : -v.tilt, -pose.heading, 0, 'YXZ');
  if (view.pot) {
    const over = v.tilt / ROLL.at;
    view.pot.group.rotation.x = -v.tilt;
    view.pot.group.position.set(0, TRUNNION + ROLL.up * over, -ROLL.out * over);
    view.pot.pour.visible = v.tilt > 1 && v.load > 0;
  } else if (v.tilt) {
    const side = TIP_AXIS * Math.sin(v.tilt);
    view.root.position.x -= Math.sin(pose.heading) * side;
    view.root.position.z += Math.cos(pose.heading) * side;
    view.root.position.y += TIP_AXIS * (1 - Math.cos(v.tilt));
  }
  // Wheels turn with their own travel: spinning in a slip, stopped in a skid.
  // Smaller carrying wheels turn faster than the coupled wheels.
  const angle = -v.wheelTravel / (v.spec.wheelDiameter / 2);
  view.wheelsets.forEach((ws, i) => (ws.rotation.z = angle * (view.wheelScale[i] ?? 1)));
  view.motion?.(angle);
  if (view.load) {
    view.load.visible = v.load > 0;
    if (view.load.visible) showLoad(view.load, v.cargo);
  }
}

/** World position of the middle of a vehicle's buffer beam at one end. */
export function bufferBeamPoint(railway: Railway, v: Vehicle, end: VehicleEnd, out: THREE.Vector3): THREE.Vector3 {
  const pose = railway.bodyPose(v);
  const reach = (v.halfLength - BUFFER_LENGTH) * (end === 'front' ? 1 : -1);
  return out.set(pose.x + Math.cos(pose.heading) * reach, pose.y + RAIL_TOP + BUFFER_HEIGHT - 0.1, pose.z + Math.sin(pose.heading) * reach);
}

/** How far off a coupling chain can be made out, m. */
const CHAINS_SEEN = 150;

/**
 * Coupling chains drawn between the buffer beams of coupled vehicles; they
 * visibly stretch and sag as the slack runs in and out.
 */
export class CouplingViews {
  readonly group = new THREE.Group();
  private readonly pool: THREE.Mesh[] = [];
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  private links: readonly Link[] = [];
  private byCoupling = new Map<Coupling, Link>();

  /** Only those near enough to the camera to make out. */
  update(railway: Railway, camera: THREE.Vector3): void {
    if (this.links !== railway.links) {
      this.links = railway.links;
      this.byCoupling = new Map(railway.links.flatMap((l) => (l.coupling ? [[l.coupling, l] as const] : [])));
    }
    let i = 0;
    for (const c of railway.couplings) {
      const at = railway.bodyPose(c.a);
      if (Math.hypot(at.x - camera.x, at.y - camera.y, at.z - camera.z) > CHAINS_SEEN) continue;
      let mesh = this.pool[i];
      if (!mesh) {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.07, 0.07), MATERIALS.coupling);
        this.pool.push(mesh);
        this.group.add(mesh);
      }
      mesh.visible = true;
      bufferBeamPoint(railway, c.a, c.aEnd, this.a);
      bufferBeamPoint(railway, c.b, c.bEnd, this.b);
      const length = this.a.distanceTo(this.b);
      // Sag when slack, straight when taut.
      const link = this.byCoupling.get(c);
      const slackLeft = link ? Math.max(0, c.slack - Math.max(0, link.gap)) : 0;
      mesh.position.copy(this.a).add(this.b).multiplyScalar(0.5);
      mesh.position.y -= slackLeft * 0.8;
      mesh.scale.set(Math.max(length, 0.05), 1, 1);
      mesh.rotation.set(0, -Math.atan2(this.b.z - this.a.z, this.b.x - this.a.x), 0);
      i++;
    }
    for (; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }
}
