import * as THREE from 'three/webgpu';
import { BOUNDARY_HEIGHT, type BoundaryPoint, type BoundaryRun, type BoundaryStyle, type Boundaries } from '../world/boundaries';
import { mulberry32, range } from '../world/random';
import { Chunked } from './chunks';
import { MeshBuilder } from './cityMesh';
import { normalMap, scaleBoxUVs } from './surfaceDetail';

/**
 * The railway's boundary fences and walls, in each of their styles. Solid
 * walls are boxes, stepped where the ground slopes as a builder would lay
 * them; the see-through parts (line wire, railings, pales) are panels cut
 * out by their texture's alpha, so the thousands of bars cost nothing.
 * Split into chunks, shown only near the camera.
 */

type Key = 'brick' | 'coping' | 'stone' | 'concrete' | 'timber' | 'iron' | 'wire' | 'railings' | 'pales' | 'sleepers' | 'corrugated';

/** Between fence posts, m. */
const BAY = 2.75;

interface Segment {
  x: number;
  z: number;
  run: BoundaryRun;
  /** Index of its first point in the run. */
  i: number;
}

export function createBoundaries(b: Boundaries): Chunked {
  const materials = boundaryMaterials();
  const segments: Segment[] = [];
  for (const run of b.runs) {
    for (let i = 0; i < run.points.length - 1; i++) {
      const p = run.points[i]!;
      const q = run.points[i + 1]!;
      segments.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, run, i });
    }
  }
  const chunked = new Chunked(
    'railway:boundaries',
    segments,
    (list) => {
      const builders = new Map<Key, MeshBuilder>();
      const m = (k: Key) => {
        let mb = builders.get(k);
        if (!mb) builders.set(k, (mb = new MeshBuilder()));
        return mb;
      };
      for (const idx of list) {
        const s = segments[idx]!;
        const pts = s.run.points;
        drawSegment(m, s.run.style, pts[s.i]!, pts[s.i + 1]!, s.i === 0, s.i === pts.length - 2, s.i);
      }
      return [...builders].map(([k, mb]) => {
        const mesh = new THREE.Mesh(mb.build(), materials[k]);
        mesh.castShadow = k !== 'wire';
        mesh.receiveShadow = true;
        return mesh;
      });
    },
    200,
    900,
  );
  // The gates: a pair of five-bar timber gates, stood open, between brick piers.
  const gates = new MeshBuilder();
  const piers = new MeshBuilder();
  for (const g of b.gates) {
    const c = Math.cos(g.angle);
    const s = Math.sin(g.angle);
    for (const end of [-1, 1]) {
      const px = g.x + c * end * (g.width / 2 + 0.25);
      const pz = g.z + s * end * (g.width / 2 + 0.25);
      piers.add(scaleBoxUVs(new THREE.BoxGeometry(0.5, 2.3, 0.5), [0.9, 0.9]), place(px, g.y + 1.05, pz, g.angle), 1);
      // The leaf, swung open back against the fence line, hinged at the pier.
      const leaf = gateLeaf(g.width / 2 - 0.1);
      const hx = g.x + c * end * (g.width / 2);
      const hz = g.z + s * end * (g.width / 2);
      const open = g.angle + (end > 0 ? 0 : Math.PI) - end * 1.35;
      gates.add(leaf, place(hx, g.y, hz, open), 1);
    }
  }
  if (b.gates.length) {
    chunked.group.add(new THREE.Mesh(gates.build(), materials.timber), new THREE.Mesh(piers.build(), materials.brick));
  }
  return chunked;
}

