import * as THREE from 'three/webgpu';
import type { Pose } from '../sim';
import { PLATFORM_EDGE, PLATFORM_HEIGHT, PLATFORM_WIDTH, TRACK_SPACING, type Network, type Station } from '../world';
import { MeshBuilder, type V3 } from './cityMesh';

/**
 * The railway's own structures: brick viaducts carrying the raised lines
 * across the streets, and the stations' platforms with their canopies and
 * nameboards, and a large station's overall roof.
 *
 * Viaduct walls are textured in world units along the line, so the arches
 * keep step from one piece of wall to the next. Low walls (the ramps up)
 * are plain brick; where the line is high enough, the arches open beneath it.
 */

const HALF = TRACK_SPACING / 2;
/** From the centre line to the outer face of a viaduct wall, m. */
const DECK_HALF = HALF + 2.3;
const PARAPET = { height: 1, thickness: 0.45 };
/** Below this formation height there's no wall at all, m. */
const MIN_WALL = 0.3;
/** Arches only where the line is at least this high, m. */
const ARCHED_FROM = 5.5;
/** One arch and pier, m: the texture tile's width. */
const ARCH_SPAN = 11;
/** The texture tile's height, m. */
const TILE_HEIGHT = 8;

type Key = 'arched' | 'brick' | 'deck' | 'flags' | 'coping' | 'canopy' | 'paint' | 'glass';

export function createRailwayMesh(network: Network): THREE.Group {
  const builders = new Map<Key, MeshBuilder>();
  const b = (k: Key) => {
    let m = builders.get(k);
    if (!m) builders.set(k, (m = new MeshBuilder()));
    return m;
  };

  // Brick viaducts in the towns; in the country the line's raised on earth, which the terrain makes.
  // Where the line crosses a river in the country: arches over the banks, whatever the embankment, and nothing over the
  // water, where the girders are.
  const r = network.river;
  // (A great bridge's tall approach arches are drawn with it.)
  const bridged = r && (r.great ? [r.c0, r.c1] : [r.w0 - 2, r.w1 + 2]);
  addViaducts(b, network.centreline, (c) => (bridged && c > bridged[0]! && c < bridged[1]!) || network.terrain.embanked(c));
  const group = new THREE.Group();
  group.name = 'railway';
  for (const s of [...network.stations, ...network.branches.flatMap((x) => [...x.stations, x.terminus]), ...(network.crossCountry?.stations ?? [])]) {
    addPlatforms(b, s);
    if ('large' in s && s.large) addTrainShed(b, s);
    for (const board of nameboards(s)) group.add(board);
  }

  const brick = (arched: boolean) => {
    const map = wallTexture(arched);
    return new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  };
  const plain = (color: number, roughness = 0.95) =>
    new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness, side: THREE.DoubleSide });
  const materials: Record<Key, () => THREE.Material> = {
    arched: () => brick(true),
    brick: () => brick(false),
    deck: () => plain(0x3e3a35),
    flags: () => plain(0x87827a),
    coping: () => plain(0xc4bdac),
    canopy: () => plain(0x3a3d42, 0.8),
    paint: () => plain(0x34473a, 0.6),
    // Sooty glazing: pale with the daylight through it, a little of it showing below.
    glass: () => new THREE.MeshStandardMaterial({ color: 0x8e979b, emissive: 0x4a4f50, vertexColors: true, roughness: 0.4, side: THREE.DoubleSide }),
  };
  for (const [key, builder] of builders) {
    if (builder.empty) continue;
    const mesh = new THREE.Mesh(builder.build(), materials[key]());
    mesh.name = `railway:${key}`;
    group.add(mesh);
  }
  return group;
}

const rightOf = (heading: number) => ({ x: -Math.sin(heading), z: Math.cos(heading) });
/** A point `lateral` metres to the right of a pose, at height y. */
const across = (p: Pose, lateral: number, y: number): V3 => {
  const r = rightOf(p.heading);
  return [p.x + r.x * lateral, y, p.z + r.z * lateral];
};

