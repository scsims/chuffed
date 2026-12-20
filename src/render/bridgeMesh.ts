import * as THREE from 'three/webgpu';
import { OPENING, type Bridge } from '../world';
import { createLamps, type Lamp } from './lighting';

/**
 * Road bridges, each drawn in its own frame (x along the road, z across,
 * y up) as side-view outlines extruded across:
 *
 * - over the canal, a hump-backed stone bridge on one elliptical arch with
 *   the towpath under it, its parapets following the hump;
 * - over the river, a long stone bridge of segmental arches on piers in
 *   the water, the road ramped up to it on embanked approaches;
 * - or a wrought-iron bridge: the same approaches, cast-iron piers in the
 *   river, and a lattice girder each side of the roadway;
 * - and either of those, on the ships' way to the docks, with a swing span
 *   on a round pier amid it.
 *
 * Gas lamps along the parapets, lit at dusk.
 */

const STONE = new THREE.MeshStandardMaterial({ color: 0x5e5446, roughness: 0.92 });
const ROAD = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.9 });
const TIMBER = new THREE.MeshStandardMaterial({ color: 0x4a3b2a, roughness: 0.95 });
const IRON = new THREE.MeshStandardMaterial({ color: 0x23282a, roughness: 0.6, metalness: 0.45 });

/** The top of the roadway at x along a bridge. */
function deckProfile(b: Bridge): (x: number) => number {
  const L = b.length / 2;
  if (b.kind === 'humpback') {
    const crown = 3.1;
    return (x) => 0.12 + (crown - 0.12) * 0.5 * (1 + Math.cos((Math.PI * Math.min(L, Math.abs(x))) / L));
  }
  // Ramped up from the banks, nearly level over the water with a little camber.
  const flat = b.span / 2;
  const deck = 5.2;
  return (x) => {
    const a = Math.abs(x);
    if (a <= flat) return deck + 0.4 * (1 - (a / flat) ** 2);
    const t = Math.min(1, (a - flat) / (L - flat));
    return deck + (0.12 - deck) * (t * t * (3 - 2 * t));
  };
}

/** An outline in the bridge's side view, extruded `width` across and centred on z. */
function extrude(points: Array<[number, number]>, width: number, z = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, z - width / 2);
  return g;
}

/** Sample the top of the deck from one end to the other, at `y` above it. */
function along(b: Bridge, top: (x: number) => number, y: number, from = -b.length / 2, to = b.length / 2): Array<[number, number]> {
  const n = Math.max(8, Math.ceil((to - from) / 1.5));
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / n;
    return [x, top(x) + y] as [number, number];
  });
}

/** Arches as openings: [centre, half span, springing, rise]. */
type Arch = [number, number, number, number];

function arches(b: Bridge, top: (x: number) => number): Arch[] {
  // Over a canal in its cutting: springing from the towpaths, the arch high enough to walk a horse under.
  if (b.kind === 'humpback') {
    const springing = Math.min(0, b.waterLevel + 0.6);
    return [[0, b.span / 2, springing, 2.3 - springing]];
  }
  if (b.kind === 'girder') return [];
  if (b.opens) {
    // One broad arch either side of the opening span.
    const from = OPENING.half + OPENING.pier;
    const half = (b.span / 2 - from) / 2;
    const springing = b.waterLevel + 0.6;
    const c = from + half;
    const rise = Math.min(half * 0.7, Math.min(top(from), top(b.span / 2)) - 1.4 - springing);
    return [[-c, half, springing, rise], [c, half, springing, rise]];
  }
  const n = 5;
  const pier = 3.5;
  const half = (b.span - (n - 1) * pier) / n / 2;
  const springing = b.waterLevel + 0.6;
  return Array.from({ length: n }, (_, i) => {
    const c = -b.span / 2 + half + i * (2 * half + pier);
    const lowest = Math.min(top(c - half), top(c), top(c + half));
    return [c, half, springing, Math.max(1.5, Math.min(half * 0.7, lowest - 1.4 - springing))] as Arch;
  });
}

