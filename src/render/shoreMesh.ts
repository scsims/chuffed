import type { Pieces } from '../world/pieces';
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, float, fract, max, mix, normalWorld, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import { SEA_LEVEL, type Shore, type ShorePoint, type Terrain } from '../world';
import { FACADES, facadeTexture } from './cityMesh';
import { skyInWater } from './ground';
import { Gulls } from './gulls';
import { smoothNoise } from './noise';
import type { ParticleSystem } from './particles';
import { ripples } from './waterMesh';

/**
 * The shore along the line, from the brink of the land out: the sea wall's
 * masonry, the cliffs, the beach below them, and the sea, with its waves
 * running in and breaking on it.
 *
 * Both the strand and the sea are laid across from the brink due south, a
 * row to each of its points, so that they never fold over themselves however
 * it turns.
 */

/** Drawn in lengths of this many rows, so that what's out of sight is skipped. */
const LENGTH = 40;
/** The foot of a sea wall, and how far its face stands out from the brink, m. */
const WALL_FOOT = -3.1;
const WALL_FACE = 0.5;
/** A sea wall's parapet stands this far over the ground, m. */
const PARAPET = 0.95;
/** A quay's only coped, and its foot's deep under water. */
const COPING = 0.3;
const QUAY_FOOT = -9;
/** How far out the water's edge is before a town, on the whole, m. */
const SANDS = 62;

/** How high the sand stands so far out from a town's sea wall, m. */
export function beachAt(out: number): number {
  const u = Math.max(0, Math.min(1, (out - WALL_FACE) / SANDS));
  return WALL_FOOT + (SEA_LEVEL - WALL_FOOT) * (u * 0.6 + 0.4 * u * u);
}

/** The cliffs are one rock or another, by the seed: red sandstone, slate, or limestone. */
const ROCKS = [
  { face: new THREE.Color(0x8d4e38), foot: new THREE.Color(0x6b3c2d), sand: new THREE.Color(0xb3977a) },
  { face: new THREE.Color(0x5c5e60), foot: new THREE.Color(0x3d4042), sand: new THREE.Color(0xc0b190) },
  { face: new THREE.Color(0x9a9484), foot: new THREE.Color(0x66625a), sand: new THREE.Color(0xcabd9c) },
];
const TURF = new THREE.Color(0x566238);
const SHINGLE = new THREE.Color(0x857a6a);
const WET = new THREE.Color(0x6b6252);

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A steady, smooth wandering along the shore, -1..1. */
const wander = (c: number, k: number) => Math.sin(c * 0.0111 + k * 2.1) * 0.5 + Math.sin(c * 0.0293 + k * 4.7) * 0.3 + Math.sin(c * 0.067 + k) * 0.2;

/** The shore's cross-section at a point of the brink: how the land comes down to the water. */
interface Section {
  p: ShorePoint;
  /** The land's height at the brink, m. */
  top: number;
  /** 1 under a wall. */
  wall: number;
  /** 1 under a cliff. */
  cliff: number;
  /** Where the beach begins, m out and its height; and how far out the water's edge is. */
  foot: [number, number];
  water: number;
}

function sections(shore: Shore, terrain: Terrain): Section[] {
  return shore.points.map((p) => {
    const top = Math.max(0, terrain.heightAt(p.x, p.z - 0.2));
    const wall = p.kind === 'open' ? 0 : 1;
    const cliff = smooth(1.5, 8, top) * (1 - wall);
    const face: [number, number] = wall ? [WALL_FACE, p.kind === 'quay' ? QUAY_FOOT : WALL_FOOT] : [5 + (2 + top * 0.16 - 5) * cliff, -1.1 - 2 * cliff];
    const open = wall ? (p.kind === 'quay' ? 0.5 : p.kind === 'front' ? SANDS + 8 * wander(p.c, 1) : 13 + 19 * wander(p.c, 2)) : 58 + 14 * wander(p.c, 3) - 44 * cliff;
    return { p, top, wall, cliff, foot: face, water: Math.max(face[0] + 1.5, face[0] + open) };
  }).map((s, i, all) => {
    if (s.p.kind === 'quay') return { ...s, water: s.foot[0] + 0.1 };
    // The water's edge eased from one kind of shore to the next.
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, i - 9); k <= Math.min(all.length - 1, i + 9); k++) {
      sum += all[k]!.water;
      n++;
    }
    return { ...s, water: sum / n };
  });
}