/** A wall along a path, between two heights at each end, textured in metres. */
function wall(m: MeshBuilder, a: Pose, b: Pose, lateral: number, y0: [number, number], y1: [number, number], u: [number, number]): void {
  m.quad(
    across(a, lateral, y0[0]),
    across(b, lateral, y0[1]),
    across(b, lateral, y1[1]),
    across(a, lateral, y1[0]),
    [u[0] / ARCH_SPAN, y0[0] / TILE_HEIGHT, u[1] / ARCH_SPAN, y1[1] / TILE_HEIGHT],
    1,
  );
}

/** A level-ish surface along a path between two lateral offsets, at heights ya, yb. */
function surface(m: MeshBuilder, a: Pose, b: Pose, l0: number, l1: number, ya: number, yb: number): void {
  m.quad(across(a, l0, ya), across(b, l0, yb), across(b, l1, yb), across(a, l1, ya), [0, 0, 1, 1], 1);
}

function addViaducts(b: (k: Key) => MeshBuilder, line: Network['centreline'], embanked: (c: number) => boolean): void {
  for (let i = 0; i < line.length - 1; i++) {
    const p = line[i]!;
    const q = line[i + 1]!;
    if (Math.max(p.y, q.y) <= MIN_WALL) continue;
    if (embanked((p.chainage + q.chainage) / 2)) continue;
    const arched = Math.min(p.y, q.y) >= ARCHED_FROM;
    const u: [number, number] = [p.chainage, q.chainage];
    const top: [number, number] = [p.y + PARAPET.height, q.y + PARAPET.height];
    for (const side of [-1, 1]) {
      const outer = side * DECK_HALF;
      const inner = side * (DECK_HALF - PARAPET.thickness);
      wall(b(arched ? 'arched' : 'brick'), p, q, outer, [0, 0], top, u);
      wall(b('brick'), p, q, inner, [p.y, q.y], top, u);
      surface(b('coping'), p, q, outer, inner, top[0], top[1]);
    }
    surface(b('deck'), p, q, -DECK_HALF + PARAPET.thickness, DECK_HALF - PARAPET.thickness, p.y + 0.01, q.y + 0.01);
  }
}

function addPlatforms(b: (k: Key) => MeshBuilder, station: Station): void {
  const path = station.path;
  const y = station.height;
  const top = y + PLATFORM_HEIGHT;
  const arched = y >= ARCHED_FROM;
  for (const side of [-1, 1]) {
    const edge = side * (HALF + PLATFORM_EDGE);
    const back = side * (HALF + PLATFORM_EDGE + PLATFORM_WIDTH);
    const coping = side * (HALF + PLATFORM_EDGE + 0.4);
    for (let i = 0; i < path.length - 1; i++) {
      const p = path[i]!;
      const q = path[i + 1]!;
      const u: [number, number] = [i * 5, (i + 1) * 5];
      surface(b('coping'), p, q, edge, coping, top, top);
      const inside = back - side * PARAPET.thickness;
      const fence = top + PARAPET.height;
      surface(b('flags'), p, q, coping, inside, top, top);
      wall(b('brick'), p, q, edge, [y, y], [top, top], u);
      // The back wall, rising to a parapet along the platform.
      wall(b(arched ? 'arched' : 'brick'), p, q, back, [0, 0], [fence, fence], u);
      wall(b('brick'), p, q, inside, [top, top], [fence, fence], u);
      surface(b('coping'), p, q, inside, back, fence, fence);
    }
    // Ends of the platform.
    for (const p of [path[0]!, path[path.length - 1]!]) {
      b('brick').quad(across(p, edge, 0), across(p, back, 0), across(p, back, top), across(p, edge, top), [0, 0, PLATFORM_WIDTH / ARCH_SPAN, top / TILE_HEIGHT], 1);
    }
    if (station.large) continue;
    // A canopy over the middle of the platform, on columns.
    const first = Math.floor(path.length * 0.25);
    const last = Math.ceil(path.length * 0.75);
    const roof = top + 3.4;
    const near = side * (HALF + PLATFORM_EDGE + 0.6);
    const far = side * (HALF + PLATFORM_EDGE + PLATFORM_WIDTH - 0.2);
    for (let i = first; i < last && i < path.length - 1; i++) {
      const p = path[i]!;
      const q = path[i + 1]!;
      surface(b('canopy'), p, q, near, far, roof, roof);
      // Valance along the front.
      b('paint').quad(across(p, near, roof - 0.5), across(q, near, roof - 0.5), across(q, near, roof), across(p, near, roof), [0, 0, 1, 1], 1);
      if (i % 2 === 0) {
        const c = across(p, side * (HALF + PLATFORM_EDGE + PLATFORM_WIDTH / 2 + 0.4), top);
        const post = new THREE.BoxGeometry(0.2, roof - top, 0.2);
        b('paint').add(post, new THREE.Matrix4().makeTranslation(c[0], top + (roof - top) / 2, c[2]), 1);
        post.dispose();
      }
    }
  }
}

