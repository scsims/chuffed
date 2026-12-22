import { freeze } from './freeze';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COUNTRY_TILE, type CountryTile, type Countryside, type Farm, type Plant } from '../world';
import { createFieldTile, distantGround, FIELD_GROUND } from './terrainMesh';
import { hedgeColour, inSeason, isBare, twigColour } from './season';
import { instances, treeKit } from './vegetationMesh';

/**
 * The country's furniture, drawn round the camera a tile at a time as it
 * moves (as the towns are): dry-stone walls and hedges round the fields,
 * the woods and hedgerow trees, and the farms, stone-built under slate;
 * and along the branches, the fields' own ground.
 */

/** A dry-stone wall's section: wide at the foot, battered to the cope, m. */
const WALL = { base: 0.75, top: 0.42, height: 1.25 };
/** Nearer than this, a tile's hedges and trees are drawn in full; further, plainer, m. */
const CLOSE = 130;
/** A hedge is a row of clumps this far apart, m. */
const HEDGE_STEP = 1.6;

type Kit = ReturnType<typeof treeKit> & { far: THREE.BufferGeometry; stone: THREE.Material; slate: THREE.Material; wall: THREE.Material; lime: THREE.Material };

/** The walls of a tile as one mesh: each run a battered section on the ground, its top following the lie of the land. */
function walls(tile: CountryTile, side: Countryside, kit: Kit): THREE.Mesh | null {
  const pos: number[] = [];
  const col: number[] = [];
  const g = (x: number, z: number) => side.groundY(x, z) - 0.15;
  for (const [n, w] of tile.boundaries.entries()) {
    if (w.kind !== 'wall') continue;
    const dx = w.b.x - w.a.x;
    const dz = w.b.z - w.a.z;
    const len = Math.hypot(dx, dz) || 1;
    // Across the wall, to the left of a to b.
    const ux = dz / len;
    const uz = -dx / len;
    const ya = g(w.a.x, w.a.z);
    const yb = g(w.b.x, w.b.z);
    const top = WALL.height * (0.92 + 0.16 * ((n * 2654435761) % 101) / 101);
    const at = (p: { x: number; z: number }, y: number, off: number, up: number): number[] => [p.x + ux * off, y + up, p.z + uz * off];
    const foot = WALL.base / 2;
    const cope = WALL.top / 2;
    const corners = {
      aL: at(w.a, ya, foot, 0), aR: at(w.a, ya, -foot, 0), aTL: at(w.a, ya, cope, top), aTR: at(w.a, ya, -cope, top),
      bL: at(w.b, yb, foot, 0), bR: at(w.b, yb, -foot, 0), bTL: at(w.b, yb, cope, top), bTR: at(w.b, yb, -cope, top),
    };
    const quad = (a: number[], b: number[], c: number[], d: number[], shade: number) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) col.push(shade, shade, shade * 0.97);
    };
    const s = 0.85 + 0.25 * (((n * 40503) % 97) / 97);
    quad(corners.aL, corners.bL, corners.bTL, corners.aTL, s);
    quad(corners.bR, corners.aR, corners.aTR, corners.bTR, s);
    quad(corners.aTL, corners.bTL, corners.bTR, corners.aTR, s * 0.9);
    // The ends, so a gateway shows the wall's thickness.
    quad(corners.aR, corners.aL, corners.aTL, corners.aTR, s);
    quad(corners.bL, corners.bR, corners.bTR, corners.bTL, s);
  }
  if (pos.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, kit.wall);
  mesh.name = 'country:walls';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The hedges as clumps of thorn, close set along each run. */
function hedges(tile: CountryTile, side: Countryside, kit: Kit): THREE.InstancedMesh[] {
  const clumps: Plant[] = [];
  for (const [n, h] of tile.boundaries.entries()) {
    if (h.kind !== 'hedge') continue;
    const len = Math.hypot(h.b.x - h.a.x, h.b.z - h.a.z);
    const count = Math.max(1, Math.round(len / HEDGE_STEP));
    for (let k = 0; k < count; k++) {
      const f = (k + 0.5) / count;
      const x = h.a.x + (h.b.x - h.a.x) * f;
      const z = h.a.z + (h.b.z - h.a.z) * f;
      const r = ((n * 131 + k * 977) % 1000) / 1000;
      clumps.push({ x, z, y: side.groundY(x, z) - 0.1, scale: 0.85 + 0.35 * r, turn: r * 31, shade: (r * 5.7) % 1 });
    }
  }
  const full = instances(
    kit.bush,
    kit.leaves,
    clumps,
    (p) => new THREE.Vector3(1.9 * p.scale, 1.5 * p.scale, 1.9 * p.scale),
    (p, c) => inSeason(p, c.setHSL(0.23 + p.shade * 0.06, 0.3, 0.14 + p.shade * 0.06), true),
    'country:hedges',
  );
  return full ? [full, plainer(full, kit.plainBush)] : [];
}

