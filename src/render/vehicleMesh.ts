import * as THREE from 'three/webgpu';
import { FOOT, INCH, type Railway, type Vehicle, type VehicleEnd, type VehicleSpec } from '../sim';
import { RAIL_TOP } from './trackMesh';

/**
 * Grey-box models of the rolling stock. Each vehicle is a group in its own
 * frame: +x towards its front, +z to its right, y up from rail level, with
 * the origin on the centre line midway between the buffer faces.
 */

const BUFFER_HEIGHT = 3 * FOOT + 5 * INCH; // above rail
const BUFFER_SPREAD = (5 * FOOT + 8.5 * INCH) / 2; // half the buffer centres
const BUFFER_LENGTH = 1 * FOOT + 6 * INCH;
const WHEEL_GAUGE_HALF = 0.75;

const mat = (color: number, roughness = 0.9, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const MATERIALS = {
  black: mat(0x161514, 0.7, 0.2),
  ironwork: mat(0x1f1c19, 0.85),
  wheel: mat(0x2a2522, 0.6, 0.4),
  tyre: mat(0x8d877e, 0.35, 0.8),
  bufferHead: mat(0x9a948a, 0.4, 0.7),
  coal: mat(0x0c0b0b, 0.95),
  van: mat(0x55524d, 0.9),
  roof: mat(0x3b3936, 0.9),
  bufferBeam: mat(0x8c2218, 0.7),
  brass: mat(0xb08a3e, 0.35, 0.8),
  coupling: mat(0x272320, 0.6, 0.5),
  rod: mat(0x77726a, 0.35, 0.85),
};

/** Private-owner and company wagon liveries of the period, roughly. */
const WAGON_COLOURS = [0x6e2c1f, 0x55524d, 0x3d3a36, 0x8a8478, 0x1f1d1b, 0x5a3f2a, 0x7b2a24, 0x4a5a4a];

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
  /** Moves the rods to suit the coupled wheels' angle. */
  motion: ((angle: number) => void) | null;
}

// ---- Wheels -------------------------------------------------------------------

/**
 * Engines run on spoked wheels, coaches on solid (Mansell-pattern) discs and
 * wagons on three-hole discs. Wheel geometry lies in the xy plane, its axle
 * along z, and is shared between every wheel of the same kind.
 */
type WheelStyle = 'spoked' | 'disc' | 'holed';

/** Quartered cranks: the right-hand (+z) crank leads the left by 90°. */
const CRANK_PHASE = { [-1]: 0, [1]: Math.PI / 2 } as Record<number, number>;
/** Crank throw: half the 26 in stroke of both engines' cylinders. */
const CRANK_THROW = 13 * INCH;
const TYRE_DEPTH = 0.13;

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
  const rimInner = radius * 0.86;
  const parts = [slab(annulus(radius, rimInner), TYRE_DEPTH)];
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

/**
 * A pair of wheels on their axle. For coupled wheels, `pinLength` is how far
 * each crank pin stands out from the wheel face: longer where a connecting
 * rod drives it outside the coupling rod.
 */
function wheelset(radius: number, style: WheelStyle, coupled: { pinLength: number } | null): THREE.Group {
  const g = new THREE.Group();
  g.add(shared(new THREE.Mesh(AXLE, MATERIALS.ironwork)));
  for (const side of [-1, 1]) {
    const crank = CRANK_PHASE[side]!;
    const wheel = shared(new THREE.Mesh(wheelGeometry(radius, style, coupled ? crank + Math.PI : null), MATERIALS.wheel));
    wheel.position.z = side * WHEEL_GAUGE_HALF;
    g.add(wheel);
    if (coupled) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, coupled.pinLength, 10), MATERIALS.rod);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(Math.cos(crank) * CRANK_THROW, Math.sin(crank) * CRANK_THROW, side * (WHEEL_GAUGE_HALF + coupled.pinLength / 2));
      g.add(pin);
    }
  }
  return g;
}

/** Where a side's crank pin is, relative to its axle, with the wheels turned by `angle`. */
const crankPin = (side: number, angle: number) => {
  const a = CRANK_PHASE[side]! + angle;
  return { x: Math.cos(a) * CRANK_THROW, y: Math.sin(a) * CRANK_THROW };
};