/**
 * A large station's overall roof: an iron and glass arch over both lines and
 * both platforms, springing from brick side walls along the platforms' backs,
 * an iron rib every 10 m, the crown slated, and arched ends open
 * below a glazed screen.
 */
function addTrainShed(b: (k: Key) => MeshBuilder, station: Station): void {
  const path = station.path;
  const top = station.height + PLATFORM_HEIGHT;
  const W = HALF + PLATFORM_EDGE + PLATFORM_WIDTH;
  const spring = top + SHED.spring;
  const N = 14;
  const arc = Array.from({ length: N + 1 }, (_, k) => {
    const l = W * ((2 * k) / N - 1);
    return { l, y: spring + SHED.rise * Math.sqrt(Math.max(0, 1 - (l / W) ** 2)) };
  });
  const quad = (m: MeshBuilder, p: Pose, q: Pose, l0: number, y0: number, l1: number, y1: number) =>
    m.quad(across(p, l0, y0), across(q, l0, y0), across(q, l1, y1), across(p, l1, y1), [0, 0, 1, 1], 1);
  for (let i = 0; i < path.length - 1; i++) {
    const p = path[i]!;
    const q = path[i + 1]!;
    const u: [number, number] = [i * 5, (i + 1) * 5];
    // The side walls, up from the parapets to the springing.
    for (const side of [-1, 1]) wall(b('brick'), p, q, side * W, [top + PARAPET.height, top + PARAPET.height], [spring, spring], u);
    for (let k = 0; k < N; k++) {
      const a = arc[k]!;
      const c = arc[k + 1]!;
      // Glazed, but slated at the haunches and along the crown, where the smoke vent is.
      const crown = k === N / 2 - 1 || k === N / 2;
      const haunch = k === 0 || k === N - 1;
      quad(b(crown || haunch ? 'canopy' : 'glass'), p, q, a.l, a.y, c.l, c.y);
    }
  }
  // Ribs every 10 m, and at the ends: an arched iron girder, the glazed screen above the open end.
  path.forEach((p, i) => {
    const end = i === 0 || i === path.length - 1;
    if (i % 2 !== 0 && !end) return;
    const ahead = path[Math.min(i + 1, path.length - 1)]!;
    const back = path[Math.max(i - 1, 0)]!;
    const f = { x: ahead.x - back.x, z: ahead.z - back.z };
    const len = Math.hypot(f.x, f.z) || 1;
    const shift = (d: number): Pose => ({ ...p, x: p.x + (f.x / len) * d, z: p.z + (f.z / len) * d });
    const [a0, a1] = [shift(-0.15), shift(0.15)];
    for (let k = 0; k < N; k++) {
      const a = arc[k]!;
      const c = arc[k + 1]!;
      quad(b('paint'), a0, a1, a.l, a.y - 0.05, c.l, c.y - 0.05);
      // The rib's depth below the glazing.
      b('paint').quad(across(p, a.l, a.y - 0.05), across(p, c.l, c.y - 0.05), across(p, c.l, c.y - (end ? 1.6 : 0.7)), across(p, a.l, a.y - (end ? 1.6 : 0.7)), [0, 0, 1, 1], 1);
      if (end) b('glass').quad(across(p, a.l, a.y - 1.6), across(p, c.l, c.y - 1.6), across(p, c.l, spring), across(p, a.l, spring), [0, 0, 1, 1], 1);
    }
  });
}

