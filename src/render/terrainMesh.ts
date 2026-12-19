import * as THREE from 'three/webgpu';
import { COUNTRY_TILE, CUTTING_HALF_WIDTH, CUTTING_SLOPE, FIELD_LIFT, type Country, type Countryside, type FieldKind, type Terrain } from '../world';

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
/** A quarry's fresh-cut face, and its floor, trodden with stone dust. */
const QUARRY_FACE = new THREE.Color(0x9d988c);
const QUARRY_FLOOR = new THREE.Color(0x6f6b63);
/** The valley floor's trodden earth (see ground.ts), a little darkened as its blotches darken it: low ground fades into it. */
const EARTH = new THREE.Color(0x544b3c);
/** The fields: grazed grass, hay meadow, plough, rough grazing, and the floor of a wood. */
const FIELDS: Record<FieldKind, THREE.Color[]> = {
  pasture: [new THREE.Color(0x4f6236), new THREE.Color(0x56683a), new THREE.Color(0x4a5c33)],
  meadow: [new THREE.Color(0x6b7040), new THREE.Color(0x747446), new THREE.Color(0x65693d)],
  ploughed: [new THREE.Color(0x5a4532), new THREE.Color(0x634c36), new THREE.Color(0x4f3e2e)],
  rough: MOOR,
  wood: [new THREE.Color(0x353d27), new THREE.Color(0x3a4229)],
};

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

/**
 * A height-field mesh over a grid of points (`nx` by `nz`, placed by `at`),
 * the ground's height at each, coloured by its slope. Cells all on the
 * valley floor are left out, and so are any `skip` says to.
 */
function groundMesh(
  terrain: Terrain,
  nx: number,
  nz: number,
  at: (i: number, j: number) => { x: number; z: number },
  skip: (k: number) => boolean = () => false,
  fields?: Countryside,
): THREE.BufferGeometry {
  const portals = terrain.tunnels.flatMap((t) => [terrain.at(t.c0), terrain.at(t.c1)]);
  const pos = new Float32Array(nx * nz * 3);
  const heights = new Float32Array(nx * nz);
  const farmed: Array<ReturnType<Countryside['fieldAt']>> = new Array(nx * nz).fill(null);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const { x, z } = at(i, j);
      const h = terrain.heightAt(x, z);
      const k = j * nx + i;
      const field = fields?.fieldAt(x, z) ?? null;
      farmed[k] = field;
      // Fields are drawn even on the valley floor, a little above it.
      heights[k] = field ? Math.max(h, FIELD_LIFT) : h;
      // Ground that's on the valley floor tucks just under it, out of the way.
      pos.set([x, heights[k]! > 0.02 ? heights[k]! : -0.25, z], k * 3);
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
      if (skip(a) && skip(b) && skip(c) && skip(d)) continue;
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
    const field = farmed[k];
    if (field) {
      const shades = FIELDS[field.kind];
      c.copy(shades[Math.floor(field.shade * shades.length)]!);
      if (field.kind === 'rough') c.copy(MOOR[Math.floor(patch * 3.99)]!);
      // Grass grazed unevenly, plough in furrows.
      c.multiplyScalar(field.kind === 'ploughed' ? 0.92 + 0.16 * Math.abs(Math.sin((x * 0.7 + z * 0.3) * 1.3)) : 0.94 + patch * 0.12);
    } else c.copy(MOOR[Math.floor(patch * 3.99)]!);
    // Steep ground is bare: clay in the cutting's sides, rock in the steepest.
    const steep = 1 - n.getY(k);
    if (steep > 0.18) c.lerp(CLAY, Math.min(1, (steep - 0.18) * 4));
    if (steep > 0.45) c.lerp(ROCK, Math.min(1, (steep - 0.45) * 3));
    c.multiplyScalar(0.9 + ((k * 2654435761) % 997) / 997 * 0.2);
    // Where it leaves the valley floor, the same earth.
    const h = heights[k]!;
    if (!field) c.lerp(EARTH, 1 - Math.min(1, Math.max(0, (h - 0.3) / 5.7)));
    if (!field && terrain.quarried(x, z)) {
      if (h < 0) c.lerp(QUARRY_FLOOR, 0.75);
      else if (steep > 0.3) c.lerp(QUARRY_FACE, Math.min(1, (steep - 0.3) * 3)).multiplyScalar(0.85 + patch * 0.3);
    }
    colours.set([c.r, c.g, c.b], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.computeBoundingSphere();
  return g;
}

const groundMaterial = (pushBack = false) =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, ...(pushBack ? { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 } : {}) });