/** Coupling rods (and, on an engine with outside cylinders, connecting rods) that follow the cranks round. */
function motion(v: Vehicle, body: THREE.Group, coupled: number[], radius: number): ((angle: number) => void) | null {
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
  const outside = isBigEngine(v.spec);
  const main = [...coupled].sort((a, b) => a - b)[Math.floor(coupled.length / 2)]!;
  const conRods = outside
    ? [-1, 1].map((side) => {
        const rod = box(CON_ROD, 0.13, 0.05, MATERIALS.rod, 0, 0, side * (rodZ + 0.1));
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
      const p = crankPin(side, angle);
      const px = main + p.x;
      const py = radius + p.y;
      const dy = CYLINDER_Y - py;
      const xc = px + Math.sqrt(CON_ROD * CON_ROD - dy * dy);
      crosshead.position.x = xc;
      crosshead.position.y = CYLINDER_Y;
      rod.position.set((px + xc) / 2, (py + CYLINDER_Y) / 2, rod.position.z);
      rod.rotation.z = Math.atan2(dy, xc - px);
    }
  };
}

/** The 2-6-4T's outside cylinders: centre line height, and connecting rod length, m. */
const CYLINDER_Y = 0.95;
const CON_ROD = 2.45;

function buffers(group: THREE.Group, halfLength: number, beam = true) {
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const x = end * (halfLength - BUFFER_LENGTH / 2);
      group.add(cylinderX(0.1, BUFFER_LENGTH, MATERIALS.ironwork, x, BUFFER_HEIGHT, side * BUFFER_SPREAD, 12));
      group.add(cylinderX(0.2, 0.05, MATERIALS.bufferHead, end * (halfLength - 0.025), BUFFER_HEIGHT, side * BUFFER_SPREAD));
    }
    if (beam) {
      group.add(box(0.2, 0.35, 2.5, MATERIALS.bufferBeam, end * (halfLength - BUFFER_LENGTH - 0.1), BUFFER_HEIGHT, 0));
    }
  }
}

function openWagon(v: Vehicle, colour: number): { body: THREE.Group; load: THREE.Object3D } {
  const g = new THREE.Group();
  const headstocks = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  g.add(box(headstocks - 0.1, 0.3, 2.0, MATERIALS.ironwork, 0, 0.95, 0));
  const bodyHeight = 1.15;
  const sides = mat(colour);
  const floorY = 1.1;
  // Walls as four slabs so the load shows inside.
  g.add(box(headstocks, bodyHeight, 0.08, sides, 0, floorY + bodyHeight / 2, 1.2));
  g.add(box(headstocks, bodyHeight, 0.08, sides, 0, floorY + bodyHeight / 2, -1.2));
  g.add(box(0.08, bodyHeight, 2.4, sides, headstocks / 2, floorY + bodyHeight / 2, 0));
  g.add(box(0.08, bodyHeight, 2.4, sides, -headstocks / 2, floorY + bodyHeight / 2, 0));
  g.add(box(headstocks, 0.06, 2.4, sides, 0, floorY, 0));
  const load = box(headstocks - 0.2, 0.9, 2.3, MATERIALS.coal, 0, floorY + 0.65, 0);
  g.add(load);
  buffers(g, v.halfLength, false);
  return { body: g, load };
}

function brakeVan(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const frame = v.spec.lengthOverBuffers - 2 * BUFFER_LENGTH;
  g.add(box(frame, 0.3, 2.2, MATERIALS.ironwork, 0, 0.95, 0));
  g.add(box(frame, 0.08, 2.4, MATERIALS.van, 0, 1.15, 0));
  const body = 16 * FOOT;
  g.add(box(body, 2.0, 2.3, MATERIALS.van, 0, 2.2, 0));
  g.add(box(body + 0.4, 0.12, 2.5, MATERIALS.roof, 0, 3.25, 0));
  // Veranda end walls and handrails.
  for (const end of [-1, 1]) {
    g.add(box(0.08, 1.0, 2.3, MATERIALS.van, end * (frame / 2 - 0.05), 1.7, 0));
  }
  buffers(g, v.halfLength);
  return g;
}

/** Where the chimney, safety valves and whistle are on an engine, in its own frame. */
export interface EngineFittings {
  chimney: { x: number; y: number };
  safetyValves: { x: number; y: number };
  whistle: { x: number; y: number };
}

