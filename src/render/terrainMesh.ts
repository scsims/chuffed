import * as THREE from 'three/webgpu';
import { CUTTING_HALF_WIDTH, CUTTING_SLOPE, type Terrain } from '../world';

/**
 * The hills: a height-field mesh over each, coloured by its slope (rough
 * grass and bracken on the tops, raw clay and rock where the cuttings are
 * dug through), and the tunnels: a sooty brick lining from portal to portal
 * and a masonry headwall at each mouth, filling the end of the cutting.
 * The lining darkens inside (see tunnelShade.ts).
 */

const STEP = 5;
/** The tunnel's bore: side walls to the springing, then a semicircular arch, m above the rails. */
const BORE_HALF = 4.6;
const SPRINGING = 4.0;

const MOOR = [new THREE.Color(0x5b6142), new THREE.Color(0x6b6a44), new THREE.Color(0x4f5a3c), new THREE.Color(0x6f5f3e)];
const CLAY = new THREE.Color(0x6a5642);
const ROCK = new THREE.Color(0x58524a);

/** Within this of a tunnel mouth, the hill's triangles are checked against the bore, m. */
const MOUTH_REACH = 25;

/**
 * Whether a triangle of the hill passes through a tunnel's bore. The height
 * grid is coarse, so at a mouth it slopes straight from the cutting floor up
 * to the hillside, across the opening: those triangles are left out, and the
 * headwall hides the edges.
 */
function throughBore(terrain: Terrain, portals: Array<{ x: number; z: number }>, pos: Float32Array, tri: readonly [number, number, number]): boolean {
  const v = tri.map((k) => [pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!] as const);
  const near = portals.some((p) => v.some(([x, , z]) => Math.hypot(x - p.x, z - p.z) < MOUTH_REACH));
  if (!near) return false;
  // Sample across the triangle, quarter by quarter.
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4 - i; j++) {
      const wa = i / 4;
      const wb = j / 4;
      const wc = 1 - wa - wb;
      const x = v[0]![0] * wa + v[1]![0] * wb + v[2]![0] * wc;
      const y = v[0]![1] * wa + v[1]![1] * wb + v[2]![1] * wc;
      const z = v[0]![2] * wa + v[1]![2] * wb + v[2]![2] * wc;
      const f = terrain.line.locate(x, z);
      if (!f || Math.abs(f.t) >= BORE_HALF - 0.05) continue;
      const above = y - terrain.at(f.c).y;
      const crown = SPRINGING + Math.sqrt(BORE_HALF * BORE_HALF - f.t * f.t);
      if (above > 0 && above < crown - 0.05) return true;
    }
  }
  return false;
}