/** The same plants in a plainer shape, for when the tile's a little way off (see `showDetail`). */
function plainer(full: THREE.InstancedMesh, shape: THREE.BufferGeometry): THREE.InstancedMesh {
  const plain = new THREE.InstancedMesh(shape, full.material, full.count);
  plain.name = `${full.name}:plain`;
  // (The very same places and colours: nothing more to hold.)
  plain.instanceMatrix = full.instanceMatrix;
  plain.instanceColor = full.instanceColor;
  plain.boundingSphere = full.boundingSphere;
  plain.castShadow = full.castShadow;
  plain.visible = false;
  full.userData.full = true;
  plain.userData.plain = true;
  return plain;
}

/** Draw a tile's plants in full close to, and plainer further off. */
function showDetail(tile: THREE.Group, d: number): void {
  for (const o of tile.children) {
    if (o.userData.full) o.visible = d < CLOSE;
    else if (o.userData.plain) o.visible = d >= CLOSE;
  }
}

const treeSize = (p: Plant) => new THREE.Vector3(p.scale * 1.5, p.scale * 1.9, p.scale * 1.5);
const leafColour = (p: Plant, c: THREE.Color) => inSeason(p, c.setHSL(0.2 + p.shade * 0.1, 0.3, 0.15 + p.shade * 0.08));

function trees(tile: CountryTile, kit: Kit): THREE.Object3D[] {
  const out = [
    instances(kit.trunk, kit.bark, tile.trees, treeSize, (_, c) => c.setRGB(1, 1, 1), 'country:trunks'),
    instances(kit.bare, kit.twigs, tile.trees.filter(isBare), treeSize, twigColour, 'country:bare'),
    instances(kit.crown, kit.leaves, tile.trees.filter((p) => !isBare(p)), treeSize, leafColour, 'country:crowns'),
  ].filter((m): m is THREE.InstancedMesh => !!m);
  for (const m of out) m.castShadow = true;
  const crowns = out.find((m) => m.geometry === kit.crown);
  if (crowns) out.push(plainer(crowns, kit.plainCrown));
  return out;
}

/** A gabled building: walls from below the ground's lowest point to the eaves, and a slate roof. */
function building(stone: number[], slate: number[], m: THREE.Matrix4, w: number, d: number, foot: number, eaves: number, pitch: number): void {
  const ridge = eaves + (d / 2) * Math.tan(pitch);
  const v = new THREE.Vector3();
  const p = (x: number, y: number, z: number) => v.set(x, y, z).applyMatrix4(m).toArray();
  const quad = (out: number[], a: number[], b: number[], c: number[], d2: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d2);
  const hw = w / 2;
  const hd = d / 2;
  // Walls.
  quad(stone, p(-hw, foot, hd), p(hw, foot, hd), p(hw, eaves, hd), p(-hw, eaves, hd));
  quad(stone, p(hw, foot, -hd), p(-hw, foot, -hd), p(-hw, eaves, -hd), p(hw, eaves, -hd));
  quad(stone, p(hw, foot, hd), p(hw, foot, -hd), p(hw, eaves, -hd), p(hw, eaves, hd));
  quad(stone, p(-hw, foot, -hd), p(-hw, foot, hd), p(-hw, eaves, hd), p(-hw, eaves, -hd));
  // Gables.
  stone.push(...p(hw, eaves, hd), ...p(hw, eaves, -hd), ...p(hw, ridge, 0));
  stone.push(...p(-hw, eaves, -hd), ...p(-hw, eaves, hd), ...p(-hw, ridge, 0));
  // Roof, overhanging a little.
  const o = 0.3;
  quad(slate, p(-hw - o, eaves - 0.15, hd + o), p(hw + o, eaves - 0.15, hd + o), p(hw + o, ridge, 0), p(-hw - o, ridge, 0));
  quad(slate, p(hw + o, eaves - 0.15, -hd - o), p(-hw - o, eaves - 0.15, -hd - o), p(-hw - o, ridge, 0), p(hw + o, ridge, 0));
}