/** A big engine (over 12 m) is drawn as the 2-6-4T, a small one as the Jinty. */
const isBigEngine = (spec: VehicleSpec) => spec.lengthOverBuffers > 12;

export function engineFittings(spec: VehicleSpec): EngineFittings {
  return isBigEngine(spec)
    ? { chimney: { x: 5.0, y: 4.0 }, safetyValves: { x: -1.25, y: 3.65 }, whistle: { x: -1.5, y: 4.05 } }
    : { chimney: { x: 3.25, y: 3.85 }, safetyValves: { x: -1.25, y: 3.45 }, whistle: { x: -1.65, y: 3.95 } };
}

/**
 * The Fowler 2-6-4T: long side tanks, a roomy cab and a big bunker, outside
 * cylinders, a pony truck ahead and a bogie under the bunker.
 */
function passengerTank(v: Vehicle): THREE.Group {
  const g = new THREE.Group();
  const L = v.spec.lengthOverBuffers;
  const frame = L - 2 * BUFFER_LENGTH;
  const black = MATERIALS.black;
  g.add(box(frame, 0.55, 1.2, black, 0, 1.05, 0)); // frames, inside the wheels
  g.add(box(frame, 0.08, 2.7, black, 0, 1.42, 0)); // running plate
  const boilerR = 0.8;
  const boilerY = 2.62;
  g.add(cylinderX(boilerR, 6.2, black, 1.3, boilerY, 0, 28)); // boiler and firebox
  g.add(cylinderX(boilerR + 0.06, 1.3, black, 5.0, boilerY, 0, 28)); // smokebox
  g.add(cylinderX(boilerR - 0.1, 0.05, MATERIALS.ironwork, 5.66, boilerY, 0, 28)); // smokebox door
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.55, 16), black);
  chimney.position.set(5.0, boilerY + boilerR + 0.28, 0);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), black);
  dome.position.set(2.2, boilerY + boilerR - 0.08, 0);
  const valves = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.35, 12), MATERIALS.brass);
  valves.position.set(-1.25, boilerY + boilerR + 0.12, 0);
  g.add(chimney, dome, valves);
  // Side tanks, cut away at the front over the cylinders.
  for (const side of [-1, 1]) g.add(box(5.4, 1.75, 0.6, black, 1.35, 2.3, side * 1.08));
  // Cab and bunker.
  g.add(box(2.3, 2.55, 2.75, black, -2.75, 2.7, 0));
  g.add(box(2.5, 0.12, 2.85, MATERIALS.roof, -2.75, 4.02, 0));
  g.add(box(2.6, 1.8, 2.65, black, -5.2, 2.33, 0)); // bunker
  g.add(box(2.4, 0.3, 2.4, MATERIALS.coal, -5.2, 3.25, 0));
  // Outside cylinders, steeply inclined on the real thing; level here.
  for (const side of [-1, 1]) {
    g.add(cylinderX(0.34, 1.1, black, 3.95, CYLINDER_Y, side * 1.1, 16));
    // Slide bars, above and below the crosshead's path.
    for (const dy of [-0.14, 0.14]) g.add(box(0.95, 0.05, 0.06, MATERIALS.rod, 2.93, CYLINDER_Y + dy, side * 1.02));
  }
  buffers(g, v.halfLength);
  return g;
}

/**
 * The Jinty's cab, hollow so it can be stood in: the spectacle plate at the
 * front with its round lookouts, side sheets with their big openings, the
 * back sheet against the bunker, and a roof curved across. Dimensions are in
 * `JINTY_CAB`; the fittings inside belong to the footplate (render/cab.ts).
 */
export const JINTY_CAB = {
  front: -1.65,
  back: -3.65,
  halfWidth: 1.3,
  floor: 1.34,
  eaves: 3.62,
  /** Centre of each spectacle lookout. */
  lookout: { z: 0.92, y: 3.2, r: 0.21 },
};

const SHEET = 0.05;