function hillMesh(terrain: Terrain, box: { minX: number; maxX: number; minZ: number; maxZ: number }): THREE.Mesh {
  const nx = Math.ceil((box.maxX - box.minX) / STEP) + 1;
  const nz = Math.ceil((box.maxZ - box.minZ) / STEP) + 1;
  const mesh = new THREE.Mesh(groundMesh(terrain, nx, nz, (i, j) => ({ x: box.minX + i * STEP, z: box.minZ + j * STEP })), groundMaterial());
  mesh.name = 'terrain:hill';
  mesh.receiveShadow = true;
  return mesh;
}

/** The ground about a works, drawn as finely as a hill's, its fields with it. */
function detailMesh(terrain: Terrain, box: { minX: number; maxX: number; minZ: number; maxZ: number }, fields?: Countryside): THREE.Mesh {
  const nx = Math.ceil((box.maxX - box.minX) / STEP) + 1;
  const nz = Math.ceil((box.maxZ - box.minZ) / STEP) + 1;
  const mesh = new THREE.Mesh(groundMesh(terrain, nx, nz, (i, j) => ({ x: box.minX + i * STEP, z: box.minZ + j * STEP }), undefined, fields), groundMaterial());
  mesh.name = 'terrain:works';
  mesh.receiveShadow = true;
  return mesh;
}

/** The country's grid, m, and the strip along the line drawn finer so the cuttings come out true: its reach either side, and its steps along and across. */
const COUNTRY_STEP = 10;
const STRIP = { reach: 85, along: 5, across: 2.5, inside: 70 };

/**
 * A stretch of country: a coarse grid over it all, and a fine strip along
 * the line laid in the line's own frame. The grid leaves out what lies
 * wholly within the strip, and is drawn a little behind it where they meet.
 */
function countryMeshes(terrain: Terrain, k: Country, fields?: Countryside): THREE.Mesh[] {
  const box = terrain.countryBox(k);
  const nx = Math.ceil((box.maxX - box.minX) / COUNTRY_STEP) + 1;
  const nz = Math.ceil((box.maxZ - box.minZ) / COUNTRY_STEP) + 1;
  const at = (i: number, j: number) => ({ x: box.minX + i * COUNTRY_STEP, z: box.minZ + j * COUNTRY_STEP });
  const inside = (idx: number) => {
    const p = at(idx % nx, Math.floor(idx / nx));
    if (terrain.details.some((d) => p.x > d.minX + COUNTRY_STEP && p.x < d.maxX - COUNTRY_STEP && p.z > d.minZ + COUNTRY_STEP && p.z < d.maxZ - COUNTRY_STEP)) return true;
    const f = terrain.line.locate(p.x, p.z);
    return !!f && Math.abs(f.t) < STRIP.inside;
  };
  const far = new THREE.Mesh(groundMesh(terrain, nx, nz, at, inside, fields), groundMaterial(true));
  far.name = 'terrain:country';
  const [c0, c1] = [k.c0 + 300, k.c1 - 300];
  const na = Math.ceil((c1 - c0) / STRIP.along) + 1;
  const nt = Math.round((2 * STRIP.reach) / STRIP.across) + 1;
  const strip = new THREE.Mesh(
    groundMesh(terrain, nt, na, (i, j) => {
      const p = terrain.at(Math.min(c1, c0 + j * STRIP.along));
      const t = -STRIP.reach + i * STRIP.across;
      return { x: p.x + Math.sin(p.heading) * t, z: p.z - Math.cos(p.heading) * t };
    }, undefined, fields),
    groundMaterial(),
  );
  strip.name = 'terrain:cutting';
  for (const m of [far, strip]) m.receiveShadow = true;
  return [far, strip];
}

