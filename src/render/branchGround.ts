import { atOnce, type Pieces } from '../world/pieces';
import * as THREE from 'three/webgpu';
import { PLATFORM_EDGE, PLATFORM_WIDTH, TRACK_SPACING, type Network, type Terrain, type Vec2 } from '../world';
import { grassColour } from './season';
import { boreCheck, dalesRows, EARTH } from './terrainMesh';

/**
 * The ground a branch runs through, between the rails and its fields: a
 * grass verge either side laid along the line, so that its edges run true
 * beside the track; and at each village, the green it stands on and the lane
 * down it from the station. Where it goes over the hills, the strip is its
 * cuttings and banks as well.
 */

/**
 * The verge's cross-section on the flat, from the centre line out, m: it laps
 * over the fields' first few metres, whose own edge is stepped. Over the
 * hills it's the ground itself, close enough set to show the cuttings and
 * banks true.
 */
const VERGE = [
  { t: 0, h: -0.3 },
  { t: 5.6, h: -0.05 },
  { t: 6.4, h: 0.13 },
  { t: 7.5, h: 0.14 },
  { t: 10, h: 0.16 },
  { t: 13, h: 0.18 },
  { t: 17, h: 0.22 },
  { t: 21, h: 0.26 },
  { t: 26, h: 0.28 },
  { t: 33, h: 0.28 },
  { t: 42, h: 0.28 },
  { t: 44, h: 0.1 },
];
/** On raised ground, the verge lies this far over the tiles', m. */
const LAP = 0.04;
const STEP = 5;
/**
 * Towards its ends, the towns and the main line it sinks and fades into the
 * bare earth, over so far, m: it's left off a piece at a time there, the
 * nearest the rails last, and would end in steps.
 */
const FADE = 40;
/** It ends this far from the main line, m. */
const FROM_MAIN = 26;
/** Drawn in lengths of this many steps, so that what's out of sight is skipped. */
const LENGTH = 60;
/** Behind a platform, the verge starts at its back. */
const PLATFORM_BACK = TRACK_SPACING / 2 + PLATFORM_EDGE + PLATFORM_WIDTH + 0.3;
const GRASS = [new THREE.Color(0x56623a), new THREE.Color(0x616840), new THREE.Color(0x4e5b36)];
const CLAY = new THREE.Color(0x6a5642);
const ROCK = new THREE.Color(0x6d675d);
const MOOR = new THREE.Color(0x6b6544);
const GREEN_HEIGHT = 0.3;
const LANE = { half: 2.6, height: 0.36, from: 18, to: 238 };

/** Triangles on the ground, facing up whichever way round they're given. */
class Ground {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];

  /** `grown`: how much of it's grass at a place, 0 to 1, the rest bare earth. */
  constructor(private readonly grown: (x: number, z: number) => number = () => 1) {}

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, skip?: (...tri: THREE.Vector3[]) => boolean): void {
    for (const [p, q, r] of [[a, b, c], [a, c, d]] as const) {
      if (skip?.(p, q, r)) continue;
      const up = (q.z - p.z) * (r.x - p.x) - (q.x - p.x) * (r.z - p.z) > 0;
      const [e, g] = [q.clone().sub(p), r.clone().sub(p)];
      const steep = 1 - Math.abs(e.cross(g).normalize().y);
      for (const v of up ? [p, q, r] : [p, r, q]) {
        this.pos.push(v.x, v.y, v.z);
        const c = grassAt(v.x, v.y, v.z);
        // A cutting's sides are bare in places: earth, and rock showing through up on the hills.
        if (steep > 0.12) {
          const bare = 0.5 + 0.5 * Math.sin(v.x * 0.21 + Math.sin(v.z * 0.17) * 2) * Math.cos(v.z * 0.19);
          c.lerp(v.y > 12 ? ROCK : CLAY, Math.min(0.85, (steep - 0.12) * 8) * bare);
        }
        c.lerp(EARTH, 1 - this.grown(v.x, v.z));
        this.col.push(c.r, c.g, c.b);
      }
    }
  }

  mesh(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.name = name;
    m.receiveShadow = true;
    return m;
  }
}

/** Rough grass, in patches; browner up on the hills. */
function grassAt(x: number, y: number, z: number): THREE.Color {
  const patch = Math.abs(Math.sin(x * 0.061 + Math.sin(z * 0.037) * 3) * Math.cos(z * 0.047 + Math.sin(x * 0.023) * 2));
  return grassColour(GRASS[Math.floor(patch * 2.99)]!.clone()).lerp(MOOR, Math.min(0.7, Math.max(0, y - 6) / 30)).multiplyScalar(0.92 + patch * 0.14);
}

/** Off another line's rails where it joins, the verge is down out of their way, out to `full`, m. */
const LEAD = { near: 5, full: 13 };

/** How far it is to the nearest of some points, m, if within LEAD.full. */
function nearest(points: Vec2[]): (x: number, z: number) => number {
  const cell = LEAD.full;
  const cells = new Map<string, Vec2[]>();
  for (const p of points) {
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
    cells.set(k, [...(cells.get(k) ?? []), p]);
  }
  return (x, z) => {
    let d = Infinity;
    const [i, j] = [Math.floor(x / cell), Math.floor(z / cell)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of cells.get(`${i + a},${j + b}`) ?? []) d = Math.min(d, Math.hypot(p.x - x, p.z - z));
    return d;
  };
}

type Lines = Pick<Network, 'terrain' | 'branches' | 'crossCountry'>;

export const createBranchGround = (n: Lines): THREE.Group => atOnce(branchGroundInPieces(n));