/** The bridge's body in side view: the deck's top, down to its foot, with the arches cut up from below. */
function body(b: Bridge, top: (x: number) => number, from: number, to: number, foot: number, cut: Arch[]): Array<[number, number]> {
  const pts: Array<[number, number]> = along(b, top, 0, from, to);
  pts.push([to, foot]);
  for (const [c, half, spring, rise] of [...cut].sort((p, q) => q[0] - p[0])) {
    pts.push([c + half, foot], [c + half, spring]);
    for (let k = 1; k < 16; k++) {
      const t = (k / 16) * Math.PI;
      pts.push([c + half * Math.cos(t), spring + rise * Math.sin(t)]);
    }
    pts.push([c - half, spring], [c - half, foot]);
  }
  pts.push([from, foot]);
  return pts;
}

function parapets(b: Bridge, top: (x: number) => number, from: number, to: number, height: number, thick: number): THREE.BufferGeometry[] {
  const line = along(b, top, 0, from, to);
  const outline: Array<[number, number]> = [...line.map(([x, y]) => [x, y + height] as [number, number]), ...[...line].reverse()];
  return [-1, 1].map((side) => extrude(outline, thick, side * (b.width / 2 + thick / 2)));
}

/** A wrought-iron lattice girder along one side from `x0` to `x1`, `height` over the deck: chords, posts and diagonals. */
function girder(b: Bridge, top: (x: number) => number, side: number, x0: number, x1: number, height: (x: number) => number = () => 3): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const z = side * (b.width / 2 + 0.3);
  const bar = (ax: number, ay: number, bx: number, by: number, t: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    const g = new THREE.BoxGeometry(len, t, t);
    g.rotateZ(Math.atan2(by - ay, bx - ax));
    g.translate((ax + bx) / 2, (ay + by) / 2, z);
    out.push(g);
  };
  const step = 3;
  for (let x = x0; x < x1 - 0.1; x += step) {
    const xa = x;
    const xb = Math.min(x1, x + step);
    bar(xa, top(xa) - 0.2, xb, top(xb) - 0.2, 0.35); // bottom chord
    bar(xa, top(xa) + height(xa), xb, top(xb) + height(xb), 0.35); // top chord
    bar(xa, top(xa) - 0.2, xa, top(xa) + height(xa), 0.18);
    bar(xa, top(xa) - 0.2, xb, top(xb) + height(xb), 0.1);
    bar(xa, top(xa) + height(xa), xb, top(xb) - 0.2, 0.1);
  }
  bar(x1, top(x1) - 0.2, x1, top(x1) + height(x1), 0.25);
  return out;
}

/** The deck between two places, as an iron slab. */
function slab(b: Bridge, top: (x: number) => number, from: number, to: number): THREE.BufferGeometry {
  const line = along(b, top, 0, from, to);
  return extrude([...line, ...[...line].reverse().map(([x, y]) => [x, y - 0.8] as [number, number])], b.width + 0.6);
}

/** The roadway between two places: a strip of setts on the deck. */
function roadwayOf(b: Bridge, top: (x: number) => number, from: number, to: number): THREE.BufferGeometry {
  const road = along(b, top, 0.03, from, to);
  return extrude([...road, ...[...road].reverse().map(([x, y]) => [x, y - 0.05] as [number, number])], b.width);
}

/** A pair of cast-iron columns in the river, and the crosshead on them. */
function columns(b: Bridge, top: (x: number) => number, x: number): THREE.BufferGeometry[] {
  const h = top(x) - 0.8 - (b.waterLevel - 1);
  return [
    ...[-b.width / 2, b.width / 2].map((z) => new THREE.CylinderGeometry(0.7, 0.9, h, 14).translate(x, b.waterLevel - 1 + h / 2, z)),
    new THREE.BoxGeometry(1.2, 0.8, b.width).translate(x, top(x) - 1.2, 0),
  ];
}