/** Either side of the line, how far an embankment's strip reaches: past the foot of the highest, m. */
const EMBANKMENT_STRIP = 24;

/**
 * An embankment where the line comes down off a town's viaduct into the
 * country: a fine strip along it, up to where the country's own strip
 * begins. Drawn a little in front of the town's level ground it rises from.
 */
function embankmentMesh(terrain: Terrain, [e0, e1]: [number, number], fields?: Countryside): THREE.Mesh | null {
  const k = terrain.country.find((x) => e0 >= x.c0 && e0 <= x.c1);
  const c0 = e0 - 5;
  const c1 = Math.min(e1 + 5, k ? k.c0 + 300 : e1 + 5);
  if (c1 <= c0) return null;
  const na = Math.ceil((c1 - c0) / STRIP.along) + 1;
  const nt = Math.round((2 * EMBANKMENT_STRIP) / STRIP.across) + 1;
  const material = groundMaterial();
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -1;
  const m = new THREE.Mesh(
    groundMesh(terrain, nt, na, (i, j) => {
      const p = terrain.at(Math.min(c1, c0 + j * STRIP.along));
      const t = -EMBANKMENT_STRIP + i * STRIP.across;
      return { x: p.x + Math.sin(p.heading) * t, z: p.z - Math.cos(p.heading) * t };
    }, undefined, fields),
    material,
  );
  m.name = 'terrain:embankment';
  m.receiveShadow = true;
  return m;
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
/** Within this of a branch, its own strip of ground is drawn instead of the tiles', m. */
const BRANCH_STRIP = 30;
const FIELD_GROUND = groundMaterial(true);

/**
 * The fields' ground in one of the country's tiles along a branch, which
 * `createTerrain` leaves to be drawn as the tile comes near: null if there's
 * none, or if the main line's country already draws it.
 */
export function createFieldTile(fields: Countryside, tx: number, tz: number): THREE.Mesh | null {
  const { terrain } = fields;
  if (!terrain.valleys.length) return null;
  const n = COUNTRY_TILE / COUNTRY_STEP + 1;
  const drawn = [...terrain.country.map((k) => terrain.countryBox(k)), ...terrain.details];
  const at = (i: number, j: number) => ({ x: tx * COUNTRY_TILE + i * COUNTRY_STEP, z: tz * COUNTRY_TILE + j * COUNTRY_STEP });
  // Nor by the line itself, whose cuttings and banks are too fine for it: `createBranchGround` draws those.
  const already = (k: number) => {
    const p = at(k % n, Math.floor(k / n));
    if (terrain.valleys.some((v) => Math.abs(v.line.locate(p.x, p.z)?.t ?? Infinity) < BRANCH_STRIP)) return true;
    return drawn.some((b) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ);
  };
  const g = groundMesh(terrain, n, n, at, already, fields);
  if (!g.getIndex()!.count) return null;
  const mesh = new THREE.Mesh(g, FIELD_GROUND);
  mesh.name = 'country:ground';
  mesh.receiveShadow = true;
  return mesh;
}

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
export function createTerrain(terrain: Terrain, fields?: Countryside): { group: THREE.Group; lining: THREE.Material } {
  const group = new THREE.Group();
  group.name = 'terrain';
  for (const hill of terrain.hills) group.add(hillMesh(terrain, terrain.box(hill)));
  for (const k of terrain.country) group.add(...countryMeshes(terrain, k, fields));
  for (const d of terrain.details) group.add(detailMesh(terrain, d, fields));
  for (const e of terrain.embankments) {
    const m = embankmentMesh(terrain, e, fields);
    if (m) group.add(m);
  }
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
