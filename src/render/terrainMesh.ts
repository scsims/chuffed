import { atOnce, type Pieces } from '../world/pieces';
import * as THREE from 'three/webgpu';
import { fieldColour, grassColour, moorColour } from './season';
import { BANK, BED, COUNTRY_TILE, CUTTING_HALF_WIDTH, CUTTING_SLOPE, FIELD_LIFT, type Country, type Countryside, type Dale, type FieldKind, type LineFrame, type Terrain } from '../world';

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
/** Its floor either side of the ballast, over the ground it's dug through, m above the rails' formation. */
const TUNNEL_FLOOR = 0.03;

const MOOR = [new THREE.Color(0x5b6142), new THREE.Color(0x6b6a44), new THREE.Color(0x4f5a3c), new THREE.Color(0x6f5f3e)];
const CLAY = new THREE.Color(0x6a5642);
const ROCK = new THREE.Color(0x58524a);
/** A quarry's fresh-cut face, and its floor, trodden with stone dust. */
const QUARRY_FACE = new THREE.Color(0x9d988c);
const QUARRY_FLOOR = new THREE.Color(0x6f6b63);
/** The valley floor's trodden earth (see ground.ts), a little darkened as its blotches darken it: low ground fades into it. */
export const EARTH = new THREE.Color(0x544b3c);
/** Wet grass and rushes along a beck. */
const BECKSIDE = new THREE.Color(0x4a5632);
const BECK = new THREE.Color();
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

/** The tunnels' mouths, each with the line through it. */
type Portals = Array<{ x: number; z: number; line: LineFrame }>;
const portalsOf = (terrain: Terrain): Portals => terrain.bores.flatMap((t) => [t.c0, t.c1].map((c) => ({ ...t.line.at(c), line: t.line })));

/** Whether a triangle of ground passes through a tunnel's bore (see `throughBore`). */
export function boreCheck(terrain: Terrain): (...tri: THREE.Vector3[]) => boolean {
  const portals = portalsOf(terrain);
  return (...tri) => throughBore(portals, tri.map((p) => [p.x, p.y, p.z] as const));
}

/**
 * Whether a triangle of the hill passes through a tunnel's bore. The height
 * grid is coarse, so at a mouth it slopes straight from the cutting floor up
 * to the hillside, across the opening: those triangles are left out, and the
 * headwall hides the edges.
 */