/** A gate's leaf, from its hinge at the origin out along +x. */
function gateLeaf(length: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) parts.push(new THREE.BoxGeometry(length, 0.09, 0.05).translate(length / 2, 0.3 + k * 0.24, 0));
  parts.push(new THREE.BoxGeometry(0.1, 1.25, 0.06).translate(0.05, 0.82, 0), new THREE.BoxGeometry(0.1, 1.25, 0.06).translate(length - 0.05, 0.82, 0));
  // The brace, from the foot of the hinge stile up to the head of the other.
  const brace = new THREE.BoxGeometry(Math.hypot(length, 0.96), 0.08, 0.05);
  brace.rotateZ(Math.atan2(0.96, length)).translate(length / 2, 0.78, 0.03);
  parts.push(brace);
  const g = new THREE.BufferGeometry();
  const mb = new MeshBuilder();
  for (const p of parts) mb.add(p, new THREE.Matrix4(), 1);
  g.copy(mb.build());
  return g;
}

/** A transform: at (x, y, z), its local x along `angle` in the ground plane. */
function place(x: number, y: number, z: number, angle: number, tilt = 0): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -angle, tilt, 'YZX'));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
}

/**
 * One length of boundary from p to q. Its posts or piers go at p (and at q
 * too, at the run's far end); bays between them.
 */