function farms(tile: CountryTile, side: Countryside, kit: Kit): THREE.Mesh[] {
  const stone: number[] = [];
  const slate: number[] = [];
  // By the sea the houses are limewashed, and some of the barns.
  const lime: number[] = [];
  const place = (f: Farm, along: number, across: number, turn: number) => {
    const c = Math.cos(f.heading);
    const s = Math.sin(f.heading);
    const x = f.x + along * c - across * s;
    const z = f.z + along * s + across * c;
    return { x, z, heading: f.heading + turn };
  };
  for (const f of tile.farms) {
    const r = (k: number) => ((f.seed * (k + 7) * 2654435761) >>> 0) / 4294967296;
    // The house, two storeys; the barn, longer and lower, at right angles across the yard; sometimes a shippon too.
    const parts: Array<{ along: number; across: number; turn: number; w: number; d: number; eaves: number }> = [
      { along: 0, across: 0, turn: 0, w: 10 + r(1) * 3, d: 7, eaves: 5.6 },
      { along: 14 + r(2) * 4, across: 10, turn: Math.PI / 2, w: 18 + r(3) * 6, d: 8.5, eaves: 5 },
    ];
    if (r(4) < 0.6) parts.push({ along: -4, across: 18 + r(5) * 3, turn: 0, w: 14 + r(6) * 4, d: 6.5, eaves: 3.4 });
    for (const [k, b] of parts.entries()) {
      const p = place(f, b.along, b.across, b.turn);
      const c = Math.cos(p.heading);
      const s = Math.sin(p.heading);
      let lo = Infinity;
      let hi = -Infinity;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
        const gx = p.x + (u * b.w * c - v * b.d * s) / 2;
        const gz = p.z + (u * b.w * s + v * b.d * c) / 2;
        const y = side.groundY(gx, gz);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      const m = new THREE.Matrix4().makeRotationY(-p.heading).setPosition(p.x, 0, p.z);
      building(side.coastal && (k === 0 || r(k + 8) < 0.35) ? lime : stone, slate, m, b.w, b.d, lo - 0.5, hi + b.eaves, (35 * Math.PI) / 180);
    }
  }
  const out: THREE.Mesh[] = [];
  for (const [pos, mat, name] of [
    [stone, kit.stone, 'country:farm-walls'],
    [lime, kit.lime, 'country:farm-limewashed'],
    [slate, kit.slate, 'country:farm-roofs'],
  ] as const) {
    if (pos.length === 0) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.push(mesh);
  }
  return out;
}

function buildTile(tile: CountryTile, side: Countryside, kit: Kit): THREE.Group {
  const g = new THREE.Group();
  g.name = `country:${tile.tx},${tile.tz}`;
  const parts = [createFieldTile(side, tile.tx, tile.tz), walls(tile, side, kit), ...hedges(tile, side, kit), ...trees(tile, kit), ...farms(tile, side, kit)].filter((o): o is THREE.Mesh => !!o);
  if (parts.length) g.add(...parts);
  return freeze(g);
}


/** Let a tile's geometry go. The trees' and hedges' shapes are shared by every tile: only the ground's, walls' and farms' are its own. */
function dispose(tile: THREE.Group): void {
  tile.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    else if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}

/** Tiles further off than this are drawn in their distant form, m. */
const DETAIL = 520;
/** Seen from a distance, this many runs of hedge or wall are drawn as one. */
const RUNS_TOGETHER = 5;
const HEDGE_GREEN = new THREE.Color().setHSL(0.26, 0.3, 0.14);
const WALL_GREY = new THREE.Color(0x605a52);

