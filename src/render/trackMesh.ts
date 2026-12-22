import type { Pieces } from '../world/pieces';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, float, mix, normalWorld, positionWorld, smoothstep } from 'three/tsl';
import { smoothNoise } from './noise';
import { poseAlong, STANDARD_GAUGE, type Pose, type SmallYard, type Track } from '../sim';
import { createBallastMaterial, createSleeperMaterial, createYardGround, onYardGround } from './ground';
import { mulberry32, range } from '../world/random';
import { Chunked } from './chunks';
import { QUALITY } from './quality';

/** Heights above the formation (track pose y = 0), metres. */
export const BALLAST_TOP = 0.15;
export const SLEEPER_TOP = 0.18;
export const RAIL_TOP = 0.32;

const RAIL_HEAD_WIDTH = 0.07;
const SLEEPER = { length: 2.6, width: 0.25, depth: 0.13, spacing: 0.8 };
const SAMPLE_STEP = QUALITY.railStep; // m between samples along curves

/**
 * The ballast's cross-section, from right to left: a level top a little
 * below the sleepers' tops, shoulders falling to the cess. Each point has a
 * stain: rust below the rails, oil and ash dropped in the four-foot.
 */
const RUST: [number, number, number] = [0.92, 0.8, 0.7];
const OILY: [number, number, number] = [0.5, 0.48, 0.46];
const CLEAN: [number, number, number] = [1.06, 1.05, 1.03];
const CESS: [number, number, number] = [0.8, 0.76, 0.7];
const BALLAST_PROFILE: Array<{ at: number; h: number; tint: [number, number, number] }> = [
  { at: 2.05, h: -0.01, tint: CESS },
  { at: 1.5, h: BALLAST_TOP, tint: CLEAN },
  { at: 0.95, h: BALLAST_TOP, tint: [0.97, 0.94, 0.9] },
  { at: 0.72, h: BALLAST_TOP, tint: RUST },
  { at: 0.45, h: BALLAST_TOP, tint: OILY },
  { at: 0, h: BALLAST_TOP, tint: [0.4, 0.38, 0.37] },
  { at: -0.45, h: BALLAST_TOP, tint: OILY },
  { at: -0.72, h: BALLAST_TOP, tint: RUST },
  { at: -0.95, h: BALLAST_TOP, tint: [0.97, 0.94, 0.9] },
  { at: -1.5, h: BALLAST_TOP, tint: CLEAN },
  { at: -2.05, h: -0.01, tint: CESS },
];

/**
 * The rails' finish. The crown is polished bright by the wheels, with faint
 * streaks along it where they slip; the rest is rust, brown in places and
 * orange in others, the head's shoulders a darker, greasier steel.
 */
function railFinish() {
  const p = positionWorld;
  const head = new THREE.MeshStandardNodeMaterial({ metalness: 0.92 });
  const streak = smoothNoise(p.xz, 2.9, 0).mul(0.5).add(0.5);
  head.colorNode = mix(color(0x8f8a82), color(0xc4c0b8), streak);
  head.roughnessNode = mix(float(0.32), float(0.16), streak);
  const sides = new THREE.MeshStandardNodeMaterial({ metalness: 0.2 });
  const patch = smoothNoise(p.xz.add(p.y), 1.1, 1).mul(0.5).add(0.5);
  const fine = smoothNoise(p.xz.add(p.y), 0.14, 2).mul(0.5).add(0.5);
  const rust = mix(color(0x4a3226), color(0x7e4a2a), smoothstep(0.35, 0.75, patch)).mul(fine.mul(0.3).add(0.85));
  // The shoulders of the head face mostly up: worn steel, not rust.
  const shoulder = smoothstep(0.35, 0.8, normalWorld.y);
  sides.colorNode = mix(rust, color(0x3c3834), shoulder);
  sides.roughnessNode = mix(float(0.9), float(0.5), shoulder);
  sides.metalnessNode = mix(float(0.15), float(0.6), shoulder);
  return { head, sides };
}

/** Unit vector to the right of a heading, in the ground plane. */
const rightOf = (heading: number) => ({ x: -Math.sin(heading), z: Math.cos(heading) });

/** Rails are drawn in blocks this size, m, each segment in the block its middle falls in. */
const RAIL_BLOCK = 200;

/**
 * A path cut into runs of at most RAIL_BLOCK metres, each sharing its end
 * with the next; a straight (sampled at its ends only) gets points between.
 */