/** A plate in the vehicle's yz plane (across the engine) with round holes, at `x`. */
function crossPlate(width: number, bottom: number, top: number, holes: Array<{ z: number; y: number; r: number }>, x: number, m: THREE.Material) {
  const s = new THREE.Shape();
  s.moveTo(-width, bottom);
  s.lineTo(width, bottom);
  s.lineTo(width, top);
  s.lineTo(-width, top);
  s.closePath();
  for (const h of holes) {
    const p = new THREE.Path();
    p.absarc(h.z, h.y, h.r, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  const g = slab(s, SHEET, 24);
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

function jintyCab(): THREE.Group {
  const c = JINTY_CAB;
  const g = new THREE.Group();
  const black = MATERIALS.black;
  const look = c.lookout;
  // Spectacle plate, cut round the firebox (the backhead fills the gap below).
  g.add(crossPlate(c.halfWidth, c.floor, c.eaves, [look, { ...look, z: -look.z }], c.front, black));
  // Back sheet, with lookouts over the bunker.
  g.add(crossPlate(c.halfWidth, 2.9, c.eaves, [{ z: 0.62, y: 3.22, r: 0.16 }, { z: -0.62, y: 3.22, r: 0.16 }], c.back, black));
  // Side sheets: solid to the waist, a big opening above with the roof pillars either side.
  for (const side of [-1, 1]) {
    const length = c.front - c.back;
    const s = new THREE.Shape();
    s.moveTo(0, c.floor - 0.06);
    s.lineTo(length, c.floor - 0.06);
    s.lineTo(length, c.eaves);
    s.lineTo(0, c.eaves);
    s.closePath();
    const opening = new THREE.Path();
    const [x0, x1, y0, y1, r] = [0.28, length - 0.4, 2.38, 3.36, 0.18];
    opening.moveTo(x0, y0);
    opening.lineTo(x0, y1 - r);
    opening.quadraticCurveTo(x0, y1, x0 + r, y1);
    opening.lineTo(x1 - r, y1);
    opening.quadraticCurveTo(x1, y1, x1, y1 - r);
    opening.lineTo(x1, y0);
    opening.closePath();
    s.holes.push(opening);
    const sheet = new THREE.Mesh(slab(s, SHEET, 8), black);
    sheet.position.set(c.back, 0, side * (c.halfWidth - SHEET / 2));
    // Beading round the opening's edge: a handrail each side of it.
    g.add(sheet);
    for (const x of [c.back + x0 - 0.04, c.back + x1 + 0.04]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 8), MATERIALS.brass);
      rail.position.set(x, 1.9, side * (c.halfWidth + 0.04));
      g.add(rail);
    }
  }
  const roof = curvedRoof(c.front - c.back + 0.25, c.halfWidth + 0.1, c.eaves, 0.2, MATERIALS.roof);
  roof.position.x = (c.front + c.back) / 2;
  g.add(roof);
  // The floor of the footplate: wooden boards over the steel.
  g.add(box(c.front - c.back - 0.05, 0.04, 2 * c.halfWidth - 0.1, mat(0x3a2e22, 0.95), (c.front + c.back) / 2, c.floor + 0.02, 0));
  return g;
}

function tankEngine(v: Vehicle): THREE.Group {
  if (isBigEngine(v.spec)) return passengerTank(v);
  const g = new THREE.Group();
  const L = v.spec.lengthOverBuffers;
  const frame = L - 2 * BUFFER_LENGTH;
  const black = MATERIALS.black;
  g.add(box(frame, 0.5, 1.2, black, 0, 1.0, 0)); // frames, inside the wheels
  g.add(box(frame, 0.08, 2.6, black, 0, 1.3, 0)); // running plate
  const boilerR = 0.72;
  const boilerY = 2.35;
  g.add(cylinderX(boilerR, 5.6, black, 0.9, boilerY, 0, 28)); // boiler
  g.add(cylinderX(boilerR + 0.06, 1.0, black, 3.2, boilerY, 0, 28)); // smokebox
  g.add(cylinderX(boilerR - 0.1, 0.05, MATERIALS.ironwork, 3.72, boilerY, 0, 28)); // smokebox door
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.8, 16), black);
  chimney.position.set(3.25, boilerY + boilerR + 0.35, 0);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), black);
  dome.position.set(0.9, boilerY + boilerR - 0.05, 0);
  const valves = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.4, 12), MATERIALS.brass);
  valves.position.set(-1.25, boilerY + boilerR + 0.15, 0);
  g.add(chimney, dome, valves);
  // Side tanks alongside the boiler.
  for (const side of [-1, 1]) g.add(box(4.6, 1.6, 0.55, black, 0.7, 2.1, side * 1.0));
  // Cab and bunker at the rear.
  g.add(jintyCab());
  g.add(box(1.4, 1.6, 2.5, black, -4.3, 2.1, 0)); // bunker
  g.add(box(1.2, 0.3, 2.2, MATERIALS.coal, -4.3, 2.95, 0));
  // Cylinders between the frames: inside cylinders, so only the steam chest shows.
  buffers(g, v.halfLength);
  return g;
}