function hillMesh(terrain: Terrain, box: { minX: number; maxX: number; minZ: number; maxZ: number }): THREE.Mesh {
  const portals = terrain.tunnels.flatMap((t) => [terrain.at(t.c0), terrain.at(t.c1)]);
  const nx = Math.ceil((box.maxX - box.minX) / STEP) + 1;
  const nz = Math.ceil((box.maxZ - box.minZ) / STEP) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = box.minX + i * STEP;
      const z = box.minZ + j * STEP;
      const h = terrain.heightAt(x, z);
      heights[j * nx + i] = h;
      // Ground that's on the valley floor tucks just under it, out of the way.
      pos.set([x, h > 0.02 ? h : -0.25, z], (j * nx + i) * 3);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      if (Math.max(heights[a]!, heights[b]!, heights[c]!, heights[d]!) <= 0.02) continue;
      for (const tri of [
        [a, c, b],
        [b, c, d],
      ] as const) {
        if (!throughBore(terrain, portals, pos, tri)) index.push(...tri);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const colours = new Float32Array(nx * nz * 3);
  const c = new THREE.Color();
  for (let k = 0; k < nx * nz; k++) {
    const x = pos[k * 3]!;
    const z = pos[k * 3 + 2]!;
    const patch = Math.abs(Math.sin(x * 0.031 + Math.sin(z * 0.017) * 3) * Math.cos(z * 0.027 + Math.sin(x * 0.013) * 2));
    c.copy(MOOR[Math.floor(patch * 3.99)]!);
    // Steep ground is bare: clay in the cutting's sides, rock in the steepest.
    const steep = 1 - n.getY(k);
    if (steep > 0.18) c.lerp(CLAY, Math.min(1, (steep - 0.18) * 4));
    if (steep > 0.45) c.lerp(ROCK, Math.min(1, (steep - 0.45) * 3));
    c.multiplyScalar(0.9 + ((k * 2654435761) % 997) / 997 * 0.2);
    colours.set([c.r, c.g, c.b], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.name = 'terrain:hill';
  mesh.receiveShadow = true;
  return mesh;
}

/** The bore's outline across the line: t (north) and height above the rails, from one foot round to the other. */
function bore(): Array<[number, number]> {
  const out: Array<[number, number]> = [[BORE_HALF, -0.3]];
  for (let k = 0; k <= 16; k++) {
    const a = (k / 16) * Math.PI;
    out.push([BORE_HALF * Math.cos(a), SPRINGING + BORE_HALF * Math.sin(a)]);
  }
  out.push([-BORE_HALF, -0.3]);
  return out;
}

/** Axes of the line's frame at a chainage: north (left), up, along. */
function frameAt(terrain: Terrain, c: number): THREE.Matrix4 {
  const p = terrain.at(c);
  const left = new THREE.Vector3(Math.sin(p.heading), 0, -Math.cos(p.heading));
  const along = new THREE.Vector3(Math.cos(p.heading), 0, Math.sin(p.heading));
  return new THREE.Matrix4().makeBasis(left, new THREE.Vector3(0, 1, 0), along).setPosition(p.x, p.y, p.z);
}

function lining(terrain: Terrain, c0: number, c1: number): THREE.BufferGeometry {
  const profile = bore();
  const pos: number[] = [];
  const v = new THREE.Vector3();
  const ring = (c: number) => {
    const m = frameAt(terrain, c);
    return profile.map(([t, y]) => v.set(t, y, 0).applyMatrix4(m).toArray());
  };
  let prev = ring(c0);
  for (let c = c0 + STEP; c <= c1 + 0.01; c += STEP) {
    const next = ring(Math.min(c, c1));
    for (let k = 0; k < profile.length - 1; k++) {
      const a = prev[k]!;
      const b = prev[k + 1]!;
      const d = next[k]!;
      const e = next[k + 1]!;
      pos.push(...a, ...d, ...b, ...b, ...d, ...e);
    }
    prev = next;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The headwall: the cutting's cross-section, with the bore through it, to the ground's height. */
function portal(terrain: Terrain, c: number, inward: number): THREE.BufferGeometry {
  const p = terrain.at(c + inward * 4);
  let top = 0;
  for (let t = -30; t <= 30; t += 5) top = Math.max(top, terrain.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t) - p.y);
  const height = Math.max(SPRINGING + BORE_HALF + 2, top + 0.8);
  const wide = CUTTING_HALF_WIDTH + height * CUTTING_SLOPE;
  const shape = new THREE.Shape();
  shape.moveTo(-CUTTING_HALF_WIDTH, -0.5);
  for (const [t, y] of [...bore()].reverse()) shape.lineTo(t, y === -0.3 ? -0.5 : y);
  shape.lineTo(CUTTING_HALF_WIDTH, -0.5);
  shape.lineTo(wide, height);
  shape.lineTo(-wide, height);
  shape.closePath();
  const depth = 6;
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  // From just outside the mouth, back into the hill.
  g.translate(0, 0, inward > 0 ? -1 : 1 - depth);
  // A coping along the top, and a string course over the arch.
  const coping = new THREE.BoxGeometry(2 * wide + 0.8, 0.6, 1.6).translate(0, height + 0.3, inward > 0 ? -0.6 : 0.6);
  const string = new THREE.BoxGeometry(2 * BORE_HALF + 3, 0.5, 0.5).translate(0, SPRINGING + BORE_HALF + 1.2, inward > 0 ? -1.2 : 1.2);
  const parts = [g, coping, string].map((x) => (x.index ? x.toNonIndexed() : x));
  for (const x of parts) {
    x.deleteAttribute('uv');
    x.applyMatrix4(frameAt(terrain, c));
  }
  const merged = new THREE.BufferGeometry();
  const all = parts.flatMap((x) => Array.from(x.getAttribute('position').array as Float32Array));
  merged.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
  merged.computeVertexNormals();
  return merged;
}

/** The hills and tunnels; `lining` is the tunnels' material, for shading their insides dark. */
export function createTerrain(terrain: Terrain): { group: THREE.Group; lining: THREE.Material } {
  const group = new THREE.Group();
  group.name = 'terrain';
  for (const hill of terrain.hills) group.add(hillMesh(terrain, terrain.box(hill)));
  const soot = new THREE.MeshStandardNodeMaterial({ color: 0x2a2521, roughness: 0.95, side: THREE.DoubleSide });
  const stone = new THREE.MeshStandardMaterial({ color: 0x5f574b, roughness: 0.92 });
  for (const t of terrain.tunnels) {
    const l = new THREE.Mesh(lining(terrain, t.c0, t.c1), soot);
    l.name = 'terrain:tunnel';
    group.add(l);
    for (const [c, inward] of [
      [t.c0, 1],
      [t.c1, -1],
    ] as const) {
      const m = new THREE.Mesh(portal(terrain, c, inward), stone);
      m.name = 'terrain:portal';
      group.add(m);
    }
  }
  return { group, lining: soot };
}