/**
 * The opening span (to be turned) and what it stands on: two arms balanced on a drum on the pivot pier,
 * their girders deepest over it; the timber jetty up and down stream that
 * the span lies over when it's open, to keep ships off it; and the
 * bridgeman's cabin, out of its way on the jetty's end.
 */
function openingSpan(b: Bridge, top: (x: number) => number): { stone: THREE.BufferGeometry[]; drum: THREE.BufferGeometry[]; span: THREE.BufferGeometry[]; timber: THREE.BufferGeometry[] } {
  const { half, jetty } = OPENING;
  const end = half - 0.15;
  const under = top(0) - 0.8;
  const foot = b.waterLevel - 2;
  const span = [slab(b, top, -end, end)];
  for (const side of [-1, 1]) span.push(...girder(b, top, side, -end, end, (x) => 2 + 4.2 * (1 - Math.abs(x) / end)));
  // Portals over the road at the pivot.
  for (const x of [-2, 2]) span.push(new THREE.BoxGeometry(0.35, 0.5, b.width + 0.9).translate(x, top(0) + 5.7, 0));
  const drum: THREE.BufferGeometry[] = [];
  drum.push(new THREE.CylinderGeometry(4.2, 4.2, 1.2, 32).translate(0, under - 0.6, 0));
  const pier = under - 1.2;
  const stone = [new THREE.CylinderGeometry(4.8, 5.2, pier - foot, 32).translate(0, (pier + foot) / 2, 0)];
  const timber: THREE.BufferGeometry[] = [];
  const reach = half + 3;
  const deck = b.waterLevel + 2.4;
  for (const x of [-jetty + 0.2, jetty - 0.2]) {
    for (let z = -reach; z <= reach; z += 3.1) timber.push(new THREE.CylinderGeometry(0.18, 0.2, deck - foot, 8).translate(x, (deck + foot) / 2, z));
    for (const y of [b.waterLevel + 0.5, b.waterLevel + 1.4, deck - 0.2]) timber.push(new THREE.BoxGeometry(0.3, 0.3, 2 * reach + 0.6).translate(x, y, 0));
  }
  for (const side of [-1, 1]) {
    // Decked from the pier to its end, and closed there.
    timber.push(new THREE.BoxGeometry(2 * jetty - 0.4, 0.15, reach - 5).translate(0, deck, side * (reach + 5) / 2));
    timber.push(new THREE.BoxGeometry(2 * jetty - 0.4, 1.6, 0.3).translate(0, deck - 0.9, side * reach));
  }
  timber.push(new THREE.BoxGeometry(2.6, 2.6, 2.4).translate(0, deck + 1.35, reach - 1.5), new THREE.BoxGeometry(3, 0.2, 2.8).translate(0, deck + 2.75, reach - 1.5));
  return { stone, drum, span, timber };
}

