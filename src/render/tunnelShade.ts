import * as THREE from 'three/webgpu';
import { exp, float, max, mix, output, positionView, positionWorld, reference, select, smoothstep, texture, vec2, vec4 } from 'three/tsl';
import type { Terrain } from '../world';

/**
 * The dark inside the tunnels. Daylight only carries a little way in from
 * each mouth, and the air inside isn't lit to scatter it, so anything in a
 * bore darkens with its depth from the nearer mouth, and is hazed by the
 * fog only as far as the mouth, not through the dark beyond.
 *
 * Each tunnel gets a small map over its ground: how deep each spot lies
 * inside, along the bore, and the rails' height there. Materials of things
 * that stand or pass through tunnels (lining, track, trains, smoke) read it.
 * Lamps and the fire give their own light, so they're left bright.
 */

/** How far daylight carries into a tunnel: it falls to 1/e in this, m. */
const DAYLIGHT_REACH = 7;
/** What's left of it deep inside. */
const GLOOM = 0.02;
/** Half the bore's width, with a little over, m. */
const BORE_REACH = 5.5;
/** Height of the bore above the rails, with a little over, m. */
const BORE_HEIGHT = 9.5;
/** Metres per texel of the map. */
const CELL = 1;
const PAD = 4;

type FloatNode = THREE.Node<'float'>;

/** Worked out once: everything that asks reads the same maps. */
const depths = new WeakMap<Terrain, FloatNode>();

/** Depth inside the nearest tunnel of the fragment, m: 0 outside every bore. */
export function tunnelDepth(terrain: Terrain): FloatNode {
  const known = depths.get(terrain);
  if (known) return known;
  let depth: FloatNode = float(0);
  for (const t of terrain.bores) {
    // The bore's footprint, sampled along the line and across it.
    const spots: Array<{ x: number; z: number; depth: number; y: number }> = [];
    for (let c = t.c0; c <= t.c1; c += CELL / 2) {
      const p = t.line.at(c);
      const left = { x: Math.sin(p.heading), z: -Math.cos(p.heading) };
      for (let s = -BORE_REACH; s <= BORE_REACH; s += CELL / 2) {
        spots.push({ x: p.x + left.x * s, z: p.z + left.z * s, depth: Math.min(c - t.c0, t.c1 - c), y: p.y });
      }
    }
    const minX = Math.min(...spots.map((s) => s.x)) - PAD;
    const minZ = Math.min(...spots.map((s) => s.z)) - PAD;
    const w = Math.ceil((Math.max(...spots.map((s) => s.x)) + PAD - minX) / CELL);
    const h = Math.ceil((Math.max(...spots.map((s) => s.z)) + PAD - minZ) / CELL);
    const data = new Float32Array(w * h * 4);
    for (const s of spots) {
      const i = Math.floor((s.x - minX) / CELL);
      const j = Math.floor((s.z - minZ) / CELL);
      const k = (j * w + i) * 4;
      // Where the bore's footprint overlaps itself, the deeper wins.
      if (data[k + 3] === 1 && data[k]! >= s.depth) continue;
      data.set([s.depth, s.y, 0, 1], k);
    }
    const map = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
    map.magFilter = map.minFilter = THREE.NearestFilter;
    map.needsUpdate = true;
    const at = texture(map, positionWorld.xz.sub(vec2(minX, minZ)).div(vec2(w * CELL, h * CELL)));
    const inside = at.a.greaterThan(0.5).and(positionWorld.y.sub(at.g).lessThan(BORE_HEIGHT));
    depth = max(depth, select(inside, at.r, float(0)));
  }
  depths.set(terrain, depth);
  return depth;
}

/** Something that makes materials go dark inside the tunnels, taking over the fog for them. */
export type TunnelShade = (materials: Iterable<THREE.Material>) => void;

/**
 * Shading for the tunnels. Each material is shaded once, however often it's
 * passed. Plain three.js materials work too: the renderer copies every
 * property, the output and fog settings included, when it converts them.
 */
export function tunnelShade(terrain: Terrain, fog: THREE.Fog): TunnelShade {
  if (terrain.bores.length === 0) return () => {};
  const depth = tunnelDepth(terrain);
  const light = mix(float(GLOOM), float(1), exp(depth.negate().div(DAYLIGHT_REACH)));
  const through = max(positionView.z.negate().sub(depth), 0);
  const haze = smoothstep(reference('near', 'float', fog), reference('far', 'float', fog), through);
  const shaded = vec4(mix(output.rgb.mul(light), reference('color', 'color', fog), haze), output.a);
  const done = new WeakSet<THREE.Material>();
  return (materials) => {
    for (const m of materials) {
      if (done.has(m)) continue;
      done.add(m);
      const own = m as THREE.Material & { fog: boolean; outputNode: unknown };
      own.fog = false;
      own.outputNode = shaded;
    }
  };
}

const LIT = /^Mesh(Standard|Physical|Lambert|Phong)(Node)?Material$/;

/** The lit materials of everything under `root`: what should darken in a tunnel. Self-lit lamps and glows aren't. */
export function litMaterials(root: THREE.Object3D): Set<THREE.Material> {
  const out = new Set<THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (LIT.test(m.type)) out.add(m);
    }
  });
  return out;
}