function drawSegment(m: (k: Key) => MeshBuilder, style: BoundaryStyle, p: BoundaryPoint, q: BoundaryPoint, first: boolean, last: boolean, index: number): void {
  const dx = q.x - p.x;
  const dz = q.z - p.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const angle = Math.atan2(dz, dx);
  const H = BOUNDARY_HEIGHT[style];
  const lo = Math.min(p.y, q.y);
  const hi = Math.max(p.y, q.y);
  const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
  // A little overlap, so the lengths meet round the bends.
  const L = len + 0.12;
  /** A solid wall the length of the segment: level-topped, its foot sunk to the lower ground. */
  const slab = (k: Key, thick: number, bottom: number, top: number, tile: [number, number], offset = 0) =>
    m(k).add(scaleBoxUVs(new THREE.BoxGeometry(L, top - bottom, thick), tile, false), place(mid.x - Math.sin(angle) * offset, (top + bottom) / 2, mid.z + Math.cos(angle) * offset, angle), 1);
  /** A panel cut out by its texture, the bays along u. */
  const panel = (k: Key, bottom: number, top: number, tileLength: number) => {
    const a: [number, number, number] = [p.x, p.y + bottom, p.z];
    const b: [number, number, number] = [q.x, q.y + bottom, q.z];
    const c: [number, number, number] = [q.x, q.y + top, q.z];
    const d: [number, number, number] = [p.x, p.y + top, p.z];
    const u0 = (index * 5) / tileLength;
    m(k).quad(a, b, c, d, [u0, 0, u0 + len / tileLength, 1], 1);
  };
  /** Posts along it, from p, every `every` m (the far end's only on the last). */
  const posts = (k: Key, size: number, height: number, every: number, sink = 0.3) => {
    const n = Math.max(1, Math.round(len / every));
    for (let j = 0; j <= n; j++) {
      if (j === n && !last) continue;
      const t = j / n;
      const y = p.y + (q.y - p.y) * t;
      const end = (j === 0 && first) || (j === n && last);
      const sz = end ? size * 1.5 : size;
      m(k).add(scaleBoxUVs(new THREE.BoxGeometry(sz, height + sink, sz), [0.5, 1], false), place(p.x + dx * t, y + (height - sink) / 2, p.z + dz * t, angle), 1);
    }
  };
  /** A rail or bar along it at a height above the ground, following the slope. */
  const bar = (k: Key, height: number, w: number, h: number, offset = 0, tile: [number, number] = [1, 1]) => {
    const tilt = Math.atan2(q.y - p.y, len);
    m(k).add(
      scaleBoxUVs(new THREE.BoxGeometry(Math.hypot(len, q.y - p.y) + 0.05, h, w), tile, false),
      place(mid.x - Math.sin(angle) * offset, (p.y + q.y) / 2 + height, mid.z + Math.cos(angle) * offset, angle, tilt),
      1,
    );
  };

  switch (style) {
    case 'brickWall': {
      // Nine-inch brick, piers every length, a blue-brick coping on top.
      slab('brick', 0.23, lo - 0.3, hi + H - 0.1, [2.4, 1.2]);
      slab('coping', 0.33, hi + H - 0.1, hi + H, [1, 1]);
      m('brick').add(scaleBoxUVs(new THREE.BoxGeometry(0.45, H + 0.4, 0.45), [0.9, 1.2], false), place(p.x, p.y + (H - 0.3) / 2 + Math.max(0, hi - p.y), p.z, angle), 1);
      break;
    }
    case 'stoneWall': {
      // Dry-stone, thick at the foot, with its row of cope stones on edge,
      // following the lie of the land.
      const sink = 0.4 + Math.abs(q.y - p.y) * 0.5;
      bar('stone', (H - 0.25 - sink) / 2, 0.55, H - 0.25 + sink, 0, [1.6, 1.0]);
      bar('stone', H - 0.125, 0.4, 0.25, 0, [0.8, 0.3]);
      break;
    }
    case 'postAndWire': {
      // Concrete posts, the line wire strained between them.
      posts('concrete', 0.11, H, BAY);
      panel('wire', 0.12, H - 0.08, BAY);
      break;
    }
    case 'postAndRail': {
      posts('timber', 0.13, H, BAY);
      for (const y of [0.35, 0.75, 1.15]) bar('timber', y, 0.06, 0.12, 0.08);
      break;
    }
    case 'railings': {
      // Spear-topped iron railings on a dwarf wall, with stone-capped piers.
      slab('brick', 0.3, lo - 0.25, hi + 0.35, [2.4, 1.2]);
      slab('coping', 0.36, hi + 0.35, hi + 0.42, [1, 1]);
      const y0 = hi - p.y + 0.42;
      panel('railings', y0, y0 + H - 0.42, 1.2);
      bar('iron', y0 + 0.12, 0.035, 0.035);
      bar('iron', y0 + H - 0.6, 0.035, 0.035);
      if (index % 3 === 0 || first) m('brick').add(scaleBoxUVs(new THREE.BoxGeometry(0.5, H + 0.45, 0.5), [0.9, 1.2], false), place(p.x, p.y + (H + 0.45) / 2 - 0.25, p.z, angle), 1);
      break;
    }
    case 'paling': {
      // Close-boarded pales nailed to two arris rails, on oak posts.
      posts('timber', 0.12, H - 0.05, BAY);
      bar('timber', 0.35, 0.05, 0.08, 0.06);
      bar('timber', H - 0.35, 0.05, 0.08, 0.06);
      panel('pales', 0.03, H, 1.0);
      break;
    }
    case 'sleeperFence': {
      // Worn-out sleepers stood on end, side by side.
      slab('sleepers', 0.14, lo - 0.5, hi + H, [2.0, 2.5]);
      break;
    }
    case 'corrugated': {
      // Galvanised corrugated sheets on timber posts and rails.
      slab('corrugated', 0.03, lo - 0.05, hi + H, [2.4, 2.2]);
      posts('timber', 0.14, H + 0.05, BAY);
      bar('timber', 0.4, 0.06, 0.1, 0.06);
      bar('timber', H - 0.4, 0.06, 0.1, 0.06);
      break;
    }
  }
}

// ---- Materials -----------------------------------------------------------------