/** The bridges; and the spans of those that open, in order, each about its pivot. */
export function createBridges(bridges: readonly Bridge[]): { group: THREE.Group; spans: Array<{ bridge: Bridge; span: THREE.Group }> } {
  const spans: Array<{ bridge: Bridge; span: THREE.Group }> = [];
  const group = new THREE.Group();
  group.name = 'bridges';
  const lamps: Lamp[] = [];
  for (const b of bridges) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    g.rotation.y = -b.angle;
    const top = deckProfile(b);
    const L = b.length / 2;
    const foot = b.kind === 'humpback' ? Math.min(-0.3, b.waterLevel - 1) : b.waterLevel - 2;
    const stone: THREE.BufferGeometry[] = [];
    const iron: THREE.BufferGeometry[] = [];
    const timber: THREE.BufferGeometry[] = [];
    if (b.opens) {
      const o = openingSpan(b, top);
      stone.push(...o.stone);
      iron.push(...o.drum);
      const span = new THREE.Group();
      span.name = 'opening span';
      span.position.copy(g.position);
      span.rotation.y = -b.angle;
      for (const geometry of o.span) span.add(new THREE.Mesh(geometry, IRON));
      span.add(new THREE.Mesh(roadwayOf(b, top, -OPENING.half + 0.15, OPENING.half - 0.15), ROAD));
      spans.push({ bridge: b, span });
      timber.push(...o.timber);
    }
    /** The stretches of it that don't open. */
    const fixed = (end: number): Array<[number, number]> => (b.opens ? [[-end, -OPENING.half], [OPENING.half, end]] : [[-end, end]]);
    if (b.kind === 'girder') {
      // Embanked approaches in stone on the land, iron over the water.
      stone.push(extrude(body(b, top, -L, -b.span / 2 - 4, foot, []), b.width + 1));
      stone.push(extrude(body(b, top, b.span / 2 + 4, L, foot, []), b.width + 1));
      stone.push(...parapets(b, top, -L, -b.span / 2 - 4, 1.1, 0.5), ...parapets(b, top, b.span / 2 + 4, L, 1.1, 0.5));
      // The deck slab, and the piers: pairs of cast-iron columns in the river.
      for (const [from, to] of fixed(b.span / 2 + 4)) {
        iron.push(slab(b, top, from, to));
        for (const side of [-1, 1]) iron.push(...girder(b, top, side, from, to));
      }
      const rest = OPENING.half + 1;
      for (const x of b.opens ? [-rest, rest] : [-b.span / 4, 0, b.span / 4]) iron.push(...columns(b, top, x));
    } else {
      const cut = arches(b, top);
      for (const [from, to] of fixed(L)) {
        stone.push(extrude(body(b, top, from, to, foot, cut.filter(([c]) => c > from && c < to)), b.width + 0.8));
        stone.push(...parapets(b, top, from, to, b.kind === 'humpback' ? 1.0 : 1.15, 0.45));
      }
      // Cutwaters on the piers, pointed upstream and down.
      if (b.kind === 'stoneArches') {
        const rest = OPENING.half + OPENING.pier / 2;
        const piers = b.opens ? [-rest, rest] : cut.slice(1).map((a, i) => (cut[i]![0] + cut[i]![1] + a[0] - a[1]) / 2);
        for (const x of piers) {
          for (const side of [-1, 1]) {
            const water = new THREE.ConeGeometry(1.75, 2.4, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1).rotateX((side * Math.PI) / 2);
            water.translate(x, b.waterLevel + 1.2, side * (b.width / 2 + 1.6));
            stone.push(water.toNonIndexed());
          }
        }
      }
    }
    // The roadway: a strip of setts on the deck.
    const merge = (list: THREE.BufferGeometry[], m: THREE.Material) => {
      for (const geometry of list) g.add(new THREE.Mesh(geometry, m));
    };
    merge(stone, STONE);
    merge(iron, IRON);
    merge(timber, TIMBER);
    for (const [from, to] of fixed(L)) g.add(new THREE.Mesh(roadwayOf(b, top, from, to), ROAD));
    group.add(g);
    // Lamps on the parapets.
    const spacing = b.kind === 'humpback' ? b.length - 6 : 22;
    // (None on a span that opens.)
    const posts: number[] = [];
    for (let x = -L + 3; x <= L - 3 + 0.01; x += spacing) if (!b.opens || Math.abs(x) > OPENING.half) posts.push(x);
    for (const x of posts) {
      for (const side of [-1, 1]) {
        const lx = b.x + x * Math.cos(b.angle) - side * (b.width / 2 + 0.25) * Math.sin(b.angle);
        const lz = b.z + x * Math.sin(b.angle) + side * (b.width / 2 + 0.25) * Math.cos(b.angle);
        lamps.push({ x: lx, y: top(x) + 3.6, z: lz, ground: top(x), pool: 4 });
      }
    }
    // Posts for the lamps.
    for (const x of posts) {
      for (const side of [-1, 1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.4, 6).translate(x, top(x) + 1.7, side * (b.width / 2 + 0.25)), IRON));
    }
  }
  group.add(createLamps(lamps));
  return { group, spans };
}