/** A grid of rows by columns as triangles facing up, each row running out to sea and each after it further east. */
function grid(rows: number, columns: number): number[] {
  const index: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < columns - 1; j++) {
      const a = i * columns + j;
      const b = a + columns;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return index;
}

/** The face of the land and the beach below it. */
function strand(rows: Section[], level: number, rock: (typeof ROCKS)[number]): THREE.BufferGeometry {
  const FACE = 7;
  const BEACH = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1];
  const pos: number[] = [];
  const colours: number[] = [];
  const c = new THREE.Color();
  for (const s of rows) {
    const { p, top, wall, cliff, foot } = s;
    const add = (out: number, y: number, colour: THREE.Color, shade = 1) => {
      pos.push(p.x, y, p.z + out);
      c.copy(colour).multiplyScalar(shade);
      colours.push(c.r, c.g, c.b);
    };
    // Tucked in under the land behind it.
    add(-2.5, top - 0.35, TURF);
    // A cliff stands nearly sheer, in ledges and gullies; a low bank slopes.
    for (let k = 0; k < FACE; k++) {
      const u = k / (FACE - 1);
      const crag = cliff * Math.sin(u * Math.PI) * (1.6 * wander(p.c * 6, k) + 1.4 * wander(p.c * 2.3, 11));
      const out = wall ? (k === 0 ? 0 : WALL_FACE - 0.1) : foot[0] * u ** (1 + cliff) + crag;
      const y = wall ? -0.1 + (foot[1] + 0.1) * u : top + (foot[1] - top) * u;
      const grass = (1 - cliff) * (1 - u) + cliff * Math.max(0, 1 - u * 6);
      const tint = new THREE.Color().lerpColors(rock.sand, rock.face, cliff).lerp(TURF, grass).lerp(rock.foot, cliff * smooth(0.75, 1, u));
      add(out, y, tint, 0.86 + 0.2 * (0.5 + 0.5 * wander(p.c * 9, k * 3)));
    }
    // The beach: shingle at its head, sand, and wet sand down to the water.
    for (const u of BEACH.slice(1)) {
      const y = foot[1] + (level - foot[1]) * (u * 0.6 + 0.4 * u * u);
      const tint = new THREE.Color().copy(rock.sand).lerp(SHINGLE, 1 - smooth(0.05, 0.32 + 0.1 * wander(p.c, 5), u)).lerp(rock.foot, cliff * (1 - u) * 0.8).lerp(WET, smooth(0.62, 0.92, u) * 0.75);
      add(foot[0] + (s.water - foot[0]) * u, y, tint, 0.95 + 0.07 * wander(p.c * 4, u * 20));
    }
    // And on under it.
    add(s.water + 30, level - 2.5, WET);
  }
  const columns = 1 + FACE + BEACH.length - 1 + 1;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(grid(rows.length, columns));
  g.computeVertexNormals();
  return g;
}

/** The sea's rows of points, m out from the water's edge: close by the shore, where the waves break. */
const SEA = [-12, 0, 12, 30, 60, 110, 200, 360, 700, 1400, 3000, 7000];