/** The overall roof's springing above the platforms, and the arch's rise above that, m. */
const SHED = { spring: 6, rise: 7.5 };

/** Nameboards on posts, one on each platform, facing the line. */
function nameboards(station: Station): THREE.Object3D[] {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f0eadb';
  ctx.fillRect(0, 0, 512, 80);
  ctx.strokeStyle = '#1c1c1c';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 74);
  ctx.fillStyle = '#1c1c1c';
  ctx.font = 'bold 40px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(station.name.toUpperCase(), 256, 42, 480);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8, side: THREE.DoubleSide });
  const post = new THREE.MeshStandardMaterial({ color: 0x34473a, roughness: 0.6 });

  const mid = station.path[Math.floor(station.path.length / 2)]!;
  const top = station.height + PLATFORM_HEIGHT;
  return [-1, 1].map((side) => {
    const g = new THREE.Group();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.66), face);
    board.position.y = 2.3;
    g.add(board);
    for (const x of [-1.9, 1.9]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.12), post);
      p.position.set(x, 1.3, 0);
      g.add(p);
    }
    const at = across(mid, side * (HALF + PLATFORM_EDGE + 1.6), top);
    g.position.set(...at);
    // The board's face (+z) turns towards the track: to the left of the line for the Up side.
    g.rotation.y = -mid.heading + (side === 1 ? Math.PI : 0);
    return g;
  });
}

/** Brick, with an arch and its piers if `arched`: one tile is ARCH_SPAN by TILE_HEIGHT metres. */
function wallTexture(arched: boolean): THREE.CanvasTexture {
  const ppm = 24; // pixels per metre
  const w = ARCH_SPAN * ppm;
  const h = TILE_HEIGHT * ppm;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#6a3c2c';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#55301f';
  ctx.lineWidth = 1;
  for (let y = 0, row = 0; y < h; y += 3, row++) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    for (let x = (row % 2) * 3; x < w; x += 6) {
      ctx.moveTo(x + 0.5, y);
      ctx.lineTo(x + 0.5, y + 3);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.6 ? '0,0,0' : '255,235,210'},${Math.random() * 0.1})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 8, 1 + Math.random() * 3);
  }
  // Soot streaks running down from the deck.
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`;
    ctx.fillRect(Math.random() * w, 0, 2 + Math.random() * 6, h * (0.2 + Math.random() * 0.5));
  }
  if (arched) {
    // A segmental arch between 3 m piers: springing at 2.6 m, crown at 5.2 m.
    const left = 1.5;
    const right = ARCH_SPAN - 1.5;
    const springing = 2.6;
    const crown = 5.2;
    const halfChord = (right - left) / 2;
    const rise = crown - springing;
    const radius = (halfChord ** 2 + rise ** 2) / (2 * rise);
    const cx = (left + right) / 2;
    const cy = crown - radius;
    // Canvas y runs down; the tile's v (height) runs up.
    const Y = (m: number) => h - m * ppm;
    const half = Math.asin(halfChord / radius);
    const opening = (grow: number) => {
      ctx.beginPath();
      ctx.moveTo((left - grow) * ppm, Y(0));
      ctx.lineTo((left - grow) * ppm, Y(springing));
      ctx.arc(cx * ppm, Y(cy), (radius + grow) * ppm, -Math.PI / 2 - half, -Math.PI / 2 + half);
      ctx.lineTo((right + grow) * ppm, Y(0));
      ctx.closePath();
    };
    // The ring of voussoirs, then the dark space under the arch.
    opening(0.45);
    ctx.fillStyle = '#5a3022';
    ctx.fill();
    opening(0);
    ctx.fillStyle = '#17130f';
    ctx.fill();
    // A string course where the deck begins.
    ctx.fillStyle = '#4b2a1e';
    ctx.fillRect(0, Y(6.2), w, 0.25 * ppm);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