/** LMS crimson lake, with its gold and black lining. */
const CRIMSON = '#6b1c1a';
const COACH = { body: 17.37, height: 2.55, floor: 1.15, width: 2.75 };
const coachSides = new Map<string, THREE.CanvasTexture>();

/**
 * One side of a non-corridor coach, from its front end (+x) at the left of
 * the canvas: a door to every compartment, each with its droplight between
 * two quarter-lights. A brake third has the guard's van at one end: double
 * doors, a small window and the duckets the guard looks out of.
 */
function coachSide(brake: boolean): THREE.CanvasTexture {
  const key = brake ? 'brake' : 'third';
  const cached = coachSides.get(key);
  if (cached) return cached;
  const w = 1024;
  const h = 160;
  const ppm = w / COACH.body;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = CRIMSON;
  ctx.fillRect(0, 0, w, h);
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
    ctx.fillStyle = '#5a1716';
    ctx.fillRect(dx, h * 0.08, door, h * 0.86); // the door, a shade darker
    ctx.strokeStyle = '#1a0a08';
    ctx.lineWidth = 2;
    ctx.strokeRect(dx, h * 0.08, door, h * 0.86);
    ctx.fillStyle = '#2a2e31';
    ctx.fillRect(dx + 5, windowTop, door - 10, windowBottom - windowTop); // droplight
    ctx.fillRect(x0 + 6, windowTop + 4, (cw - door) / 2 - 12, windowBottom - windowTop - 8); // quarter-lights
    ctx.fillRect(dx + door + 6, windowTop + 4, (cw - door) / 2 - 12, windowBottom - windowTop - 8);
    ctx.fillStyle = '#c9a54a';
    ctx.fillRect(dx + door - 8, h * 0.55, 3, 8); // door handle
  }
  if (brake) {
    const x0 = compartments * compartment * ppm;
    const vw = w - x0;
    for (const at of [0.28, 0.52]) {
      ctx.strokeStyle = '#1a0a08';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + vw * at, h * 0.08, vw * 0.22, h * 0.86); // double doors
    }
    ctx.fillStyle = '#2a2e31';
    ctx.fillRect(x0 + vw * 0.08, windowTop, vw * 0.12, windowBottom - windowTop);
    ctx.fillRect(x0 + vw * 0.82, windowTop, vw * 0.1, windowBottom - windowTop);
  }
  // Lining: a gold line along the waist and above the windows, black edged.
  for (const y of [h * 0.1, h * 0.56]) {
    ctx.fillStyle = '#111';
    ctx.fillRect(0, y - 2, w, 5);
    ctx.fillStyle = '#c9a54a';
    ctx.fillRect(0, y, w, 2);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  coachSides.set(key, t);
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
  // A box's +z face shows the canvas with its left edge at the rear (-x),
  // its -z face with its left edge at the front. The van is drawn at the
  // canvas's right, so mirror whichever side would put it at the wrong end.
  const vanFront = vanEnd === 'front';
  const plusZ = coachMaterial(brake, !vanFront);
  const minusZ = coachMaterial(brake, vanFront);
  const y = COACH.floor + COACH.height / 2;
  const body = new THREE.Mesh(new THREE.BoxGeometry(COACH.body, COACH.height, COACH.width), [
    COACH_END,
    COACH_END,
    COACH_END,
    COACH_END,
    plusZ,
    minusZ,
  ]);
  body.position.y = y;
  g.add(body);
  const roof = cylinderX(COACH.width / 2 + 0.05, COACH.body + 0.1, MATERIALS.roof, 0, COACH.floor + COACH.height, 0, 24);
  roof.scale.set(0.24, 1, 1);
  g.add(roof);
  buffers(g, v.halfLength);
  return g;
}