function throughBore(portals: Portals, v: ReadonlyArray<readonly [number, number, number]>): boolean {
  const near = portals.find((p) => v.some(([x, , z]) => Math.hypot(x - p.x, z - p.z) < MOUTH_REACH));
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
      const f = near.line.locate(x, z);
      if (!f || Math.abs(f.t) >= BORE_HALF - 0.05) continue;
      const above = y - near.line.at(f.c).y;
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
const groundMesh = (...of: Parameters<typeof groundInPieces>): THREE.BufferGeometry => atOnce(groundInPieces(...of));

function* groundInPieces(
  terrain: Terrain,
  nx: number,
  nz: number,
  at: (i: number, j: number) => { x: number; z: number },
  skip: (k: number) => boolean = () => false,
  fields?: Pick<Countryside, 'fieldAt'>,
  sink: (x: number, z: number) => number = () => 0,
): Pieces<THREE.BufferGeometry> {
  const corner = (k: number) => [pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!] as const;
  const pos = new Float32Array(nx * nz * 3);
  const heights = new Float32Array(nx * nz);
  const farmed: Array<ReturnType<Countryside['fieldAt']>> = new Array(nx * nz).fill(null);
  const offshore = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    yield;
    for (let i = 0; i < nx; i++) {
      const { x, z } = at(i, j);
      const ground = terrain.heightAt(x, z);
      const h = ground > 0 ? ground - sink(x, z) : ground;
      const k = j * nx + i;
      const field = fields?.fieldAt(x, z) ?? null;
      farmed[k] = field;
      // Fields are drawn even on the valley floor, a little above it.
      heights[k] = field ? Math.max(h, FIELD_LIFT) : h;
      // Ground that's on the valley floor tucks just under it, out of the way.
      pos.set([x, heights[k]! > 0.02 ? heights[k]! : -0.25, z], k * 3);
      // Out over the sea: drawn back to the brink, for the land to end there.
      const brink = terrain.shore?.brink(x);
      if (brink !== undefined && z > brink) {
        offshore[k] = 1;
        heights[k] = z - brink < 25 ? terrain.heightAt(x, brink - 0.2) : 0;
        pos.set([x, heights[k]! > 0.02 ? heights[k]! : -0.25, brink], k * 3);
      }
    }
  }
  // Only the tunnel mouths that could be in it.
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let k = 0; k < pos.length; k += 3) {
    minX = Math.min(minX, pos[k]!);
    maxX = Math.max(maxX, pos[k]!);
    minZ = Math.min(minZ, pos[k + 2]!);
    maxZ = Math.max(maxZ, pos[k + 2]!);
  }
  const portals = portalsOf(terrain).filter((p) => p.x > minX - MOUTH_REACH && p.x < maxX + MOUTH_REACH && p.z > minZ - MOUTH_REACH && p.z < maxZ + MOUTH_REACH);
  const index: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    yield;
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
        if (tri.every((v) => offshore[v])) continue;
        if (!portals.length || !throughBore(portals, tri.map(corner))) index.push(...tri);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  yield;
  g.computeVertexNormals();
  yield;
  const n = g.getAttribute('normal');
  const colours = new Float32Array(nx * nz * 3);
  const c = new THREE.Color();
  for (let k = 0; k < nx * nz; k++) {
    if (k % 5000 === 0) yield;
    const x = pos[k * 3]!;
    const z = pos[k * 3 + 2]!;
    const patch = Math.abs(Math.sin(x * 0.031 + Math.sin(z * 0.017) * 3) * Math.cos(z * 0.027 + Math.sin(x * 0.013) * 2));
    const field = farmed[k];
    if (field) {
      const shades = FIELDS[field.kind];
      c.copy(shades[Math.floor(field.shade * shades.length)]!);
      if (field.kind === 'rough') c.copy(MOOR[Math.floor(patch * 3.99)]!);
      // Grass grazed unevenly, plough in furrows.
      fieldColour(field.kind, field.shade, c);
      c.multiplyScalar(field.kind === 'ploughed' ? 0.92 + 0.16 * Math.abs(Math.sin((x * 0.7 + z * 0.3) * 1.3)) : 0.94 + patch * 0.12);
    } else moorColour(c.copy(MOOR[Math.floor(patch * 3.99)]!));
    // Steep ground is bare: clay in the cutting's sides, rock in the steepest.
    const steep = 1 - n.getY(k);
    if (steep > 0.18) c.lerp(CLAY, Math.min(1, (steep - 0.18) * 4));
    if (steep > 0.45) c.lerp(ROCK, Math.min(1, (steep - 0.45) * 3));
    c.multiplyScalar(0.9 + ((k * 2654435761) % 997) / 997 * 0.2);
    // Where it leaves the valley floor, the same earth.
    const h = heights[k]!;
    if (!field && terrain.beckNear(x, z)) c.lerp(grassColour(BECK.copy(BECKSIDE)), 0.6);
    else if (!field) c.lerp(EARTH, 1 - Math.min(1, Math.max(0, (h - 0.3) / 5.7)));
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
function* detailMesh(terrain: Terrain, box: { minX: number; maxX: number; minZ: number; maxZ: number }, fields?: Countryside): Pieces<THREE.Mesh> {
  const nx = Math.ceil((box.maxX - box.minX) / STEP) + 1;
  const nz = Math.ceil((box.maxZ - box.minZ) / STEP) + 1;
  const mesh = new THREE.Mesh(yield* groundInPieces(terrain, nx, nz, (i, j) => ({ x: box.minX + i * STEP, z: box.minZ + j * STEP }), undefined, fields), groundMaterial());
  mesh.name = 'terrain:works';
  mesh.receiveShadow = true;
  return mesh;
}

/** The country's grid, m, and the strip along the line drawn finer so the cuttings come out true: its reach either side, and its steps along and across. */
const COUNTRY_STEP = 10;
/** Within this of a cutting's floor its sides are kept low, m. */
const BY_CUT = 9;
const STRIP = { reach: 85, along: 5, across: 2.5, inside: 70 };

/**
 * A stretch of country: a coarse grid over it all, and a fine strip along
 * the line laid in the line's own frame. The grid leaves out what lies
 * wholly within the strip, and is drawn a little behind it where they meet.
 */
function* countryMeshes(terrain: Terrain, k: Country, fields?: Countryside): Pieces<THREE.Mesh[]> {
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
  // Beside a cutting on a works's line the sides start low, or a step this long would carry them out over its rails.
  const sink = (x: number, z: number) => (terrain.clearOfCuts(x, z) < BY_CUT ? 0.65 * terrain.heightAt(x, z) : 0);
  const far = new THREE.Mesh(yield* groundInPieces(terrain, nx, nz, at, inside, fields, sink), groundMaterial(true));
  far.name = 'terrain:country';
  const [c0, c1] = [k.c0 + 300, k.c1 - 300];
  const na = Math.ceil((c1 - c0) / STRIP.along) + 1;
  const nt = Math.round((2 * STRIP.reach) / STRIP.across) + 1;
  const strip = new THREE.Mesh(
    yield* groundInPieces(terrain, nt, na, (i, j) => {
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

/** Within this of a branch, its own strip of ground is drawn instead of the tiles', m. */
const BRANCH_STRIP = 30;

/**
 * Where `createTerrain` draws the ground by the main line, finely: the
 * tiles leave it to that, for theirs is too coarse for the cuttings, and
 * would lie over the rails. Its hills and country, the works's ground, and
 * by the line itself, on its embankments.
 */
function drawnFinely(terrain: Terrain): (x: number, z: number) => boolean {
  const boxes = [...terrain.country.map((k) => terrain.countryBox(k)), ...terrain.hills.map((h) => terrain.box(h)), ...terrain.details];
  return (x, z) => boxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) || Math.abs(terrain.line.locate(x, z)?.t ?? Infinity) < MAIN_STRIP;
}
/** So near a curve parting from a branch none of a tile's is drawn, m, by its cells' size: more than one's width, corner to corner. */
const CURVE_STRIP = 1.5;
/** So near the main line no tile's ground is drawn, m: more than one of their widest cells across, corner to corner. */
const MAIN_STRIP = 34;
export const FIELD_GROUND = groundMaterial(true);

/**
 * The fields' ground in one of the country's tiles along a branch, which
 * `createTerrain` leaves to be drawn as the tile comes near: null if there's
 * none, or if the main line's country already draws it.
 */
export function createFieldTile(fields: Countryside, tx: number, tz: number): THREE.Mesh | null {
  const { terrain } = fields;
  if (!terrain.valleys.length) return null;
  const n = COUNTRY_TILE / COUNTRY_STEP + 1;
  const drawn = drawnFinely(terrain);
  const at = (i: number, j: number) => ({ x: tx * COUNTRY_TILE + i * COUNTRY_STEP, z: tz * COUNTRY_TILE + j * COUNTRY_STEP });
  // Nor by the line itself, whose cuttings and banks are too fine for it: `createBranchGround` draws those.
  const already = (k: number) => {
    const p = at(k % n, Math.floor(k / n));
    // Nor by the becks, likewise: `createBeckGround`.
    if (terrain.dales.some(({ dale }) => ((f) => f && dale.byWater(f.c, f.t))(dale.line.locate(p.x, p.z)))) return true;
    if (terrain.valleys.some((v) => Math.abs(v.line.locate(p.x, p.z)?.t ?? Infinity) < BRANCH_STRIP)) return true;
    if (terrain.fromCurves(p.x, p.z) < CURVE_STRIP * COUNTRY_STEP) return true;
    return drawn(p.x, p.z);
  };
  const g = groundMesh(terrain, n, n, at, already, fields);
  if (!g.getIndex()!.count) return null;
  const mesh = new THREE.Mesh(g, FIELD_GROUND);
  mesh.name = 'country:ground';
  mesh.receiveShadow = true;
  return mesh;
}

/** The places along the line where the ground's drawn across it: every few metres, closer by a stream across it, and at a tunnel's mouths, m. */
export function dalesRows(dale: Dale | undefined, c0: number, c1: number): number[] {
  const out = new Set<number>();
  for (let c = c0; c < c1; c += STEP) out.add(c);
  out.add(c1);
  const close: number[] = [];
  if (dale) {
    const { mid } = dale.plan.viaduct;
    for (let c = mid - 32; c <= mid + 32; c += 1) close.push(c);
    // And right up to the tunnel's mouths, the cutting's end behind their headwalls.
    close.push(dale.tunnel.c0 - 0.3, dale.tunnel.c1 + 0.3);
  }
  for (const c of close) if (c > c0 && c < c1) out.add(c);
  return [...out].sort((a, b) => a - b);
}

/** The rows across a beck, m from its middle: close set over its bed and banks, then out past where the fields' ground begins. */
const BECK_ROWS = [0, BED, BANK, 5, 9, 15, 24, 34];
/** The ground's drawn this far on past a beck's ends, m. */
const PAST_END = 25;
const ACROSS_BECK = [...BECK_ROWS.slice(1).reverse().map((e) => -e), ...BECK_ROWS];
/** Where the branch's own strip leaves off, m from the line. */
const VERGE_REACH = 42;

/**
 * The ground along the becks, drawn finely enough to show them in their
 * beds, with the fields on it: from the branch's own strip out to beyond
 * the beck, and up the side valley's stream.
 */
export const createBeckGround = (terrain: Terrain, fields: Countryside): THREE.Group => atOnce(beckGroundInPieces(terrain, fields));

export function* beckGroundInPieces(terrain: Terrain, fields: Countryside): Pieces<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'beck ground';
  const material = groundMaterial();
  const add = function* (nx: number, nz: number, at: (i: number, j: number) => { x: number; z: number }): Pieces<void> {
    const m = new THREE.Mesh(yield* groundInPieces(terrain, nx, nz, at, undefined, fields), material);
    m.name = 'terrain:beck';
    m.receiveShadow = true;
    group.add(m);
  };
  for (const { dale } of terrain.dales) {
    const { beck } = dale.plan;
    const place = (c: number, t: number) => {
      const p = dale.line.at(c);
      return { x: p.x + Math.sin(p.heading) * t, z: p.z - Math.cos(p.heading) * t };
    };
    for (const b of dale.becks) {
      const rows = dalesRows(dale, Math.min(b.from, b.to) - PAST_END, Math.max(b.from, b.to) + PAST_END);
      // Both sides of where the bed starts and stops.
      for (const end of [b.from, b.to]) rows.push(end - 1.2, end, end + 1.2);
      rows.sort((x, y) => x - y);
      const LENGTH = 60;
      for (let n = 0; n < rows.length - 1; n += LENGTH) {
        const run = rows.slice(n, n + LENGTH + 1);
        // Five columns from the strip to the beck, then across it. Left to right is always south to north.
        const columns = (c: number) => {
          const off = dale.beckOff(c);
          const out = [0, 0.2, 0.4, 0.6, 0.8].map((k) => VERGE_REACH + k * Math.max(0, off - 34 - VERGE_REACH)).concat(ACROSS_BECK.map((e) => Math.max(VERGE_REACH, off + e)));
          return beck > 0 ? out : out.map((t) => -t).reverse();
        };
        const ts = run.map(columns);
        yield* add(ts[0]!.length, run.length, (i, j) => place(dale.withStream(run[j]!, -ts[j]![i]! * beck), ts[j]![i]!));
      }
    }
    // The stream, down from the fell to the strip: along it to the strip's edge, across it along the line.
    const down = Math.ceil((dale.streamHead - VERGE_REACH) / STEP) + 1;
    yield* add(down, ACROSS_BECK.length, (i, j) => {
      const r = beck > 0 ? dale.streamHead - i * STEP : VERGE_REACH + i * STEP;
      const t = -beck * r;
      return place(dale.streamAt(r) + ACROSS_BECK[j]!, t);
    });
  }
  return group;
}

/** The grid of a tile seen from a distance, m, and how far its edges hang down to hide the joins with its neighbours. */
const DISTANT_STEP = 20;
const SKIRT = 4;

/**
 * The same ground seen from a distance: coarser, and on over the country
 * beyond the fields' own reach. By the line and the becks, whose own strips
 * are drawn however far off they are, it lies a little lower than they do.
 */
export function distantGround(fields: Countryside, tx: number, tz: number): THREE.BufferGeometry | null {
  const { terrain } = fields;
  const n = COUNTRY_TILE / DISTANT_STEP + 1;
  const drawn = drawnFinely(terrain);
  const at = (i: number, j: number) => ({ x: tx * COUNTRY_TILE + i * DISTANT_STEP, z: tz * COUNTRY_TILE + j * DISTANT_STEP });
  const by = (x: number, z: number) => {
    for (const { dale } of terrain.dales) {
      const f = dale.line.locate(x, z);
      if (f) return { off: Math.abs(f.t), water: dale.byWater(f.c, f.t) };
    }
    return { off: Infinity, water: false };
  };
  const already = (k: number) => {
    const p = at(k % n, Math.floor(k / n));
    const near = by(p.x, p.z);
    return near.off < BRANCH_STRIP || near.water || terrain.fromCurves(p.x, p.z) < CURVE_STRIP * DISTANT_STEP || drawn(p.x, p.z);
  };
  const sink = (x: number, z: number) => {
    const near = by(x, z);
    return near.off < VERGE_REACH + 8 || near.water || (terrain.beckNear(x, z)?.e ?? Infinity) < 34 ? 1.5 : 0;
  };
  const g = groundMesh(terrain, n, n, at, already, { fieldAt: (x, z) => fields.prospectAt(x, z) }, sink);
  const index = Array.from(g.getIndex()!.array);
  if (!index.length) return null;
  // Its edges, hung down as skirts; seen from either side.
  const used = new Set(index);
  const arrays = (['position', 'normal', 'color'] as const).map((name) => ({ name, values: Array.from(g.getAttribute(name).array) }));
  const hung = new Map<number, number>();
  const hang = (k: number) => {
    const known = hung.get(k);
    if (known !== undefined) return known;
    const made = n * n + hung.size;
    hung.set(k, made);
    for (const { name, values } of arrays) for (let d = 0; d < 3; d++) values.push(values[k * 3 + d]! - (name === 'position' && d === 1 ? SKIRT : 0));
    return made;
  };
  for (let i = 0; i < n - 1; i++) {
    for (const [a, b] of [[i, i + 1], [(n - 1) * n + i, (n - 1) * n + i + 1], [i * n, (i + 1) * n], [i * n + n - 1, (i + 1) * n + n - 1]] as const) {
      if (!used.has(a) || !used.has(b)) continue;
      const [c, d] = [hang(a), hang(b)];
      index.push(a, b, c, b, d, c, b, a, c, d, b, c);
    }
  }
  for (const { name, values } of arrays) g.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  g.setIndex(index);
  return g;
}

/** Axes of the line's frame at a chainage: north (left), up, along. */
function frameAt(line: LineFrame, c: number): THREE.Matrix4 {
  const p = line.at(c);
  const left = new THREE.Vector3(Math.sin(p.heading), 0, -Math.cos(p.heading));
  const along = new THREE.Vector3(Math.cos(p.heading), 0, Math.sin(p.heading));
  return new THREE.Matrix4().makeBasis(left, new THREE.Vector3(0, 1, 0), along).setPosition(p.x, p.y, p.z);
}

function lining(line: LineFrame, c0: number, c1: number): THREE.BufferGeometry {
  // Closed underneath: up in the hills there's no valley floor below it, and where there is one, its ground isn't dark as the tunnel's is.
  const walls = bore();
  walls[0]![1] = walls.at(-1)![1] = TUNNEL_FLOOR;
  const profile = [...walls, walls[0]!];
  const pos: number[] = [];
  const v = new THREE.Vector3();
  const ring = (c: number) => {
    const m = frameAt(line, c);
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
function portal(terrain: Terrain, line: LineFrame, c: number, inward: number): THREE.BufferGeometry {
  const p = line.at(c + inward * 4);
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
    x.applyMatrix4(frameAt(line, c));
  }
  const merged = new THREE.BufferGeometry();
  const all = parts.flatMap((x) => Array.from(x.getAttribute('position').array as Float32Array));
  merged.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
  merged.computeVertexNormals();
  return merged;
}

/** The hills and tunnels; `lining` is the tunnels' material, for shading their insides dark. */
type TerrainMesh = { group: THREE.Group; lining: THREE.Material };
export const createTerrain = (terrain: Terrain, fields?: Countryside): TerrainMesh => atOnce(terrainInPieces(terrain, fields));

export function* terrainInPieces(terrain: Terrain, fields?: Countryside): Pieces<TerrainMesh> {
  const group = new THREE.Group();
  group.name = 'terrain';
  for (const hill of terrain.hills) group.add(hillMesh(terrain, terrain.box(hill)));
  for (const k of terrain.country) group.add(...(yield* countryMeshes(terrain, k, fields)));
  for (const d of terrain.details) group.add(yield* detailMesh(terrain, d, fields));
  for (const e of terrain.embankments) {
    yield;
    const m = embankmentMesh(terrain, e, fields);
    if (m) group.add(m);
  }
  const soot = new THREE.MeshStandardNodeMaterial({ color: 0x2a2521, roughness: 0.95, side: THREE.DoubleSide });
  const stone = new THREE.MeshStandardMaterial({ color: 0x5f574b, roughness: 0.92 });
  for (const t of terrain.bores) {
    const l = new THREE.Mesh(lining(t.line, t.c0, t.c1), soot);
    l.name = 'terrain:tunnel';
    group.add(l);
    for (const [c, inward] of [
      [t.c0, 1],
      [t.c1, -1],
    ] as const) {
      const m = new THREE.Mesh(portal(terrain, t.line, c, inward), stone);
      m.name = 'terrain:portal';
      group.add(m);
    }
  }
  return { group, lining: soot };
}
