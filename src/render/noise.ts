import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { mulberry32 } from '../world/random';

/**
 * Smooth noise read from a small tiling texture rather than worked out in
 * the shader: a texture read is far cheaper than gradient noise, which costs
 * dozens of instructions a pixel and was most of the ground's cost.
 *
 * The texture holds three unrelated noises (red, green and blue), each
 * value noise of two octaves on a grid of PERIOD cells that wraps at its
 * edges. Read with `smoothNoise`, one cell is one unit of `at / size`, and
 * the values centre on 0 with roughly the spread of `mx_noise_float`.
 */
const PERIOD = 16;
const SIZE = 256;

let made: THREE.DataTexture | null = null;
function noiseTexture(): THREE.DataTexture {
  if (made) return made;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let channel = 0; channel < 3; channel++) {
    const rng = mulberry32(911 + channel * 37);
    const octave = (cells: number) => {
      const grid = Array.from({ length: cells * cells }, () => rng());
      const at = (i: number, j: number) => grid[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)]!;
      const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
      return (x: number, y: number) => {
        const u = (x / SIZE) * cells;
        const v = (y / SIZE) * cells;
        const i = Math.floor(u);
        const j = Math.floor(v);
        const fu = fade(u - i);
        const fv = fade(v - j);
        const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fu;
        const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fu;
        return top + (bottom - top) * fv;
      };
    };
    const coarse = octave(PERIOD);
    const fine = octave(PERIOD * 2);
    const values = new Float32Array(SIZE * SIZE);
    let lo = Infinity;
    let hi = -Infinity;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const v = coarse(x, y) + fine(x, y) * 0.4;
        values[y * SIZE + x] = v;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    for (let k = 0; k < values.length; k++) data[k * 4 + channel] = Math.round(((values[k]! - lo) / (hi - lo)) * 255);
  }
  for (let k = 0; k < SIZE * SIZE; k++) data[k * 4 + 3] = 255;
  made = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.needsUpdate = true;
  return made;
}

/**
 * Smooth noise at `at`, one cell every `size` units, from channel 0, 1 or 2;
 * about −0.7 to 0.7, centred on 0. It repeats every 16 cells.
 */
export function smoothNoise(at: THREE.Node<'vec2'>, size: number, channel: 0 | 1 | 2 = 0): THREE.Node<'float'> {
  const v = texture(noiseTexture(), at.div(size * PERIOD));
  return (channel === 0 ? v.r : channel === 1 ? v.g : v.b).sub(0.5).mul(1.4);
}
