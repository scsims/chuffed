import * as THREE from 'three/webgpu';
import { PLATFORM_EDGE, PLATFORM_WIDTH, TRACK_SPACING, type NetworkBranch, type Terrain } from '../world';

/**
 * The ground a branch runs through, between the rails and its fields: a
 * grass verge either side laid along the line, so that its edges run true
 * beside the track; and at each village, the green it stands on and the lane
 * down it from the station.
 */

/** The verge's cross-section from the ballast out, m: it laps over the fields' first few metres, whose own edge is stepped. */
const VERGE = [
  { t: 5.6, h: -0.05 },
  { t: 6.4, h: 0.13 },
  { t: 15, h: 0.2 },
  { t: 24, h: 0.28 },
  { t: 33, h: 0.28 },
  { t: 42, h: 0.28 },
  { t: 44, h: 0.1 },
];
const STEP = 10;
/** Drawn in lengths of this many steps, so that what's out of sight is skipped. */
const LENGTH = 40;
/** Behind a platform, the verge starts at its back. */
const PLATFORM_BACK = TRACK_SPACING / 2 + PLATFORM_EDGE + PLATFORM_WIDTH + 0.3;
const GRASS = [new THREE.Color(0x56623a), new THREE.Color(0x616840), new THREE.Color(0x4e5b36)];
const GREEN_HEIGHT = 0.3;
const LANE = { half: 2.6, height: 0.36, from: 18, to: 238 };

/** Triangles on the ground, facing up whichever way round they're given. */
class Ground {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void {
    for (const [p, q, r] of [[a, b, c], [a, c, d]] as const) {
      const up = (q.z - p.z) * (r.x - p.x) - (q.x - p.x) * (r.z - p.z) > 0;
      for (const v of up ? [p, q, r] : [p, r, q]) {
        this.pos.push(v.x, v.y, v.z);
        const c = grassAt(v.x, v.z);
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

/** Rough grass, in patches. */
function grassAt(x: number, z: number): THREE.Color {
  const patch = Math.abs(Math.sin(x * 0.061 + Math.sin(z * 0.037) * 3) * Math.cos(z * 0.047 + Math.sin(x * 0.023) * 2));
  return GRASS[Math.floor(patch * 2.99)]!.clone().multiplyScalar(0.92 + patch * 0.14);
}

export function createBranchGround(terrain: Terrain, branches: NetworkBranch[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'branch ground';
  const grass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const green = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const dirt = new THREE.MeshStandardMaterial({ color: 0x6e6657, roughness: 1 });
  const add = (m: THREE.Mesh | null) => m && group.add(m);

  branches.forEach((b, i) => {
    const { line, towns } = terrain.valleys[i]!;
    const [c0, c1] = b.country;
    /** Where it's the branch's to draw: not in a town, nor by the main line or the water. */
    const ours = (p: THREE.Vector3) =>
      !towns.some((t) => p.x > t.minX && p.x < t.maxX && p.z > t.minZ && p.z < t.maxZ) && Math.abs(terrain.line.locate(p.x, p.z)?.t ?? Infinity) > 26 && terrain.fromWater(p.x, p.z) > 5;
    const point = (c: number, t: number, h: number) => {
      const p = line.at(c);
      return new THREE.Vector3(p.x + Math.sin(p.heading) * t, h, p.z - Math.cos(p.heading) * t);
    };
    const row = (c: number, side: number) => {
      const platform = b.stations.some((s) => c > s.from - STEP && c < s.to + STEP);
      return VERGE.map(({ t, h }, k) => point(c, side * (platform ? Math.max(t, PLATFORM_BACK + k * 0.8) : t), h));
    };
    for (let from = c0; from < c1; from += STEP * LENGTH) {
      const verge = new Ground();
      for (const side of [1, -1]) {
        let prev = row(from, side);
        for (let c = from + STEP; c <= Math.min(c1, from + STEP * LENGTH); c += STEP) {
          const next = row(c, side);
          for (let k = 0; k < prev.length - 1; k++) {
            const q = [prev[k]!, prev[k + 1]!, next[k + 1]!, next[k]!] as const;
            if (q.every(ours)) verge.quad(...q);
          }
          prev = next;
        }
      }
      add(verge.mesh(grass, 'branch:verge'));
    }
    // The villages: the green, short of the line, where the verge takes over; and the lane.
    b.villages.forEach((v, n) => {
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
    });
  });
  return group;
}