/** The hedges and walls of a tile as plain ridges, for a distance. */
function ridges(tile: CountryTile, side: Countryside): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const { boundaries } = tile;
  const green = hedgeColour(HEDGE_GREEN.clone());
  for (let i = 0; i < boundaries.length; ) {
    const first = boundaries[i]!;
    let last = first;
    let k = i + 1;
    while (k < boundaries.length && k - i < RUNS_TOGETHER && boundaries[k]!.kind === first.kind && Math.hypot(boundaries[k]!.a.x - last.b.x, boundaries[k]!.a.z - last.b.z) < 0.01) last = boundaries[k++]!;
    i = k;
    const [a, b] = [first.a, last.b];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const hedge = first.kind === 'hedge';
    const [half, height] = hedge ? [0.95, 1.9] : [0.4, 1.35];
    const u = { x: ((b.z - a.z) / len) * half, z: (-(b.x - a.x) / len) * half };
    const [ya, yb] = [side.groundY(a.x, a.z) - 0.3, side.groundY(b.x, b.z) - 0.3];
    const c = hedge ? green : WALL_GREY;
    for (const s of [1, -1]) {
      const quad = [[a.x + u.x * s, ya, a.z + u.z * s], [b.x + u.x * s, yb, b.z + u.z * s], [b.x, yb + height, b.z], [a.x, ya + height, a.z]];
      for (const v of s > 0 ? [0, 1, 2, 0, 2, 3] : [1, 0, 3, 1, 3, 2]) {
        pos.push(...quad[v]!);
        nor.push((u.x * s * 0.6) / half, 0.8, (u.z * s * 0.6) / half);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  for (const [name, values] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  g.setIndex(pos.map((_, i) => i).slice(0, pos.length / 3));
  return g;
}

/** A tile in its distant form: coarse ground with its hedges and walls on it, the trees as plain lumps on their trunks, and the farms. */
function buildDistant(tx: number, tz: number, side: Countryside, kit: Kit): THREE.Group {
  const tile = side.tile(tx, tz, true);
  const group = new THREE.Group();
  group.name = `distant:${tx},${tz}`;
  const ground = [distantGround(side, tx, tz), ridges(tile, side)].filter((g): g is THREE.BufferGeometry => !!g);
  if (ground.length) {
    const g = ground.length > 1 ? mergeGeometries(ground, false)! : ground[0]!;
    if (ground.length > 1) for (const old of ground) old.dispose();
    const mesh = new THREE.Mesh(g, FIELD_GROUND);
    mesh.name = 'distant:ground';
    group.add(mesh);
  }
  const crowns = instances(kit.far, kit.leaves, tile.trees.filter((p) => !isBare(p)), treeSize, leafColour, 'distant:trees');
  if (crowns) group.add(crowns);
  const bare = instances(kit.bare, kit.twigs, tile.trees.filter(isBare), treeSize, twigColour, 'distant:bare');
  if (bare) group.add(bare);
  const parts = farms(tile, side, kit);
  if (parts.length) group.add(...parts);
  return freeze(group);
}

/**
 * Streams the country's tiles: those within `keep` of the camera are laid
 * out and built, a few milliseconds' worth a frame; past `drop` they're
 * taken out of the scene, and kept a while in case the camera comes back.
 * Beyond `DETAIL`, as far as the air lets it be seen, the country's drawn in
 * its distant form.
 */
export class CountryStreamer {
  readonly group = new THREE.Group();
  private readonly tiles: Array<{ key: string; tx: number; tz: number }>;
  readonly kit: Kit;
  private readonly shown = new Map<string, THREE.Group>();
  private readonly cache = new Map<string, THREE.Group>();
  /** The tiles in their distant form, by the same keys. */
  private readonly distant = new Map<string, { group: THREE.Group; tx: number; tz: number }>();
  private readonly known: Set<string>;
  builds = 0;
  private waiting = 0;

  constructor(
    private readonly side: Countryside,
    private readonly keep = 1000,
    private readonly drop = 1200,
    private readonly cacheSize = 16,
  ) {
    this.group.name = 'country';
    this.tiles = side.tiles().map(([tx, tz]) => ({ key: `${tx},${tz}`, tx, tz }));
    this.known = new Set(this.tiles.map((t) => t.key));
    const kit = treeKit();
    kit.crown.computeBoundingBox();
    const box = kit.crown.boundingBox!;
    const [size, middle] = [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())];
    this.kit = {
      ...kit,
      // A tree from a distance: one lump as big as its crown, on a plain trunk.
      far: mergeGeometries([
        new THREE.IcosahedronGeometry(0.5, 0).scale(size.x, size.y, size.z).translate(middle.x, middle.y, middle.z),
        new THREE.CylinderGeometry(0.12, 0.18, 4, 3, 1, true).translate(0, 2, 0).toNonIndexed(),
      ], false)!,
      wall: new THREE.MeshStandardMaterial({ color: 0x77706a, roughness: 0.97, vertexColors: true, flatShading: true }),
      stone: new THREE.MeshStandardMaterial({ color: 0x7a7064, roughness: 0.95, side: THREE.DoubleSide }),
      lime: new THREE.MeshStandardMaterial({ color: 0xd8d3c6, roughness: 0.95, side: THREE.DoubleSide }),
      slate: new THREE.MeshStandardMaterial({ color: 0x3d4048, roughness: 0.8, side: THREE.DoubleSide }),
    };
  }

  get stats(): { tiles: number; shown: number; cached: number; waiting: number } {
    return { tiles: this.tiles.length, shown: this.shown.size, cached: this.cache.size, waiting: this.waiting };
  }

  private distance(tx: number, tz: number, x: number, z: number): number {
    const x0 = tx * COUNTRY_TILE;
    const z0 = tz * COUNTRY_TILE;
    return Math.hypot(Math.max(x0 - x, 0, x - (x0 + COUNTRY_TILE)), Math.max(z0 - z, 0, z - (z0 + COUNTRY_TILE)));
  }

  async prime(x: number, z: number, breathe: () => Promise<void>): Promise<void> {
    const at = new THREE.Vector3(x, 0, z);
    do {
      this.update(at, Infinity, 25);
      await breathe();
    } while (this.waiting > 0);
  }

  update(camera: THREE.Vector3, fogFar: number, budgetMs = 4): void {
    const want: Array<{ key: string; tx: number; tz: number; d: number }> = [];
    for (const t of this.tiles) {
      const d = this.distance(t.tx, t.tz, camera.x, camera.z);
      const shown = this.shown.get(t.key);
      if (shown) {
        if (d > this.drop) this.retire(t.key, shown);
        // In full until its distant form's there to take over.
        else {
          shown.visible = d - 20 < fogFar && (d - 20 < DETAIL || !this.distant.has(t.key));
          if (shown.visible) showDetail(shown, d);
        }
      } else if (d < this.keep) want.push({ ...t, d });
    }
    want.sort((a, b) => a.d - b.d);
    this.waiting = want.length;
    const start = performance.now();
    for (const t of want) {
      if (performance.now() - start > budgetMs) break;
      let g = this.cache.get(t.key);
      if (g) this.cache.delete(t.key);
      else {
        g = buildTile(this.side.tile(t.tx, t.tz), this.side, this.kit);
        this.builds++;
      }
      g.visible = t.d - 20 < fogFar && (t.d - 20 < DETAIL || !this.distant.has(t.key));
      showDetail(g, t.d);
      this.group.add(g);
      this.shown.set(t.key, g);
      this.waiting--;
    }
    if (Number.isFinite(fogFar)) this.updateDistant(camera, fogFar, () => performance.now() - start < budgetMs);
  }

  /** The far country: built nearest first as the time allows, and shown wherever the tile isn't drawn in full. */
  private updateDistant(camera: THREE.Vector3, fogFar: number, time: () => boolean): void {
    for (const [key, t] of this.distant) {
      const d = this.distance(t.tx, t.tz, camera.x, camera.z);
      if (d < fogFar + 500) {
        t.group.visible = d < fogFar && !this.shown.get(key)?.visible;
        continue;
      }
      this.distant.delete(key);
      this.group.remove(t.group);
      dispose(t.group);
    }
    // In the towns' smoke, what can be seen of the country's all near enough to be drawn in full.
    if (fogFar <= DETAIL) return;
    const reach = fogFar + 150;
    const want: Array<{ key: string; tx: number; tz: number; d: number }> = [];
    for (let tx = Math.floor((camera.x - reach) / COUNTRY_TILE); tx * COUNTRY_TILE <= camera.x + reach; tx++) {
      for (let tz = Math.floor((camera.z - reach) / COUNTRY_TILE); tz * COUNTRY_TILE <= camera.z + reach; tz++) {
        const d = this.distance(tx, tz, camera.x, camera.z);
        const key = `${tx},${tz}`;
        if (d > reach || this.distant.has(key) || (d < DETAIL - 60 && this.known.has(key))) continue;
        want.push({ key, tx, tz, d });
      }
    }
    want.sort((a, b) => a.d - b.d);
    this.waiting += want.length;
    for (const t of want) {
      if (!time()) break;
      const group = buildDistant(t.tx, t.tz, this.side, this.kit);
      group.visible = t.d < fogFar && !this.shown.get(t.key)?.visible;
      this.group.add(group);
      this.distant.set(t.key, { group, tx: t.tx, tz: t.tz });
      this.waiting--;
    }
  }

  private retire(key: string, g: THREE.Group): void {
    this.group.remove(g);
    this.shown.delete(key);
    this.cache.set(key, g);
    while (this.cache.size > this.cacheSize) {
      const [oldest, old] = this.cache.entries().next().value as [string, THREE.Group];
      this.cache.delete(oldest);
      dispose(old);
    }
  }
}
