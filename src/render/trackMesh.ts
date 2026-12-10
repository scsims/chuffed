import * as THREE from 'three/webgpu';
import { poseAlong, STANDARD_GAUGE, type Pose, type SmallYard, type Track } from '../sim';
import { createBallastMaterial, createSleeperMaterial, createYardGround, onYardGround } from './ground';
import { mulberry32, range } from '../world/random';

/** Heights above the formation (track pose y = 0), metres. */
export const BALLAST_TOP = 0.15;
export const SLEEPER_TOP = 0.18;
export const RAIL_TOP = 0.32;

const RAIL_HEAD_WIDTH = 0.07;
const SLEEPER = { length: 2.6, width: 0.25, depth: 0.13, spacing: 0.8 };
const SAMPLE_STEP = 0.5; // m between samples along curves

/**
 * The ballast's cross-section, from right to left: a level top a little
 * below the sleepers' tops, shoulders falling to the cess. Each point has a
 * stain: rust below the rails, oil and ash dropped in the four-foot.
 */
const RUST: [number, number, number] = [0.92, 0.8, 0.7];
const OILY: [number, number, number] = [0.62, 0.6, 0.58];
const CLEAN: [number, number, number] = [1.06, 1.05, 1.03];
const CESS: [number, number, number] = [0.8, 0.76, 0.7];
const BALLAST_PROFILE: Array<{ at: number; h: number; tint: [number, number, number] }> = [
  { at: 2.05, h: -0.01, tint: CESS },
  { at: 1.5, h: BALLAST_TOP, tint: CLEAN },
  { at: 0.95, h: BALLAST_TOP, tint: [0.97, 0.94, 0.9] },
  { at: 0.72, h: BALLAST_TOP, tint: RUST },
  { at: 0.45, h: BALLAST_TOP, tint: OILY },
  { at: 0, h: BALLAST_TOP, tint: [0.55, 0.53, 0.51] },
  { at: -0.45, h: BALLAST_TOP, tint: OILY },
  { at: -0.72, h: BALLAST_TOP, tint: RUST },
  { at: -0.95, h: BALLAST_TOP, tint: [0.97, 0.94, 0.9] },
  { at: -1.5, h: BALLAST_TOP, tint: CLEAN },
  { at: -2.05, h: -0.01, tint: CESS },
];

/** Unit vector to the right of a heading, in the ground plane. */
const rightOf = (heading: number) => ({ x: -Math.sin(heading), z: Math.cos(heading) });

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
export function createTrackMesh(track: Track, yards: Array<SmallYard['frame']> = []): THREE.Group {
  const group = new THREE.Group();
  group.name = 'track';
  const paths = track.segments.map((s) => samplePath(track, s.id));
  const yardOf = (path: Pose[]) => {
    const mid = path[Math.floor(path.length / 2)]!;
    return yards.findIndex((f) => onYardGround(f, mid));
  };
  const inYard = paths.map(yardOf);

  group.add(new THREE.Mesh(ballastGeometry(paths.filter((_, i) => inYard[i] === -1)), createBallastMaterial()));
  yards.forEach((frame, y) => {
    group.add(createYardGround(frame, paths.filter((_, i) => inYard[i] === y), 0x9e3779b9 ^ (y * 7919)));
  });

  // Rails: bullhead rail approximated as a box section; the head bright
  // where wheels run, the sides brown with rust.
  const halfGauge = STANDARD_GAUGE / 2 + RAIL_HEAD_WIDTH / 2;
  const railPart = (part: 'head' | 'sides') =>
    buildGeometry((out) => {
      for (const path of paths) {
        for (const side of [-1, 1]) {
          const c = side * halfGauge;
          const l = c - RAIL_HEAD_WIDTH / 2;
          const r = c + RAIL_HEAD_WIDTH / 2;
          if (part === 'head') addStrip(out, path, r, l, SLEEPER_TOP, RAIL_TOP, 'up');
          else {
            addStrip(out, path, l, l, SLEEPER_TOP, RAIL_TOP, 'left');
            addStrip(out, path, r, r, SLEEPER_TOP, RAIL_TOP, 'right');
          }
        }
      }
    });
  group.add(new THREE.Mesh(railPart('head'), new THREE.MeshStandardMaterial({ color: 0x9c978f, metalness: 0.85, roughness: 0.3 })));
  group.add(new THREE.Mesh(railPart('sides'), new THREE.MeshStandardMaterial({ color: 0x5e4535, metalness: 0.25, roughness: 0.85 })));

  // Sleepers: one instanced box per sleeper, each weathered its own way.
  const placements: Pose[] = [];
  for (const seg of track.segments) {
    const count = Math.floor(seg.length / SLEEPER.spacing);
    for (let i = 0; i < count; i++) placements.push(poseAlong(seg.geometry, (i + 0.5) * SLEEPER.spacing));
  }
  const sleepers = new THREE.InstancedMesh(
    new THREE.BoxGeometry(SLEEPER.width, SLEEPER.depth, SLEEPER.length),
    createSleeperMaterial(),
    placements.length,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const rng = mulberry32(0x51ee9e);
  const tint = new THREE.Color();
  placements.forEach((p, i) => {
    q.setFromAxisAngle(up, -p.heading + range(rng, -0.015, 0.015));
    m.compose(new THREE.Vector3(p.x, p.y + SLEEPER_TOP - SLEEPER.depth / 2, p.z), q, new THREE.Vector3(1, 1, 1));
    sleepers.setMatrixAt(i, m);
    // Fresh creosote nearly black; old sleepers silvered grey-brown.
    const age = rng();
    tint.setRGB(0.2 + age * 0.3, 0.17 + age * 0.26, 0.14 + age * 0.22);
    sleepers.setColorAt(i, tint);
  });
  group.add(sleepers);

  // Buffer stops at every end of the line.
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x8a2a1e, roughness: 0.8 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 1 });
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

  return group;
}