function seaStrip(rows: Section[], level: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const out: number[] = [];
  const normal: number[] = [];
  for (const s of rows) {
    for (const d of SEA) {
      // Never in behind the face of a wall or a cliff.
      const o = Math.max(s.water + d, s.foot[0] - 0.3);
      pos.push(s.p.x, level, s.p.z + o);
      // No waves break within a harbour.
      out.push(o - s.water + (s.p.kind === 'quay' ? 160 : 0));
      normal.push(0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('seaward', new THREE.Float32BufferAttribute(out, 1));
  g.setIndex(grid(rows.length, SEA.length));
  return g;
}

/** The sea's surface: deep water, paler over the sand, waves running in to break along the shore. */
function seaMaterial(state: { time: number; rough: number }): THREE.Material {
  const t = uniform(0).onFrameUpdate(() => state.time);
  const rough = uniform(0).onFrameUpdate(() => state.rough);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.16, metalness: 0 });
  const normals = ripples();
  normals.repeat.set(1, 1);
  const at = positionWorld.xz;
  // (Not `out`: the word's taken in WebGL's own language, which a phone's browser may be drawing with.)
  const out = attribute<'float'>('seaward', 'float');
  const far = positionWorld.sub(cameraPosition).length();
  // Two sets of wavelets across each other, and a longer swell; lost in the distance, where they'd only glitter.
  const a = texture(normals, at.div(9).add(vec2(t.mul(0.021), t.mul(-0.05)))).xy.sub(0.5);
  const b = texture(normals, at.yx.div(23).add(vec2(t.mul(-0.026), t.mul(0.012)))).xy.sub(0.5);
  const d = texture(normals, at.div(71).add(vec2(t.mul(0.004), t.mul(-0.014)))).xy.sub(0.5);
  const calm = float(1).sub(smoothstep(60, 800, far)).mul(rough.mul(0.9).add(1));
  // The waves come in along the shore's own line, never quite straight.
  const uneven = smoothNoise(at, 46).mul(1.1).add(smoothNoise(at, 13, 1).mul(0.3));
  const phase = out.div(15).add(t.mul(0.16)).add(uneven).mul(Math.PI * 2);
  // Each stands up as it nears, and breaks: a sharp front, and lace trailing off behind it.
  const near = smoothstep(rough.mul(60).add(62), 12, out);
  const behind = fract(phase.div(Math.PI * 2));
  const lace = smoothNoise(at.add(vec2(0, t.mul(0.5))), 1.5, 1).add(smoothNoise(at, 0.42, 2).mul(0.7));
  const breaking = smoothstep(-0.12, 0.2, smoothNoise(at.add(vec2(t.mul(0.6), 0)), 26, 2).add(near.mul(0.22)).add(rough.mul(0.25)));
  const front = smoothstep(0, 0.035, behind).mul(smoothstep(0.16, 0.05, behind));
  const trail = smoothstep(0.02, 0.08, behind).mul(smoothstep(0.75, 0.1, behind)).mul(smoothstep(0.12, 0.5, lace)).mul(0.7);
  const crest = max(front.mul(smoothstep(-0.45, 0.1, lace)), trail).mul(breaking).mul(near);
  const slope = sin(phase).mul(near).mul(0.16);
  const tilt = a.mul(0.55).add(b.mul(0.6)).add(d.mul(0.5)).mul(calm);
  m.normalNode = cameraViewMatrix.mul(vec4(vec3(tilt.x, 1, tilt.y.add(slope)).normalize(), 0)).xyz;
  // And the wash up and down the sand at the edge.
  const wash = smoothstep(3.2, 0.4, out.sub(sin(t.mul(0.9).add(uneven.mul(3))).mul(1.6)).abs()).mul(smoothstep(-0.5, 0.15, lace)).mul(0.8);
  // White horses, out on the open sea in a blow.
  const horses = smoothstep(0.36, 0.52, smoothNoise(at.mul(vec2(0.45, 1)).add(vec2(t.mul(0.4), t.mul(-1.6))), 3.4, 1).add(smoothNoise(at.mul(vec2(0.6, 1)), 0.6).mul(0.42))).mul(rough).mul(0.7);
  const foam = max(max(crest, wash), horses).mul(smoothstep(700, 250, far).mul(0.6).add(0.4));
  const shallow = vec3(0.16, 0.225, 0.19);
  const deep = vec3(0.045, 0.085, 0.095);
  const water = mix(deep, shallow, smoothstep(130, 4, out));
  m.colorNode = vec4(mix(water, vec3(0.6, 0.73, 0.82), foam), 1);
  m.roughnessNode = mix(mix(float(0.14), float(0.34), smoothstep(150, 1500, far)), float(0.9), foam);
  // It mirrors the sky, whatever that is today, the more the lower it's looked along; but never all of it: there's always some sea on.
  const glancing = float(1).sub(max(0, cameraPosition.sub(positionWorld).normalize().dot(vec3(tilt.x, 1, tilt.y.add(slope)).normalize())));
  m.emissiveNode = vec3(0.86, 0.97, 1.02).mul(skyInWater).mul(glancing.pow(4).mul(0.52).add(0.03)).mul(float(1).sub(foam));
  // Flat as it is, the shading of corners (postprocess.ts) would only speckle it: an alpha of nothing leaves it out.
  m.opacityNode = float(0);
  m.blending = THREE.NoBlending;
  return m;
}

/** The sea walls and the promenades': a battered masonry face, and a coped parapet along the top. */
function walls(rows: Section[], material: THREE.Material): THREE.Mesh | null {
  const runs: Section[][] = [];
  for (const [i, s] of rows.entries()) {
    if (!s.wall) continue;
    if (i > 0 && rows[i - 1]!.wall) runs.at(-1)!.push(s);
    else runs.push([s]);
  }
  const pos: number[] = [];
  const uvs: number[] = [];
  // Great blocks, half as big again as a building's.
  const { bay, storey } = { bay: FACADES.stone.bay * 1.6, storey: FACADES.stone.storey * 1.6 };
  // Seaward face up from the sand, over the coping and down behind the parapet.
  const profile = [
    [WALL_FACE + 0.55, -7],
    [WALL_FACE, PARAPET - 0.18],
    [WALL_FACE + 0.12, PARAPET - 0.18],
    [WALL_FACE + 0.12, PARAPET],
    [-0.12, PARAPET],
    [-0.12, PARAPET - 0.18],
    [0, PARAPET - 0.18],
    [0, -0.5],
  ] as const;
  const round: number[] = [0];
  for (let k = 1; k < profile.length; k++) round.push(round[k - 1]! + Math.hypot(profile[k]![0] - profile[k - 1]![0], profile[k]![1] - profile[k - 1]![1]));
  for (const run of runs) {
    let along = 0;
    // Square to the wall at each point, the ends square to themselves.
    const square = run.map((_, i) => {
      const a = run[Math.max(0, i - 1)]!.p;
      const b = run[Math.min(run.length - 1, i + 1)]!.p;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
    });
    for (let i = 0; i < run.length - 1; i++) {
      const [a, b] = [run[i]!.p, run[i + 1]!.p];
      const [na, nb] = [square[i]!, square[i + 1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let k = 0; k < profile.length - 1; k++) {
        const at = (p: ShorePoint, n: { x: number; z: number }, j: number) => {
          const [out, y] = profile[j]!;
          return [p.x + n.x * out, y > 0 && p.kind === 'quay' ? Math.max(0.05, y - PARAPET + COPING) : y, p.z + n.z * out];
        };
        const [p00, p10, p01, p11] = [at(a, na, k), at(b, nb, k), at(a, na, k + 1), at(b, nb, k + 1)];
        const [u0, u1, v0, v1] = [along / bay, (along + len) / bay, round[k]! / storey, round[k + 1]! / storey];
        pos.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
        uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      }
      along += len;
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.name = 'shore:wall';
  m.receiveShadow = true;
  return m;
}

/** Rocks fallen from the cliffs, about their feet and out into the water. */
function rocks(rows: Section[], level: number, material: THREE.Material, rock: (typeof ROCKS)[number]): THREE.InstancedMesh | null {
  const at: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  for (const s of rows) {
    if (s.cliff < 0.6) continue;
    for (let k = 0; k < 3; k++) {
      const r = (n: number) => {
        const v = Math.sin(s.p.x * 12.9898 + k * 78.233 + n * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      if (r(0) > s.cliff * 0.85) continue;
      const out = s.foot[0] + r(1) ** 1.6 * (s.water + 14 - s.foot[0]);
      const size = 0.5 + 2.4 * r(2) ** 3;
      const y = out > s.water ? level - size * 0.25 : s.foot[1] + ((level - s.foot[1]) * (out - s.foot[0])) / (s.water - s.foot[0]);
      q.setFromEuler(new THREE.Euler(r(3) * 6, r(4) * 6, r(5) * 6));
      at.push(new THREE.Matrix4().compose(new THREE.Vector3(s.p.x + r(6) * 10, y, s.p.z + out), q, new THREE.Vector3(size * (0.8 + r(7)), size * 0.8, size)));
    }
  }
  if (!at.length) return null;
  const m = new THREE.InstancedMesh(BOULDER, material, at.length);
  at.forEach((x, i) => {
    m.setMatrixAt(i, x);
    m.setColorAt(i, new THREE.Color().lerpColors(rock.foot, rock.face, (i * 0.618) % 1));
  });
  m.computeBoundingSphere();
  m.name = 'shore:rocks';
  return m;
}
const BOULDER = new THREE.DodecahedronGeometry(1, 0);

export interface ShoreView {
  group: THREE.Group;
  /** The gulls, apart: they move. */
  birds: THREE.Group;
  /** Run the waves on, `rough` from 0 (a fair day) to 1 (blowing hard), and the gulls and the spray near the eye. */
  update(dt: number, eye: THREE.Vector3, rough: number, daylight: number): void;
  /** How far the water's edge is from a place, m, and the nearest of it. */
  edge(x: number, z: number): { x: number; z: number; d: number };
}

export function* shoreInPieces(shore: Shore, terrain: Terrain, seed: number, particles: ParticleSystem): Pieces<ShoreView> {
  const group = new THREE.Group();
  group.name = 'shore';
  const all = sections(shore, terrain);
  const state = { time: 0, rough: 0 };
  const sea = seaMaterial(state);
  const gulls = new Gulls(shore);
  // Where the sea comes up to the wall, and a wave can throw itself over.
  const struck = all.filter((s) => s.wall && s.water - s.foot[0] < 9);
  const byX = (x: number) => Math.max(0, Math.min(all.length - 1, all.findIndex((s) => s.p.x >= x)));
  const land = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
  // Sand and rock, mottled, and the rock bedded in level courses.
  const mottle = smoothNoise(positionWorld.xz, 2.3).mul(0.2).add(smoothNoise(positionWorld.xz, 0.31, 1).mul(0.16)).add(1);
  const beds = smoothNoise(vec2(positionWorld.x.add(positionWorld.z).div(12), positionWorld.y), 0.7, 2).mul(0.55).add(0.97);
  land.colorNode = vec4(vertexColor().rgb.mul(mix(beds, mottle, smoothstep(0.45, 0.8, normalWorld.y))), 1);
  const stone = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  const masonry = new THREE.MeshStandardMaterial({ map: facadeTexture(FACADES.stone, false), roughness: 0.95, color: new THREE.Color(3.1, 3, 2.85) });
  const rock = ROCKS[Math.abs(seed) % ROCKS.length]!;
  for (let i = 0; i < all.length - 1; i += LENGTH) {
    yield;
    const rows = all.slice(i, i + LENGTH + 1);
    const beach = new THREE.Mesh(strand(rows, shore.level, rock), land);
    beach.name = 'shore:strand';
    beach.receiveShadow = true;
    const water = new THREE.Mesh(seaStrip(rows, shore.level), sea);
    water.name = 'shore:sea';
    group.add(beach, water);
    const fallen = rocks(rows, shore.level, stone, rock);
    if (fallen) group.add(fallen);
    const wall = walls(rows, masonry);
    if (wall) group.add(wall);
  }
  const birds = gulls.group;
  return {
    group,
    birds,
    update(dt, eye, rough, daylight) {
      state.time += dt;
      state.rough += (rough - state.rough) * Math.min(1, dt * 0.3);
      gulls.update(dt, eye, daylight);
      if (state.rough < 0.4 || dt <= 0) return;
      const near = struck.filter((s) => Math.abs(s.p.x - eye.x) < 220 && Math.abs(s.p.z - eye.z) < 220);
      // A wave every few seconds somewhere along each hundred metres.
      if (Math.random() > near.length * 0.06 * state.rough * Math.min(dt, 0.1)) return;
      const { p } = near[Math.floor(Math.random() * near.length)]!;
      const high = 8 + 8 * Math.random() * state.rough;
      for (let k = 0; k < 55; k++) {
        const u = Math.random();
        particles.spawn({
          x: p.x + (Math.random() - 0.5) * 13, y: shore.level + 1.2 + Math.random() * 2, z: p.z + 1.2 + Math.random() * 0.8,
          vx: 0.6 + Math.random(), vy: high * (0.55 + 0.45 * u), vz: -0.7 - 1.7 * Math.random(),
          size: 0.5 + Math.random() * 0.6, endSize: 1.8 + 2 * u, life: 1.3 + 0.9 * Math.random(), alpha: 0.42, r: 0.8, g: 0.85, b: 0.87, drag: 0.35, buoyancy: -8,
        });
      }
    },
    edge(x, z) {
      const s = all[byX(x)]!;
      const p = { x: s.p.x, z: s.p.z + s.water };
      const { d } = shore.nearest(x, z);
      return { ...p, d: z > p.z ? 0 : Math.min(d + s.water * 0.7, Math.hypot(p.x - x, p.z - z)) };
    },
  };
}