function cut(path: Pose[]): Pose[][] {
  let poses = path;
  if (path.length === 2) {
    const [a, b] = path as [Pose, Pose];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / RAIL_BLOCK);
    if (n > 1) poses = Array.from({ length: n + 1 }, (_, i) => ({ ...a, x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n }));
  }
  const runs: Pose[][] = [];
  let run: Pose[] = [poses[0]!];
  let length = 0;
  for (let i = 1; i < poses.length; i++) {
    const p = poses[i]!;
    const q = poses[i - 1]!;
    length += Math.hypot(p.x - q.x, p.z - q.z);
    run.push(p);
    if (length >= RAIL_BLOCK - 1e-6 && i < poses.length - 1) {
      runs.push(run);
      run = [p];
      length = 0;
    }
  }
  runs.push(run);
  return runs;
}

function samplePath(track: Track, segId: number): Pose[] {
  const seg = track.segment(segId);
  const straight = seg.geometry.shape.kind === 'straight';
  const n = straight ? 1 : Math.max(2, Math.ceil(seg.length / SAMPLE_STEP));
  return Array.from({ length: n + 1 }, (_, i) => poseAlong(seg.geometry, (seg.length * i) / n));
}

type Out = { pos: number[]; nrm: number[]; idx: number[] };

/**
 * Adds a flat ribbon following the path: lateral offsets a → b at height h,
 * or a vertical wall when `vertical` is set (from h0 up to h).
 */
function addStrip(out: Out, path: Pose[], a: number, b: number, h0: number, h1: number, normal: 'up' | 'left' | 'right') {
  const base = out.pos.length / 3;
  for (const p of path) {
    const r = rightOf(p.heading);
    const y0 = p.y + h0;
    const y1 = p.y + h1;
    // Vertex pair: for 'up', across the track; for walls, bottom and top.
    if (normal === 'up') {
      out.pos.push(p.x + r.x * a, y1, p.z + r.z * a, p.x + r.x * b, y1, p.z + r.z * b);
      out.nrm.push(0, 1, 0, 0, 1, 0);
    } else {
      const sgn = normal === 'right' ? 1 : -1;
      out.pos.push(p.x + r.x * a, y0, p.z + r.z * a, p.x + r.x * a, y1, p.z + r.z * a);
      out.nrm.push(r.x * sgn, 0, r.z * sgn, r.x * sgn, 0, r.z * sgn);
    }
  }
  for (let i = 0; i < path.length - 1; i++) {
    const v = base + i * 2;
    // Wind so the face points along its normal, whichever side it is on.
    const flip = normal !== 'left';
    if (flip) out.idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    else out.idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  }
}

/**
 * British bullhead rail, 95 lb/yd, in cross-section from the sleeper's top:
 * the foot, a slender web and the head with its rounded crown, half-widths
 * and heights in metres. The whole outline runs anticlockwise seen in the
 * direction of travel (u to the right, v up), from the foot's right edge.
 */
const BULLHEAD: Array<[number, number]> = (() => {
  const h = RAIL_TOP - SLEEPER_TOP;
  // Plain, just its top and sides.
  if (!QUALITY.trueRails) return [[0.032, 0], [0.032, h], [-0.032, h], [-0.032, 0]];
  const right: Array<[number, number]> = [
    [0.034, 0.0],
    [0.034, 0.022],
    [0.01, 0.044],
    [0.01, 0.083],
    [0.03, 0.096],
    [0.035, 0.104],
    [0.035, h - 0.012],
    [0.022, h - 0.0008],
    [0.008, h],
  ];
  return [...right, ...[...right].reverse().map(([u, v]) => [-u, v] as [number, number])];
})();
/** Edges of the outline on the crown, polished bright by the wheels. */
const isCrown = (a: [number, number], b: [number, number]) => Math.min(a[1], b[1]) > RAIL_TOP - SLEEPER_TOP - 0.006;