const COACH_END = mat(0x6b1c1a, 0.75);
const coachMaterials = new Map<string, THREE.Material>();
/** A coach side's material, mirrored end to end if asked. */
function coachMaterial(brake: boolean, mirror: boolean): THREE.Material {
  const key = `${brake}:${mirror}`;
  let m = coachMaterials.get(key);
  if (!m) {
    let map: THREE.Texture = coachSide(brake);
    if (mirror) {
      map = map.clone();
      map.wrapS = THREE.RepeatWrapping;
      map.repeat.x = -1;
      map.offset.x = 1;
      map.needsUpdate = true;
    }
    m = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
    coachMaterials.set(key, m);
  }
  return m;
}

let colourIndex = 0;

export interface ViewOptions {
  /** For a brake coach: which end its guard's van is at. */
  vanEnd?: VehicleEnd;
}

export function createVehicleView(v: Vehicle, options: ViewOptions = {}): VehicleView {
  const root = new THREE.Group();
  root.name = v.label;
  const body = new THREE.Group();
  body.position.y = RAIL_TOP;
  root.add(body);

  let load: THREE.Object3D | null = null;
  switch (v.spec.kind) {
    case 'tank-engine':
      body.add(tankEngine(v));
      break;
    case 'brake-van':
      body.add(brakeVan(v));
      break;
    case 'coach':
    case 'brake-coach':
      body.add(coach(v, options.vanEnd ?? 'rear'));
      break;
    case 'open-wagon': {
      const w = openWagon(v, WAGON_COLOURS[colourIndex++ % WAGON_COLOURS.length]!);
      body.add(w.body);
      load = w.load;
      break;
    }
  }

  const engine = v.spec.kind === 'tank-engine';
  const style: WheelStyle = engine ? 'spoked' : v.spec.kind.endsWith('coach') ? 'disc' : 'holed';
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

  return {
    vehicle: v,
    root,
    wheelsets: wheelsets.map((w) => w.ws),
    wheelScale: wheelsets.map((w) => w.scale),
    load,
    motion: motion(v, body, coupled, v.spec.wheelDiameter / 2),
  };
}

/** Take a view's meshes out of the scene and free what only it uses. */
export function disposeVehicleView(view: VehicleView): void {
  view.root.removeFromParent();
  view.root.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.sharedGeometry) o.geometry.dispose();
  });
}

export function updateVehicleView(view: VehicleView, railway: Railway): void {
  const v = view.vehicle;
  const pose = railway.bodyPose(v);
  view.root.position.set(pose.x, pose.y, pose.z);
  view.root.rotation.y = -pose.heading;
  // Wheels turn with their own travel: spinning in a slip, stopped in a skid.
  // Smaller carrying wheels turn faster than the coupled wheels.
  const angle = -v.wheelTravel / (v.spec.wheelDiameter / 2);
  view.wheelsets.forEach((ws, i) => (ws.rotation.z = angle * (view.wheelScale[i] ?? 1)));
  view.motion?.(angle);
  if (view.load) view.load.visible = v.load > 0;
}

/** World position of the middle of a vehicle's buffer beam at one end. */
export function bufferBeamPoint(railway: Railway, v: Vehicle, end: VehicleEnd, out: THREE.Vector3): THREE.Vector3 {
  const pose = railway.bodyPose(v);
  const reach = (v.halfLength - BUFFER_LENGTH) * (end === 'front' ? 1 : -1);
  return out.set(pose.x + Math.cos(pose.heading) * reach, pose.y + RAIL_TOP + BUFFER_HEIGHT - 0.1, pose.z + Math.sin(pose.heading) * reach);
}

/**
 * Coupling chains drawn between the buffer beams of coupled vehicles; they
 * visibly stretch and sag as the slack runs in and out.
 */
export class CouplingViews {
  readonly group = new THREE.Group();
  private readonly pool: THREE.Mesh[] = [];
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  update(railway: Railway): void {
    railway.couplings.forEach((c, i) => {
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
      const link = railway.links.find((l) => l.coupling === c);
      const slackLeft = link ? Math.max(0, c.slack - Math.max(0, link.gap)) : 0;
      mesh.position.copy(this.a).add(this.b).multiplyScalar(0.5);
      mesh.position.y -= slackLeft * 0.8;
      mesh.scale.set(Math.max(length, 0.05), 1, 1);
      mesh.rotation.set(0, -Math.atan2(this.b.z - this.a.z, this.b.x - this.a.x), 0);
    });
    for (let i = railway.couplings.length; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }
}
