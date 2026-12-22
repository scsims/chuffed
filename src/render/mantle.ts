import * as THREE from 'three/webgpu';
import { diffuseColor, exp, faceDirection, float, mix, normalWorldGeometry, positionWorld, renderGroup, select, smoothstep, uniform, vec3 } from 'three/tsl';
import type { Terrain } from '../world';
import { smoothNoise } from './noise';
import { tunnelDepth } from './tunnelShade';

/**
 * Snow and frost lying on things: laid over the colour of whatever faces
 * up, in drifts and patches as it's thin, thicker on the high ground; and
 * none under a roof or in a tunnel. The rails are never given any: the
 * trains sweep them clear.
 */

/** How thick the snow lies, 0 to 1; how much more on the tops; and how white the frost is. */
// (In the uniforms every material shares: a plain one, that hasn't itself changed, isn't sent its own again.)
const shared = () => uniform(0).setGroup(renderGroup);
export const lying = { snow: shared(), tops: shared(), frost: shared() };

/** A roof over something, level with the world's axes: where, and how high. */
export interface Roofed {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

/** The snow line comes in between these, m. */
const TOPS = { from: 18, to: 55 };

export type Mantle = (materials: Iterable<THREE.Material>, amount?: number, tunnels?: boolean) => void;

type Own = THREE.Material & { setupDiffuseColor: unknown; mantle?: string };

export function createMantle(terrain: Terrain, roofs: Roofed[]): Mantle {
  let open: THREE.Node<'float'> = float(1);
  const { x, y, z } = positionWorld;
  for (const r of roofs) open = select(x.greaterThan(r.minX).and(x.lessThan(r.maxX)).and(z.greaterThan(r.minZ)).and(z.lessThan(r.maxZ)).and(y.lessThan(r.y)), float(0), open);
  const drifts = smoothNoise(positionWorld.xz, 7).mul(0.6).add(smoothNoise(positionWorld.xz, 1.3, 1).mul(0.4)).add(0.5);
  const depth = lying.snow.max(lying.tops.mul(smoothstep(TOPS.from, TOPS.to, y)));
  // Up to a third of the ground through at half a fall, and none under a whole one.
  const cover = smoothstep(float(1.15).sub(depth.mul(1.35)), float(1.45).sub(depth.mul(1.35)), drifts).mul(smoothstep(0, 0.1, depth));
  const up = smoothstep(0.45, 0.8, normalWorldGeometry.y.mul(faceDirection));
  const rime = lying.frost.mul(drifts.mul(0.35).add(0.25));
  const inside = terrain.bores.length ? exp(tunnelDepth(terrain).negate()) : float(1);
  const done = new WeakSet<THREE.Material>();
  return (materials, amount = 1, tunnels = false) => {
    const here = tunnels ? open.mul(inside) : open;
    for (const m of materials) {
      if (done.has(m) || m.transparent) continue;
      done.add(m);
      const own = m as Own;
      // Grass and twigs painted on cards take it on both sides alike.
      const card = m.alphaTest > 0;
      // (Plain materials too: the renderer copies this with everything else when it converts them.)
      own.setupDiffuseColor = function (this: THREE.NodeMaterial, builder: THREE.NodeBuilder) {
        THREE.NodeMaterial.prototype.setupDiffuseColor.call(this, builder);
        const white = cover.max(rime).mul(here).mul(card ? 1 : up).mul(amount);
        diffuseColor.rgb.assign(mix(diffuseColor.rgb, vec3(0.77, 0.85, 0.98), white));
      };
      // For the renderer to know it from the same material without.
      own.mantle = `${amount}${tunnels}`;
    }
  };
}
