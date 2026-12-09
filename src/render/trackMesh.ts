import * as THREE from 'three/webgpu';
import { poseAlong, STANDARD_GAUGE, type Pose, type Track } from '../sim';

/** Heights above the formation (track pose y = 0), metres. */
export const BALLAST_TOP = 0.05;
export const SLEEPER_TOP = 0.18;
export const RAIL_TOP = 0.32;

const RAIL_HEAD_WIDTH = 0.07;
const SLEEPER = { length: 2.6, width: 0.25, depth: 0.13, spacing: 0.8 };
const BALLAST_WIDTH = 3.4;
const SAMPLE_STEP = 0.5; // m between samples along curves

/** Unit vector to the right of a heading, in the ground plane. */
const rightOf = (heading: number) => ({ x: -Math.sin(heading), z: Math.cos(heading) });

function samplePath(track: Track, segId: number): Pose[] {
  const seg = track.segment(segId);
  const straight = seg.geometry.shape.kind === 'straight';
  const n = straight ? 1 : Math.max(2, Math.ceil(seg.length / SAMPLE_STEP));
  return Array.from({ length: n + 1 }, (_, i) => poseAlong(seg.geometry, (seg.length * i) / n));
}

/**
 * Adds a flat ribbon following the path: lateral offsets a → b at height h,
 * or a vertical wall when `vertical` is set (from h0 up to h).
 */
function addStrip(
  out: { pos: number[]; nrm: number[]; idx: number[] },
  path: Pose[],
  a: number,
  b: number,
  h0: number,
  h1: number,
  normal: 'up' | 'left' | 'right',
) {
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

function buildGeometry(fill: (out: { pos: number[]; nrm: number[]; idx: number[] }) => void) {
  const out = { pos: [] as number[], nrm: [] as number[], idx: [] as number[] };
  fill(out);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  g.setIndex(out.idx);
  return g;
}

export function createTrackMesh(track: Track): THREE.Group {
  const group = new THREE.Group();
  group.name = 'track';
  const paths = track.segments.map((s) => samplePath(track, s.id));

  // Ballast: a slightly raised ribbon under each segment.
  const ballast = buildGeometry((out) => {
    for (const path of paths) addStrip(out, path, BALLAST_WIDTH / 2, -BALLAST_WIDTH / 2, 0, BALLAST_TOP, 'up');
  });
  group.add(new THREE.Mesh(ballast, new THREE.MeshStandardMaterial({ color: 0x5b554c, roughness: 1 })));

  // Rails: bullhead rail approximated as a box section with top and sides.
  const halfGauge = STANDARD_GAUGE / 2 + RAIL_HEAD_WIDTH / 2;
  const rails = buildGeometry((out) => {
    for (const path of paths) {
      for (const side of [-1, 1]) {
        const c = side * halfGauge;
        const l = c - RAIL_HEAD_WIDTH / 2;
        const r = c + RAIL_HEAD_WIDTH / 2;
        addStrip(out, path, r, l, SLEEPER_TOP, RAIL_TOP, 'up');
        addStrip(out, path, l, l, SLEEPER_TOP, RAIL_TOP, 'left');
        addStrip(out, path, r, r, SLEEPER_TOP, RAIL_TOP, 'right');
      }
    }
  });
  group.add(
    new THREE.Mesh(rails, new THREE.MeshStandardMaterial({ color: 0x6e6258, metalness: 0.6, roughness: 0.45 })),
  );

  // Sleepers: one instanced box per sleeper.
  const placements: Pose[] = [];
  for (const seg of track.segments) {
    const count = Math.floor(seg.length / SLEEPER.spacing);
    for (let i = 0; i < count; i++) placements.push(poseAlong(seg.geometry, (i + 0.5) * SLEEPER.spacing));
  }
  const sleepers = new THREE.InstancedMesh(
    new THREE.BoxGeometry(SLEEPER.width, SLEEPER.depth, SLEEPER.length),
    new THREE.MeshStandardMaterial({ color: 0x3d2f24, roughness: 0.95 }),
    placements.length,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  placements.forEach((p, i) => {
    q.setFromAxisAngle(up, -p.heading);
    m.compose(new THREE.Vector3(p.x, p.y + SLEEPER_TOP - SLEEPER.depth / 2, p.z), q, new THREE.Vector3(1, 1, 1));
    sleepers.setMatrixAt(i, m);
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