function canvas(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void, alpha = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  if (alpha) ctx.clearRect(0, 0, w, h);
  paint(ctx);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function boundaryMaterials(): Record<Key, THREE.Material> {
  const rng = mulberry32(0xb0d);
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...o });
  // English bond, sooty: one tile 2.4 m by 1.2 m.
  const brick = canvas(256, 128, (ctx) => {
    ctx.fillStyle = '#4a2a20';
    ctx.fillRect(0, 0, 256, 128);
    const course = 128 / 16;
    for (let r = 0; r < 16; r++) {
      const header = r % 2 === 1;
      const bw = header ? 256 / 48 : 256 / 24;
      for (let x = header ? -bw / 2 : 0; x < 256; x += bw) {
        const v = range(rng, 0.75, 1.1);
        ctx.fillStyle = `rgb(${Math.round(112 * v)},${Math.round(58 * v)},${Math.round(42 * v)})`;
        ctx.fillRect(x + 0.6, r * course + 0.6, bw - 1.2, course - 1.2);
      }
    }
    // Soot streaks down from the top.
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(20,14,12,${range(rng, 0.05, 0.2)})`;
      ctx.fillRect(rng() * 256, 0, range(rng, 4, 20), range(rng, 20, 128));
    }
  });
  const stone = canvas(256, 160, (ctx) => {
    ctx.fillStyle = '#2b2a26';
    ctx.fillRect(0, 0, 256, 160);
    // Rough courses of flat stones of all sizes, dark gaps between.
    for (let y = 0; y < 160; ) {
      const h = range(rng, 7, 16);
      for (let x = -rng() * 20; x < 256; ) {
        const w = range(rng, 12, 38);
        const v = range(rng, 0.7, 1.15);
        ctx.fillStyle = `rgb(${Math.round(118 * v)},${Math.round(114 * v)},${Math.round(102 * v)})`;
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2 - 1, h / 2 - 1, 0, 0, Math.PI * 2);
        ctx.fill();
        x += w;
      }
      y += h;
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(70,90,40,${range(rng, 0.1, 0.3)})`;
      ctx.fillRect(rng() * 256, rng() * 160, range(rng, 3, 12), range(rng, 2, 6));
    }
  });
  const stoneRelief = normalMap(128, 80, 3, (ctx) => {
    for (let y = 0; y < 80; ) {
      const h = range(rng, 4, 8);
      for (let x = -rng() * 10; x < 128; ) {
        const w = range(rng, 6, 19);
        ctx.fillStyle = `rgb(${Math.round(range(rng, 170, 230))},0,0)`;
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2 - 0.5, h / 2 - 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        x += w;
      }
      y += h;
    }
  });
  // Line wire: seven strands, closer together low down where the sheep push.
  const wire = canvas(64, 128, (ctx) => {
    ctx.strokeStyle = '#2c2b29';
    ctx.lineWidth = 1.6;
    for (const f of [0.05, 0.17, 0.3, 0.44, 0.6, 0.78, 0.97]) {
      const y = 128 - f * 124 - 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(64, y + 0.5);
      ctx.stroke();
    }
  }, true);
  // Spear-headed bars, ten to a 1.2 m tile.
  const railings = canvas(160, 256, (ctx) => {
    ctx.fillStyle = '#141414';
    for (let k = 0; k < 10; k++) {
      const x = 8 + k * 16;
      ctx.fillRect(x - 2, 22, 4, 234);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 5, 16);
      ctx.lineTo(x + 2, 22);
      ctx.lineTo(x - 2, 22);
      ctx.lineTo(x - 5, 16);
      ctx.closePath();
      ctx.fill();
    }
  }, true);
  // Pales: pointed-topped boards, close-set, weathered grey-brown, one metre a tile.
  const pales = canvas(160, 256, (ctx) => {
    for (let k = 0; k < 8; k++) {
      const x = k * 20;
      const v = range(rng, 0.8, 1.1);
      ctx.fillStyle = `rgb(${Math.round(98 * v)},${Math.round(84 * v)},${Math.round(66 * v)})`;
      const top = range(rng, 0, 6);
      ctx.beginPath();
      ctx.moveTo(x + 1, 256);
      ctx.lineTo(x + 1, top + 10);
      ctx.lineTo(x + 10, top);
      ctx.lineTo(x + 19, top + 10);
      ctx.lineTo(x + 19, 256);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(30,22,16,0.25)';
      for (let g = 0; g < 4; g++) ctx.fillRect(x + range(rng, 3, 17), top + 10, 0.8, 246);
    }
  }, true);
  // Sleepers on end: a quarter-metre each, uneven, creosote-black going grey.
  const sleepers = canvas(160, 160, (ctx) => {
    ctx.fillStyle = '#1a140f';
    ctx.fillRect(0, 0, 160, 160);
    for (let k = 0; k < 8; k++) {
      const v = range(rng, 0.6, 1.15);
      ctx.fillStyle = `rgb(${Math.round(70 * v)},${Math.round(58 * v)},${Math.round(46 * v)})`;
      ctx.fillRect(k * 20 + 0.8, 0, 18.4, 160);
      ctx.fillStyle = 'rgba(15,10,6,0.35)';
      for (let g = 0; g < 5; g++) ctx.fillRect(k * 20 + range(rng, 2, 18), 0, 0.7, 160);
      // Old chair-bolt holes.
      ctx.fillStyle = '#100c08';
      for (const y of [range(rng, 20, 40), range(rng, 110, 140)]) ctx.fillRect(k * 20 + 7, y, 5, 5);
    }
  });
  const sleeperRelief = normalMap(80, 80, 2, (ctx) => {
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = 'rgb(60,60,60)';
      ctx.fillRect(k * 10, 0, 0.8, 80);
    }
  });
  // Corrugations every 76 mm, galvanising gone dull and rusting at the laps.
  const corrugated = canvas(128, 128, (ctx) => {
    ctx.fillStyle = '#7d7f7c';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 25; i++) {
      ctx.fillStyle = `rgba(${Math.round(range(rng, 100, 130))},${Math.round(range(rng, 55, 70))},30,${range(rng, 0.2, 0.5)})`;
      ctx.fillRect(rng() * 128, rng() * 128, range(rng, 3, 14), range(rng, 10, 70));
    }
    ctx.fillStyle = 'rgba(110,60,30,0.5)';
    ctx.fillRect(0, 0, 3, 128);
  });
  const ridges = normalMap(128, 16, 4, (ctx) => {
    for (let x = 0; x < 128; x++) {
      const v = 128 + 100 * Math.sin((x / 128) * Math.PI * 2 * 32);
      ctx.fillStyle = `rgb(${Math.round(v)},0,0)`;
      ctx.fillRect(x, 0, 1, 16);
    }
  });
  const timber = canvas(64, 128, (ctx) => {
    ctx.fillStyle = '#3c2e22';
    ctx.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(20,14,10,${range(rng, 0.2, 0.5)})`;
      ctx.fillRect(rng() * 64, 0, 0.8, 128);
    }
  });
  const concrete = canvas(32, 64, (ctx) => {
    ctx.fillStyle = '#8b877d';
    ctx.fillRect(0, 0, 32, 64);
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = `rgba(${rng() < 0.5 ? '60,58,52' : '170,166,156'},${range(rng, 0.1, 0.35)})`;
      ctx.fillRect(rng() * 32, rng() * 64, 1.5, 1.5);
    }
  });
  const cut = { transparent: false, alphaTest: 0.5, side: THREE.DoubleSide };
  return {
    brick: std({ map: brick }),
    coping: std({ color: 0x2f2d33, roughness: 0.6 }),
    stone: std({ map: stone, normalMap: stoneRelief, normalScale: new THREE.Vector2(1, 1) }),
    concrete: std({ map: concrete }),
    timber: std({ map: timber }),
    iron: std({ color: 0x151515, roughness: 0.55, metalness: 0.4 }),
    wire: std({ map: wire, ...cut, roughness: 0.6, metalness: 0.4 }),
    railings: std({ map: railings, ...cut, roughness: 0.55, metalness: 0.4 }),
    pales: std({ map: pales, ...cut }),
    sleepers: std({ map: sleepers, normalMap: sleeperRelief, normalScale: new THREE.Vector2(1, 1) }),
    corrugated: std({ map: corrugated, normalMap: ridges, normalScale: new THREE.Vector2(1, 1), roughness: 0.6, metalness: 0.5 }),
  };
}
