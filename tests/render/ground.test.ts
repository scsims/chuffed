import type * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { createBranchGround } from '../../src/render/branchGround';
import { createBeckGround, createFieldTile, createTerrain, distantGround } from '../../src/render/terrainMesh';
import { poseAlong } from '../../src/sim';
import { Countryside, COUNTRY_TILE, generateNetwork, type RegionKind } from '../../src/world';

/** Over the rails' formation by more than this, ground would show through the ballast, m. */
const OVER = 0.12;
const CELL = 10;

// (Seed 1930's hill at the end of the coast line had the country's distant ground over the rails, and seed 7's wakes branch its verge over a curve parting from it.)
it.each<[RegionKind, number]>([['coast', 1930], ['coast', 1934], ['mill', 1930], ['mill', 42], ['wakes', 7]])('no ground is drawn over the track, near or far off (%s %i)', (region, seed) => {
  const n = generateNetwork(seed, region);
  const { terrain } = n;
  const fields = new Countryside(terrain, seed ^ 0xf1e1d);
  const rails = new Map<string, Array<{ x: number; y: number; z: number }>>();
  const tiles = new Set<string>();
  for (const seg of n.track.segments) {
    for (let s = 0; s <= seg.length; s += 2.5) {
      const p = poseAlong(seg.geometry, s);
      if (terrain.underground(p.x, p.y, p.z)) continue;
      for (const t of [-1.2, 0, 1.2]) {
        const q = { x: p.x + Math.sin(p.heading) * t, y: p.y, z: p.z - Math.cos(p.heading) * t };
        const key = `${Math.floor(q.x / CELL)},${Math.floor(q.z / CELL)}`;
        rails.set(key, [...(rails.get(key) ?? []), q]);
      }
      tiles.add(`${Math.floor(p.x / COUNTRY_TILE)},${Math.floor(p.z / COUNTRY_TILE)}`);
    }
  }
  const drawn: Array<[string, THREE.BufferGeometry]> = [];
  for (const g of [createTerrain(terrain, fields).group, createBranchGround(n), createBeckGround(terrain, fields)]) {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !/tunnel|portal/.test(m.name)) drawn.push([m.name, m.geometry]);
    });
  }
  for (const key of tiles) {
    const [tx, tz] = key.split(',').map(Number) as [number, number];
    const near = createFieldTile(fields, tx, tz);
    if (near) drawn.push([`near ${key}`, near.geometry]);
    const far = distantGround(fields, tx, tz);
    if (far) drawn.push([`distant ${key}`, far]);
  }
  let worst = { y: 0, at: '' };
  for (const [name, g] of drawn) {
    const p = g.getAttribute('position').array;
    const index = g.getIndex()?.array;
    const count = index ? index.length : p.length / 3;
    for (let i = 0; i < count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => (index ? index[i + k]! : i + k) * 3) as [number, number, number];
      const [ax, az, bx, bz, cx, cz] = [p[a]!, p[a + 2]!, p[b]!, p[b + 2]!, p[c]!, p[c + 2]!];
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-6) continue;
      for (let u = Math.floor(Math.min(ax, bx, cx) / CELL); u <= Math.floor(Math.max(ax, bx, cx) / CELL); u++) {
        for (let v = Math.floor(Math.min(az, bz, cz) / CELL); v <= Math.floor(Math.max(az, bz, cz) / CELL); v++) {
          for (const q of rails.get(`${u},${v}`) ?? []) {
            const wb = ((q.x - ax) * (cz - az) - (cx - ax) * (q.z - az)) / area;
            const wc = ((bx - ax) * (q.z - az) - (q.x - ax) * (bz - az)) / area;
            if (wb < 0 || wc < 0 || wb + wc > 1) continue;
            const y = p[a + 1]! + wb * (p[b + 1]! - p[a + 1]!) + wc * (p[c + 1]! - p[a + 1]!) - q.y;
            if (y > worst.y) worst = { y, at: `${name} at ${q.x.toFixed(0)}, ${q.z.toFixed(0)}` };
          }
        }
      }
    }
  }
  expect(worst.y, worst.at).toBeLessThan(OVER);
}, 60_000);