/** Sweep the rail's outline along a path, centred `c` to the right of it: the crown, or the rest. */
function addRail(out: Out, path: Pose[], c: number, part: 'head' | 'sides'): void {
  for (let k = 0; k < BULLHEAD.length - 1; k++) {
    const a = BULLHEAD[k]!;
    const b = BULLHEAD[k + 1]!;
    if (isCrown(a, b) !== (part === 'head')) continue;
    // Outward normal of an anticlockwise edge (du, dv) is (dv, −du).
    const du = b[0] - a[0];
    const dv = b[1] - a[1];
    const len = Math.hypot(du, dv);
    const nu = dv / len;
    const nv = -du / len;
    const base = out.pos.length / 3;
    for (const p of path) {
      const r = rightOf(p.heading);
      for (const [u, v] of [a, b]) out.pos.push(p.x + r.x * (c + u), p.y + SLEEPER_TOP + v, p.z + r.z * (c + u));
      out.nrm.push(r.x * nu, nv, r.z * nu, r.x * nu, nv, r.z * nu);
    }
    // Wind each quad to face along its normal: check the first one's triangle.
    const P = (k: number) => new THREE.Vector3(out.pos[k * 3]!, out.pos[k * 3 + 1]!, out.pos[k * 3 + 2]!);
    const a0 = P(base);
    const tri = P(base + 2).sub(a0).cross(P(base + 1).sub(a0));
    const want = new THREE.Vector3(out.nrm[base * 3]!, out.nrm[base * 3 + 1]!, out.nrm[base * 3 + 2]!);
    const facing = tri.dot(want) > 0;
    for (let i = 0; i < path.length - 1; i++) {
      const v0 = base + i * 2;
      if (facing) out.idx.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3);
      else out.idx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
    }
  }
}

/**
 * Two cast-iron chairs on a sleeper, in the sleeper's own frame (x along the
 * track, z across, y up from its middle): a base plate bolted down, and jaws
 * gripping the rail's web each side, the key driven in on the outside.
 */
