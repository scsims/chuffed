import * as THREE from 'three/webgpu';
import { abs, float, fract, mix, normalWorld, positionWorld, smoothstep, texture, uv, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import { smoothNoise } from './noise';
import type { WindowRect } from './lighting';

/**
 * Dirt on a town's buildings, laid over their facade textures in the
 * shader, in world space, so it doesn't repeat with the bricks:
 *
 * - soot in broad uneven patches across a wall, and heavier higher up,
 *   where the chimney smoke hangs;
 * - streaks where rain has run down the soot;
 * - a dark stain under every window sill, washed down from it;
 * - the foot of the wall darker still, from splashing and rising damp.
 */
export function grime(window: WindowRect | null) {
  const p = positionWorld;
  // Along the wall: whichever horizontal direction the wall runs.
  const n = normalWorld;
  const along = p.x.mul(abs(n.z)).add(p.z.mul(abs(n.x)));
  const patches = smoothNoise(vec2(along.add(p.x.add(p.z).mul(0.2)), p.y.mul(1.5)), 16.7, 0).mul(0.5).add(0.5);
  const soot = float(1).sub(smoothstep(0.25, 0.8, patches).mul(0.5)).sub(smoothstep(5, 24, p.y).mul(0.22));
  const streaks = smoothNoise(vec2(along, p.y.mul(0.044)), 0.625, 1).mul(0.5).add(0.5);
  const streaked = float(1).sub(smoothstep(0.45, 0.85, streaks).mul(0.45));
  const foot = float(1).sub(float(1).sub(smoothstep(0.2, 1.3, p.y)).mul(0.45));
  let f = soot.mul(streaked).mul(foot);
  if (window) {
    // Below each window: a stain as wide as the sill, fading down the tile.
    const t = fract(uv());
    const inX = smoothstep(window.x0 - 0.04, window.x0 + 0.02, t.x).mul(smoothstep(window.x1 + 0.04, window.x1 - 0.02, t.x));
    const below = smoothstep(window.y0 - 0.45, window.y0, t.y).mul(smoothstep(window.y0 + 0.001, window.y0 - 0.02, t.y));
    f = f.mul(float(1).sub(inX.mul(below).mul(0.6)));
  }
  return f;
}

/**
 * A facade material's colour: its texture, tinted per building, dirtied.
 * With `frames`, the window frames are repainted: `mask` is white where the
 * paint goes. `dirt`, how much of the soot there is: a house limewashed every spring has little.
 */
export function grimyColour(map: THREE.Texture, window: WindowRect | null, frames?: { mask: THREE.Texture; colour: THREE.Node<'vec3'> }, dirt = 1) {
  const tile = texture(map, uv());
  // (The lintel's shadow stays on the top of the frame.)
  const base = frames ? vec4(mix(tile.rgb, frames.colour, texture(frames.mask, uv()).r.mul(0.92)), tile.a) : tile;
  const g = dirt === 1 ? grime(window) : mix(float(1), grime(window), dirt);
  // Soot doesn't only darken: it turns brick and stone towards a brown-black.
  const sooted = mix(base.rgb, vec3(0.03, 0.025, 0.02), float(1).sub(g).mul(0.6));
  return vec4(sooted.mul(vertexColor().rgb).mul(g.mul(0.5).add(0.5)), base.a);
}
