import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CANAL, type Canal, type CanalRailBridge, type NarrowBoat } from '../world';

/**
 * What's on and over the canals: the branches' bridges across them, riveted
 * plate girders either side of the tracks on a deck of troughs, the
 * ballast carried over; and the narrow boats, black-tarred hulls with
 * the cabin aft in their owners' colours, the hold sheeted over when
 * laden.
 */

const IRON = new THREE.MeshStandardMaterial({ color: 0x2c3133, roughness: 0.65, metalness: 0.4 });
const TAR = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.7 });
const SHEET = new THREE.MeshStandardMaterial({ color: 0x3b3a30, roughness: 0.95 });
const PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });

/** The owners' colours: the cabin's sides and its panels. */
const LIVERIES: ReadonlyArray<readonly [number, number]> = [
  [0x7a1f1a, 0x2f5a36],
  [0x1f3a63, 0xb38a2a],
  [0x2f5a36, 0x9a2a22],
  [0x5a2a4a, 0xc9b27a],
];

/** The girders' depth below the rails and height above them, m. */
const GIRDER = { below: CANAL.railDeck, above: 1.1, thick: 0.35 };

export function createCanalFeatures(canals: readonly Canal[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'canals';
  const iron: THREE.BufferGeometry[] = [];
  const tar: THREE.BufferGeometry[] = [];
  const sheet: THREE.BufferGeometry[] = [];
  const paint: THREE.BufferGeometry[] = [];
  for (const c of canals) {
    for (const b of c.underRail) railBridge(b, iron);
    for (const boat of c.boats) narrowBoat(boat, tar, sheet, paint);
  }
  for (const [list, material, name] of [
    [iron, IRON, 'rail bridges'],
    [tar, TAR, 'boats'],
    [sheet, SHEET, 'boat sheets'],
    [paint, PAINT, 'boat cabins'],
  ] as const) {
    if (!list.length) continue;
    const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `canal:${name}`;
    group.add(mesh);
  }
  return group;
}

/** A box at a place, turned to an angle about the vertical: x along it, z across. */
function placed(sx: number, sy: number, sz: number, x: number, y: number, z: number, at: { x: number; z: number; angle: number }): THREE.BufferGeometry {
  return new THREE.BoxGeometry(sx, sy, sz)
    .translate(x, y, z)
    .rotateY(-at.angle)
    .translate(at.x, 0, at.z);
}

function railBridge(b: CanalRailBridge, out: THREE.BufferGeometry[]): void {
  // The deck under the ballast, wall to wall.
  out.push(placed(b.length, GIRDER.below - 0.25, b.width, 0, -(GIRDER.below + 0.25) / 2, 0, b));
  for (const side of [-1, 1]) {
    const z = side * (b.width / 2 + GIRDER.thick / 2);
    // The web, and a flange top and bottom.
    out.push(placed(b.length, GIRDER.below + GIRDER.above, GIRDER.thick, 0, (GIRDER.above - GIRDER.below) / 2, z, b));
    for (const y of [-GIRDER.below, GIRDER.above]) out.push(placed(b.length, 0.12, 0.9, 0, y, z, b));
    // Stiffeners down the web, outside.
    for (let x = -b.length / 2 + 0.6; x <= b.length / 2 - 0.5; x += 1.6) out.push(placed(0.14, GIRDER.below + GIRDER.above, 0.25, x, (GIRDER.above - GIRDER.below) / 2, z + side * 0.25, b));
  }
}

function narrowBoat(boat: NarrowBoat, tar: THREE.BufferGeometry[], sheet: THREE.BufferGeometry[], paint: THREE.BufferGeometry[]): void {
  const beam = 2.1;
  const freeboard = boat.loaded ? 0.35 : 1.0;
  const water = CANAL.level;
  const deck = water + freeboard;
  const L = boat.length;
  // The hull, its bow drawn fine.
  tar.push(placed(L - 2.5, freeboard + 0.6, beam, -1.25, deck - (freeboard + 0.6) / 2, 0, boat));
  const bow = new THREE.CylinderGeometry(beam / 2, beam / 2, freeboard + 0.6, 3, 1).rotateY(Math.PI / 2);
  bow.scale(2.4, 1, 1);
  tar.push(bow.translate(L / 2 - 2.5, deck - (freeboard + 0.6) / 2, 0).rotateY(-boat.angle).translate(boat.x, 0, boat.z));
  // The cabin aft, in its owner's colours.
  const [body, panel] = LIVERIES[boat.livery % LIVERIES.length]!;
  const cabin = placed(3.2, 1.3, beam - 0.15, -L / 2 + 2.2, deck + 0.65, 0, boat);
  tint(cabin, body);
  paint.push(cabin);
  const roof = placed(3.4, 0.08, beam, -L / 2 + 2.2, deck + 1.34, 0, boat);
  tint(roof, panel);
  paint.push(roof);
  // Its chimney, brass-banded.
  tar.push(placed(0.18, 0.8, 0.18, -L / 2 + 3.3, deck + 1.75, 0.5, boat));
  // The hold: sheeted over on top planks when laden, open and empty otherwise.
  if (boat.loaded) {
    sheet.push(placed(L - 8, 0.9, beam - 0.2, 1.2, deck + 0.45, 0, boat));
    sheet.push(placed(L - 8, 0.12, 0.35, 1.2, deck + 0.95, 0, boat));
  } else {
    tar.push(placed(L - 8, 0.05, beam - 0.3, 1.2, deck - 0.6, 0, boat));
  }
  // The cratch at the fore end of the hold.
  const cratch = placed(0.9, 0.9, beam - 0.3, L / 2 - 4.4, deck + 0.45, 0, boat);
  tint(cratch, panel);
  paint.push(cratch);
}

function tint(g: THREE.BufferGeometry, hex: number): void {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}