function chairsGeometry(halfGauge: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const top = SLEEPER.depth / 2;
  for (const side of [-1, 1]) {
    const z = side * halfGauge;
    parts.push(new THREE.BoxGeometry(0.17, 0.03, 0.34).translate(0, top + 0.015, z));
    for (const j of [-1, 1]) parts.push(new THREE.BoxGeometry(0.11, 0.07, 0.03).translate(0, top + 0.055, z + j * 0.026));
    // The wooden key, wedged between the outer jaw and the web.
    parts.push(new THREE.BoxGeometry(0.16, 0.045, 0.028).translate(0.02, top + 0.06, z + side * 0.05));
    // Chair bolts' heads.
    for (const k of [-1, 1]) parts.push(new THREE.BoxGeometry(0.035, 0.02, 0.035).translate(k * 0.05, top + 0.04, z + side * 0.13));
  }
  // Only the faces that can be seen: drop the undersides.
  for (const g of parts) {
    const idx = g.getIndex()!;
    const n = g.getAttribute('normal');
    const keep: number[] = [];
    for (let i = 0; i < idx.count; i += 3) if (n.getY(idx.getX(i)) > -0.5) keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
    g.setIndex(keep);
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
}

function buildGeometry(fill: (out: Out) => void) {
  const out: Out = { pos: [], nrm: [], idx: [] };
  fill(out);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  g.setIndex(out.idx);
  return g;
}

/** The ballast under a set of paths, shaped by BALLAST_PROFILE and stained with vertex colours. */
function ballastGeometry(paths: Pose[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const n = BALLAST_PROFILE.length;
  for (const path of paths) {
    const base = pos.length / 3;
    for (const p of path) {
      const r = rightOf(p.heading);
      for (const { at, h, tint } of BALLAST_PROFILE) {
        pos.push(p.x + r.x * at, p.y + h, p.z + r.z * at);
        col.push(...tint);
      }
    }
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = 0; j < n - 1; j++) {
        const a = base + i * n + j;
        const b = a + n;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The track: rails, sleepers and buffer stops everywhere; stone ballast on
 * the running lines; and for each yard (given by its frame) its own ground of
 * ash, in which its roads are laid instead.
 */
/** A length of line that moves: a swing bridge's span, `half` m each way from its pivot. */
export interface MovingSpan {
  x: number;
  z: number;
  heading: number;
  half: number;
}

/** How far along a moving span a spot is from its pivot, m; or null if it's off to the side. */
function alongSpan(span: MovingSpan, p: { x: number; z: number }): number | null {
  const dx = p.x - span.x;
  const dz = p.z - span.z;
  const cos = Math.cos(span.heading);
  const sin = Math.sin(span.heading);
  return Math.abs(dz * cos - dx * sin) < 6 ? dx * cos + dz * sin : null;
}

/** A path cut where it comes on to a moving span and goes off it. */
function divide(path: Pose[], span: MovingSpan): { still: Pose[][]; moving: Pose[][] } {
  const out = { still: [] as Pose[][], moving: [] as Pose[][] };
  const emit = (run: Pose[]) => {
    const [a, b] = [run[0]!, run.at(-1)!];
    if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-6) return;
    const at = alongSpan(span, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    (at !== null && Math.abs(at) < span.half ? out.moving : out.still).push(run);
  };
  let run = [path[0]!];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const [u, v] = [alongSpan(span, a), alongSpan(span, b)];
    const cuts = u === null || v === null || u === v ? [] : [-span.half, span.half].map((e) => (e - u) / (v - u)).filter((t) => t > 0 && t < 1).sort((p, q) => p - q);
    for (const t of cuts) {
      const p = { ...a, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      run.push(p);
      emit(run);
      run = [p];
    }
    run.push(b);
  }
  emit(run);
  return out;
}

export function* trackInPieces(
  track: Track,
  yards: Array<SmallYard['frame']> = [],
  moves: MovingSpan | null = null,
): Pieces<{ group: THREE.Group; /** The track on a moving span, about its pivot. */ span: THREE.Group; update(camera: THREE.Vector3): void; /** Every material the track is drawn with. */ materials: THREE.Material[] }> {
  const group = new THREE.Group();
  group.name = 'track';
  const paths = track.segments.map((s) => samplePath(track, s.id));
  const yardOf = (path: Pose[]) => {
    const mid = path[Math.floor(path.length / 2)]!;
    return yards.findIndex((f) => onYardGround(f, mid));
  };
  yield;
  const inYard = paths.map(yardOf);

  // The track on a moving span, drawn apart: in the world's terms, within a group about its pivot.
  const span = new THREE.Group();
  span.name = 'track on the span';
  const spanParts = new THREE.Group();
  if (moves) {
    span.position.set(moves.x, 0, moves.z);
    spanParts.position.set(-moves.x, 0, -moves.z);
  }
  span.add(spanParts);
  const moving: Pose[][] = [];
  const stillPaths = paths.map((path) => {
    if (!moves) return [path];
    const d = divide(path, moves);
    moving.push(...d.moving);
    return d.still;
  });

  // The line in pieces of a block or less, so that each block's mesh covers
  // its own patch of ground and can be skipped when out of view or past the fog.
  const pieces = stillPaths.flat().flatMap(cut);
  const blockOf = (path: Pose[]) => {
    const mid = path[Math.floor(path.length / 2)]!;
    return `${Math.floor(mid.x / RAIL_BLOCK)},${Math.floor(mid.z / RAIL_BLOCK)}`;
  };
  const grouped = (list: Pose[][]) => {
    const blocks = new Map<string, Pose[][]>();
    for (const path of list) {
      const key = blockOf(path);
      const there = blocks.get(key);
      if (there) there.push(path);
      else blocks.set(key, [path]);
    }
    return [...blocks.values()];
  };

  const ballastMaterial = createBallastMaterial();
  for (const block of grouped(stillPaths.filter((_, i) => inYard[i] === -1).flat().flatMap(cut))) {
    yield;
    const mesh = new THREE.Mesh(ballastGeometry(block), ballastMaterial);
    mesh.name = 'ballast';
    group.add(mesh);
  }
  if (moving.length > 0) spanParts.add(new THREE.Mesh(ballastGeometry(moving), ballastMaterial));
  for (const [y, frame] of yards.entries()) {
    yield;
    group.add(createYardGround(frame, paths.filter((_, i) => inYard[i] === y), 0x9e3779b9 ^ (y * 7919)));
  }

  // Rails: bullhead rail in its true section, the crown bright where the
  // wheels run, the rest brown with rust.
  // In blocks, so the renderer can skip those out of view rather than drawing
  // every rail on the line each frame.
  const halfGauge = STANDARD_GAUGE / 2 + RAIL_HEAD_WIDTH / 2;
  const railMaterials = railFinish();
  for (const [into, block] of [...grouped(pieces).map((b) => [group, b] as const), ...(moving.length > 0 ? [[spanParts, moving] as const] : [])]) {
    yield;
    for (const part of ['head', 'sides'] as const) {
      const g = buildGeometry((out) => {
        for (const path of block) for (const side of [-1, 1]) addRail(out, path, side * halfGauge, part);
      });
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, railMaterials[part]);
      mesh.name = `rails:${part}`;
      into.add(mesh);
    }
  }

  // Sleepers: one instanced box per sleeper, each weathered its own way.
  const placements: Pose[] = [];
  const onSpan: Pose[] = [];
  for (const seg of track.segments) {
    yield;
    const count = Math.floor(seg.length / SLEEPER.spacing);
    for (let i = 0; i < count; i++) {
      const p = poseAlong(seg.geometry, (i + 0.5) * SLEEPER.spacing);
      const at = moves && alongSpan(moves, p);
      (at !== null && Math.abs(at) < moves!.half ? onSpan : placements).push(p);
    }
  }
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const rng = mulberry32(0x51ee9e);
  const lay = (p: Pose) => {
    q.setFromAxisAngle(up, -p.heading + range(rng, -0.015, 0.015));
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + SLEEPER_TOP - SLEEPER.depth / 2, p.z), q, new THREE.Vector3(1, 1, 1));
  };
  const matrices = placements.map(lay);
  // Fresh creosote nearly black; old sleepers silvered grey-brown.
  const weathered = () => {
    const age = rng();
    return new THREE.Color(0.2 + age * 0.3, 0.17 + age * 0.26, 0.14 + age * 0.22);
  };
  const tints = placements.map(weathered);
  // In chunks, so those out of view or lost in the smog aren't drawn.
  const sleeperGeometry = new THREE.BoxGeometry(SLEEPER.width, SLEEPER.depth, SLEEPER.length);
  const sleeperMaterial = createSleeperMaterial();
  const sleepers = new Chunked(
    'track:sleepers',
    placements,
    (list) => {
      const mesh = new THREE.InstancedMesh(sleeperGeometry, sleeperMaterial, list.length);
      list.forEach((i, k) => {
        mesh.setMatrixAt(k, matrices[i]!);
        mesh.setColorAt(k, tints[i]!);
      });
      mesh.computeBoundingSphere();
      return [mesh];
    },
    160,
    600,
  );
  group.add(sleepers.group);
  // The chairs holding the rails, on every sleeper: small, many and only
  // worth drawing near the camera, so in chunks shown by distance.
  const chairGeometry = chairsGeometry(halfGauge);
  const chairMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x3b2e27, roughness: 0.9, metalness: 0.3 });
  const chairs = new Chunked(
    'track:chairs',
    placements,
    (list) => {
      const mesh = new THREE.InstancedMesh(chairGeometry, chairMaterial, list.length);
      list.forEach((i, k) => mesh.setMatrixAt(k, matrices[i]!));
      mesh.computeBoundingSphere();
      return [mesh];
    },
    // Small things: only drawn close to, where you can make them out.
    50,
    90,
  );
  group.add(chairs.group);
  if (onSpan.length > 0) {
    const ties = new THREE.InstancedMesh(sleeperGeometry, sleeperMaterial, onSpan.length);
    const holds = new THREE.InstancedMesh(chairGeometry, chairMaterial, onSpan.length);
    onSpan.forEach((p, i) => {
      const m = lay(p);
      ties.setMatrixAt(i, m);
      ties.setColorAt(i, weathered());
      holds.setMatrixAt(i, m);
    });
    for (const mesh of [ties, holds]) {
      mesh.computeBoundingSphere();
      spanParts.add(mesh);
    }
  }

  // Buffer stops at every end of the line.
  const beamMat = new THREE.MeshStandardNodeMaterial({ color: 0x8a2a1e, roughness: 0.8 });
  const timberMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a2c22, roughness: 1 });
  for (const seg of track.segments) {
    for (const end of ['A', 'B'] as const) {
      const ref = { seg: seg.id, end };
      if (!track.isEndOfLine(ref)) continue;
      const p = track.endPoseOutward(ref);
      const stop = new THREE.Group();
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 2.4), beamMat);
      beam.position.set(-0.4, 1.05, 0);
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 1.8), timberMat);
      post.position.set(0.2, 0.55, 0);
      stop.add(beam, post);
      stop.position.set(p.x, p.y, p.z);
      stop.rotation.y = -p.heading;
      group.add(stop);
    }
  }

  const materials = new Set<THREE.Material>([chairMaterial]);
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) materials.add(o.material as THREE.Material);
  });
  return { group, span, update: (camera) => {
      chairs.update(camera);
      sleepers.update(camera);
    }, materials: [...materials] };
}