export function* branchGroundInPieces({ terrain, branches, crossCountry }: Lines): Pieces<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'branch ground';
  const grass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const green = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const dirt = new THREE.MeshStandardMaterial({ color: 0x6e6657, roughness: 1 });
  const add = (m: THREE.Mesh | null) => m && group.add(m);

  const throughBore = boreCheck(terrain);

  const toLead = nearest([...(crossCountry?.leads ?? []), ...terrain.curves]);
  // The valleys are in the same order: the branches', then the line across the country's.
  for (const [i, b] of [...branches, ...(crossCountry ? [crossCountry] : [])].entries()) {
    const { line, towns, dale } = terrain.valleys[i]!;
    const across = b === crossCountry;
    const [c0, c1] = b.country;
    /** Where it's the branch's to draw: not in a town, nor by the main line or the water. */
    const ours = (p: THREE.Vector3) =>
      !towns.some((t) => p.x > t.minX && p.x < t.maxX && p.z > t.minZ && p.z < t.maxZ) && Math.abs(terrain.line.locate(p.x, p.z)?.t ?? Infinity) > FROM_MAIN && terrain.fromWater(p.x, p.z) > 5 &&
      !(across && terrain.valleys.some((v, k) => k < i && Math.abs(v.line.locate(p.x, p.z)?.t ?? Infinity) < 26));
    /** A branch's runs from town to town; the line across the country's, from another's verge to another's. */
    const grown = (x: number, z: number) => {
      const main = Math.abs(terrain.line.locate(x, z)?.t ?? Infinity) - FROM_MAIN;
      const c = across ? null : line.locate(x, z)?.c;
      const ends = c === null || c === undefined ? Infinity : Math.min(c - c0, c1 - c);
      const town = Math.min(...towns.map((t) => Math.max(t.minX - x, x - t.maxX, t.minZ - z, z - t.maxZ)));
      return Math.max(0, Math.min(1, main / FADE, ends / FADE, town / FADE));
    };
    const point = (along: number, t: number, h: number) => {
      const c = dale ? dale.withStream(along, -t * dale.plan.beck) : along;
      const p = line.at(c);
      const x = p.x + Math.sin(p.heading) * t;
      const z = p.z - Math.cos(p.heading) * t;
      const ground = terrain.heightAt(x, z);
      if (!across && Math.abs(t) > 5) {
        const d = toLead(x, z);
        if (d < LEAD.full) h = Math.min(h, -0.3 + (Math.max(0, d - LEAD.near) / (LEAD.full - LEAD.near)) * (h + 0.3));
      }
      if (h > 0) h *= grown(x, z);
      return new THREE.Vector3(x, Math.max(h, ground + (ground > 0 && Math.abs(t) > 6 ? LAP : 0)), z);
    };
    const row = (c: number, side: number) => {
      const platform = b.stations.some((s) => c > s.from - STEP && c < s.to + STEP);
      return VERGE.map(({ t, h }, k) => point(c, side * (platform ? t && Math.max(t, PLATFORM_BACK + k * 0.4) : t), h));
    };
    const rows = dalesRows(dale, c0, c1);
    for (let n = 0; n < rows.length - 1; n += LENGTH) {
      const verge = new Ground(grown);
      for (const side of [1, -1]) {
        let prev = row(rows[n]!, side);
        for (const c of rows.slice(n + 1, n + LENGTH + 1)) {
          yield;
          const next = row(c, side);
          for (let k = 0; k < prev.length - 1; k++) {
            const q = [prev[k]!, prev[k + 1]!, next[k + 1]!, next[k]!] as const;
            if (q.every(ours)) verge.quad(...q, throughBore);
          }
          prev = next;
        }
      }
      add(verge.mesh(grass, 'branch:verge'));
    }
    // The villages: the green, short of the line, where the verge takes over; and the lane.
    for (const [n, v] of b.villages.entries()) {
      yield;
      const ground = new Ground();
      const rings = 16;
      const spokes = 72;
      const at = (r: number, s: number) => new THREE.Vector3(v.x + Math.cos((s * 2 * Math.PI) / spokes) * r, GREEN_HEIGHT, v.z + Math.sin((s * 2 * Math.PI) / spokes) * r);
      const R = v.r + 2;
      for (let r = 0; r < rings; r++) {
        for (let s = 0; s < spokes; s++) {
          const q = [at((r * R) / rings, s), at(((r + 1) * R) / rings, s), at(((r + 1) * R) / rings, s + 1), at((r * R) / rings, s + 1)] as const;
          if (q.every((p) => Math.abs(line.locate(p.x, p.z)?.t ?? Infinity) > 27)) ground.quad(...q);
        }
      }
      add(ground.mesh(green, 'branch:green'));
      const s = b.stations[n]!;
      const mid = s.path[Math.floor(s.path.length / 2)]!;
      const f = { x: Math.cos(mid.heading), z: Math.sin(mid.heading) };
      const spot = (x: number, out: number) => new THREE.Vector3(mid.x + f.x * x + f.z * out, LANE.height, mid.z + f.z * x - f.x * out);
      const lane = new Ground();
      lane.quad(spot(-LANE.half, LANE.from), spot(LANE.half, LANE.from), spot(LANE.half, LANE.to), spot(-LANE.half, LANE.to));
      // The station's forecourt, at its head.
      lane.quad(spot(-13, LANE.from), spot(13, LANE.from), spot(13, LANE.from + 12), spot(-13, LANE.from + 12));
      add(lane.mesh(dirt, 'branch:lane'));
    }
  }
  return group;
}
