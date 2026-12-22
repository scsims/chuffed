import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, float, Fn, If, log2, max, mix, normalWorldGeometry, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import { SMALL_YARD, yardGround, yardToWorld, type Pose, type SmallYard } from '../sim';
import { mulberry32, range, type Rng } from '../world/random';
import type { GroundTone, WorksGround } from '../world/worksGround';
import { smoothNoise } from './noise';
import { normalMap } from './surfaceDetail';

/**
 * What the railway stands on: the general ground of the city, the stone
 * ballast of the running lines, and the ash, mud and oil of a goods yard.
 *
 * The small tiling textures are painted on canvases and sampled in world
 * metres (so neighbouring pieces of track or ground always agree, and
 * overlapping pieces show the same stones). Each is read twice, once
 * turned, rescaled and shifted, and smooth noise picks between the two from
 * place to place, so the repeats don't line up into a grid; a coarse blotch
 * texture and a noise in brightness vary it further.
 *
 * The stones are painted once more as a height map, turned into a normal
 * map, so each catches the light; it's read the same two ways as the colour.
 * Every ground material darkens and takes a shine as the rain sets in,
 * through one shared `groundWetness` uniform.
 */

/** 0 dry, 1 soaked: set by the weather. */
export const groundWetness = uniform(0);
/** The sky's colour now, for standing water to show. */
export const skyInWater = uniform(new THREE.Color(0xb4b9b7));

const wetDarkening = (amount: number) => float(1).sub(groundWetness.mul(amount));

// ---- Tiling textures -----------------------------------------------------------

type Paint = (ctx: CanvasRenderingContext2D, size: number, rng: Rng) => void;

function tiling(size: number, seed: number, colour: boolean, paint: Paint): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  paint(ctx, size, mulberry32(seed));
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Draw something at (x, y) and again wherever it would wrap across the tile's edges. */
function wrapped(size: number, x: number, y: number, reach: number, draw: (x: number, y: number) => void): void {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      const px = x + dx;
      const py = y + dy;
      if (px + reach < 0 || px - reach > size || py + reach < 0 || py - reach > size) continue;
      draw(px, py);
    }
  }
}

const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** An irregular stone: where it lies on the tile, its size, outline and colour. */
interface Stone {
  x: number;
  y: number;
  r: number;
  pts: Array<readonly [number, number]>;
  c: [number, number, number];
}

function stone(rng: Rng, x: number, y: number, r: number, c: [number, number, number]): Stone {
  const sides = 5 + Math.floor(rng() * 3);
  const turn = rng() * Math.PI * 2;
  const pts = Array.from({ length: sides }, (_, i) => {
    const a = turn + (i / sides) * Math.PI * 2;
    const k = r * range(rng, 0.65, 1.1);
    return [Math.cos(a) * k, Math.sin(a) * k] as const;
  });
  return { x, y, r, pts, c };
}

function outline(ctx: CanvasRenderingContext2D, s: Stone, x: number, y: number, scale = 1): void {
  ctx.beginPath();
  s.pts.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x + px * scale, y + py * scale));
  ctx.closePath();
}

/** A stone in colour, lit from the upper left, at (x, y). */
function paintStone(ctx: CanvasRenderingContext2D, s: Stone, x: number, y: number): void {
  outline(ctx, s, x + s.r * 0.25, y + s.r * 0.3);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fill();
  outline(ctx, s, x, y);
  ctx.fillStyle = rgb(...s.c);
  ctx.fill();
  outline(ctx, s, x - s.r * 0.22, y - s.r * 0.25, 0.55);
  ctx.fillStyle = 'rgba(255,250,240,0.16)';
  ctx.fill();
}

/** A stone as height: domed, highest a little off its middle, standing `top` (0–1) proud. */
function raiseStone(ctx: CanvasRenderingContext2D, s: Stone, x: number, y: number, base: number, top: number): void {
  const g = ctx.createRadialGradient(x - s.r * 0.15, y - s.r * 0.15, 0, x, y, s.r * 1.1);
  const hi = Math.round(base + (255 - base) * top);
  g.addColorStop(0, rgb(hi, hi, hi));
  g.addColorStop(0.7, rgb((hi + base) / 2, (hi + base) / 2, (hi + base) / 2));
  g.addColorStop(1, rgb(base + 8, base + 8, base + 8));
  outline(ctx, s, x, y);
  ctx.fillStyle = g;
  ctx.fill();
}

/** Every stone, and its copies across the tile's edges. */
function eachStone(size: number, stones: Stone[], draw: (s: Stone, x: number, y: number) => void): void {
  for (const st of stones) wrapped(size, st.x, st.y, st.r * 1.5, (x, y) => draw(st, x, y));
}

/** Fine grit as height: tiny bumps everywhere. */
function grit(ctx: CanvasRenderingContext2D, size: number, rng: Rng, count: number, spread: number): void {
  for (let i = 0; i < count; i++) {
    const l = 128 + range(rng, -spread, spread);
    ctx.fillStyle = rgb(l, l, l, 0.6);
    const s = range(rng, 1, 2.5);
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/** A ground surface: its colour tile, and the relief of the same stones as a normal map and as heights. */
interface Surface {
  colour: THREE.CanvasTexture;
  relief: THREE.CanvasTexture;
  height: THREE.CanvasTexture;
}

/** The relief painted by `paint` (white high), as a normal map and as the heights themselves. */
function relief(size: number, strength: number, paint: (ctx: CanvasRenderingContext2D) => void): { relief: THREE.CanvasTexture; height: THREE.CanvasTexture } {
  const normal = normalMap(size, size, strength, paint);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  // The same again, kept as heights (painted on mid grey, as the normal map's is).
  const height = tiling(size, 0, false, (ctx) => {
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, size, size);
    paint(ctx);
  });
  return { relief: normal, height };
}

function speckle(ctx: CanvasRenderingContext2D, size: number, rng: Rng, count: number, colours: Array<[number, number, number]>, alpha: [number, number], px: [number, number] = [1, 2]): void {
  for (let i = 0; i < count; i++) {
    const c = colours[Math.floor(rng() * colours.length)]!;
    ctx.fillStyle = rgb(...c, range(rng, ...alpha));
    const s = range(rng, ...px);
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/** Main-line ballast: broken stone, a tile of 1.2 m. */
const BALLAST_TILE = 1.2;
const ballastSurface = (() => {
  let t: Surface | null = null;
  return (): Surface => {
    if (t) return t;
    const stones: Stone[] = [];
    const colour = tiling(256, 11, true, (ctx, size, rng) => {
      ctx.fillStyle = rgb(70, 67, 62);
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 1300; i++) {
        const l = range(rng, 92, 150);
        const kind = rng();
        const c: [number, number, number] =
          kind < 0.08 ? [l * 0.85, l * 0.66, l * 0.52] : kind < 0.2 ? [l * 0.55, l * 0.54, l * 0.52] : [l, l * 0.98, l * 0.94];
        stones.push(stone(rng, rng() * size, rng() * size, range(rng, 3.5, 7), c));
      }
      eachStone(size, stones, (st, x, y) => paintStone(ctx, st, x, y));
      // Fines and dirt between the stones.
      speckle(ctx, size, rng, 1500, [[40, 36, 32], [95, 75, 58], [150, 146, 138]], [0.15, 0.5]);
    });
    // Each stone stands up out of the fines between them.
    const bumps = relief(256, 8, (ctx) => {
      ctx.fillStyle = rgb(50, 50, 50);
      ctx.fillRect(0, 0, 256, 256);
      eachStone(256, stones, (st, x, y) => raiseStone(ctx, st, x, y, 60, 0.75));
    });
    return (t = { colour, ...bumps });
  };
})();

/** Ash and cinders, as yards were surfaced: a tile of 2 m. */
const ASH_TILE = 2;
const ashSurface = (() => {
  let t: Surface | null = null;
  return (): Surface => {
    if (t) return t;
    const stones: Stone[] = [];
    const colour = tiling(256, 23, true, (ctx, size, rng) => {
      ctx.fillStyle = rgb(72, 69, 65);
      ctx.fillRect(0, 0, size, size);
      speckle(ctx, size, rng, 9000, [[38, 36, 33], [60, 56, 52], [120, 92, 74], [140, 136, 128], [170, 166, 158]], [0.25, 0.7]);
      for (let i = 0; i < 160; i++) {
        const l = range(rng, 40, 110);
        const c: [number, number, number] = rng() < 0.4 ? [l * 1.15, l * 0.85, l * 0.7] : [l, l * 0.97, l * 0.93];
        stones.push(stone(rng, rng() * size, rng() * size, range(rng, 1.5, 4), c));
      }
      eachStone(size, stones, (st, x, y) => paintStone(ctx, st, x, y));
    });
    // Trodden cinders: a fine grit, with clinker standing out of it.
    const bumps = relief(256, 7, (ctx) => {
      grit(ctx, 256, mulberry32(24), 7000, 60);
      eachStone(256, stones, (st, x, y) => raiseStone(ctx, st, x, y, 128, 0.5));
    });
    return (t = { colour, ...bumps });
  };
})();

/** Trodden earth and grit, with the odd tuft of grass: a tile of 3 m. */
const EARTH_TILE = 3;
const earthSurface = (() => {
  let t: Surface | null = null;
  return (): Surface => {
    if (t) return t;
    const pebbles: Stone[] = [];
    const colour = tiling(256, 37, true, (ctx, size, rng) => {
      ctx.fillStyle = rgb(94, 84, 66);
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 70; i++) {
        const r = range(rng, 10, 40);
        const c = rng() < 0.5 ? [60, 55, 46] : [110, 100, 82];
        wrapped(size, rng() * size, rng() * size, r, (x, y) => {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, rgb(c[0]!, c[1]!, c[2]!, 0.35));
          g.addColorStop(1, rgb(c[0]!, c[1]!, c[2]!, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
      speckle(ctx, size, rng, 5000, [[45, 40, 34], [120, 110, 92], [140, 134, 120], [70, 62, 52]], [0.2, 0.6]);
      for (let i = 0; i < 90; i++) {
        const r = range(rng, 1, 2.5);
        const l = range(rng, 80, 140);
        pebbles.push(stone(rng, rng() * size, rng() * size, r, [l, l * 0.96, l * 0.9]));
      }
      eachStone(size, pebbles, (st, x, y) => paintStone(ctx, st, x, y));
      // Sooty grass, in tufts.
      ctx.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        const cx = rng() * size;
        const cy = rng() * size;
        for (let j = 0; j < 14; j++) {
          const x = cx + range(rng, -6, 6);
          const y = cy + range(rng, -6, 6);
          const a = range(rng, -0.6, 0.6) - Math.PI / 2;
          const len = range(rng, 3, 7);
          ctx.strokeStyle = rgb(range(rng, 62, 92), range(rng, 74, 100), range(rng, 40, 52), 0.8);
          wrapped(size, x, y, len, (px, py) => {
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
            ctx.stroke();
          });
        }
      }
    });
    // Trodden earth: a gentle unevenness, grit, and the pebbles in it.
    const bumps = relief(256, 4, (ctx) => {
      const rng = mulberry32(38);
      for (let i = 0; i < 50; i++) {
        const r = range(rng, 12, 40);
        const l = rng() < 0.5 ? 100 : 156;
        wrapped(256, rng() * 256, rng() * 256, r, (x, y) => {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, rgb(l, l, l, 0.5));
          g.addColorStop(1, rgb(l, l, l, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
      grit(ctx, 256, rng, 3000, 40);
      eachStone(256, pebbles, (st, x, y) => raiseStone(ctx, st, x, y, 128, 0.45));
    });
    return (t = { colour, ...bumps });
  };
})();

/** Broad patches of tint to break up the repeats: 128 grey is no change; a tile of 90 m. */
const BLOTCH_TILE = 90;
const blotchTexture = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () =>
    (t ??= tiling(256, 51, false, (ctx, size, rng) => {
      ctx.fillStyle = rgb(128, 128, 128);
      ctx.fillRect(0, 0, size, size);
      const tints = [[96, 96, 96], [150, 128, 104], [112, 128, 100], [156, 152, 144], [104, 100, 96]];
      for (let i = 0; i < 140; i++) {
        const c = tints[Math.floor(rng() * tints.length)]!;
        const r = range(rng, 8, 40);
        wrapped(size, rng() * size, rng() * size, r, (x, y) => {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, rgb(c[0]!, c[1]!, c[2]!, 0.55));
          g.addColorStop(1, rgb(c[0]!, c[1]!, c[2]!, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
    }));
})();

const sampleWorld = (t: THREE.Texture, tile: number) => texture(t, positionWorld.xz.div(tile));
const blotch = () => sampleWorld(blotchTexture(), BLOTCH_TILE).rgb.mul(2);

/** The second reading of a tile: turned by this, rescaled and shifted. */
const TURN = 0.71;
const SQUASH = 0.83;
const SHIFT = vec2(0.37, 0.61);
const [COS, SIN] = [Math.cos(TURN), Math.sin(TURN)];

/** Where a world-tiled texture is read at `at` (world x, z), the two ways, and how much of the second to take there. */
function twoWays(tile: number, at: Vec2Node = positionWorld.xz) {
  const p = at.div(tile);
  const q = vec2(p.x.mul(COS).sub(p.y.mul(SIN)), p.x.mul(SIN).add(p.y.mul(COS))).mul(SQUASH).add(SHIFT);
  return { p, q };
}

/** Which reading of a tile shows where: patches a few tiles across, with soft edges between. */
const secondReading = (tile: number) => smoothstep(-0.18, 0.18, smoothNoise(positionWorld.xz, tile * 3.3, 0));

type Vec2Node = THREE.Node<'vec2'>;

/** How the relief is drawn: how deep it goes, and over what heights the hollows darken. */
interface Depth {
  /** Metres from the highest to the lowest of the tile. */
  metres: number;
  /** Heights (0–1) below which the hollows are darkest, and above which they aren't darkened. */
  hollow: [number, number];
  /** How dark the deepest hollows go, 0–1. */
  shade: number;
}

/**
 * A surface's colour and normal, read with depth. The ground is drawn as if
 * the tops of the stones were its surface: each point looks down the line of
 * sight to where the ray would really meet the stones (three steps of
 * parallax), so close by the stones stand up and shift against each other as
 * you move. The hollows between them are darker, as little of the sky gets
 * in; and the relief's normal tilts the light.
 *
 * `amount` scales it all down, for oil-soaked ballast or a flat puddle.
 */
function surfaceShading(s: Surface, tile: number, depth: Depth, amount: number | THREE.Node<'float'> = 1) {
  const toEye = cameraPosition.sub(positionWorld);
  const view = toEye.normalize();
  // Past a few tens of metres a step of millimetres is less than a pixel:
  // the parallax fades out from NEAR to FAR, and beyond that isn't worked out at all.
  const distance = toEye.length();
  const near = smoothstep(PARALLAX_FAR, PARALLAX_NEAR, distance);
  // A step down the line of sight per metre of depth, in x and z; kept short at grazing angles.
  const step = view.xz.div(max(view.y, 0.55)).negate().mul(float(depth.metres).mul(amount).mul(near));
  // The patches are metres across and the parallax shifts by centimetres, so
  // which reading shows is settled once, where the ray enters.
  const second = secondReading(tile);
  // Within the branch below the GPU can't tell how finely to read (it left a hairline all round where the branch ends), so it's told.
  const detail = log2(max(distance.mul(256 / tile / 1100), 1));
  const heightAt = (at: Vec2Node) => {
    const w = twoWays(tile, at);
    return mix(texture(s.height, w.p).level(detail).r, texture(s.height, w.q).level(detail).r, second);
  };
  const at = Fn(() => {
    const at = positionWorld.xz.toVar();
    // A real branch: the GPU skips the reads for the whole of the distant ground.
    If(distance.lessThan(PARALLAX_FAR), () => {
      for (let i = 0; i < 3; i++) at.assign(positionWorld.xz.add(step.mul(float(1).sub(heightAt(at)))));
    });
    return at;
  })() as unknown as Vec2Node;
  const { p, q } = twoWays(tile, at);
  const h = mix(texture(s.height, p).r, texture(s.height, q).r, second);

  const dapple = smoothNoise(positionWorld.xz, 7, 1).mul(0.12).add(1);
  const hollow = mix(float(1 - depth.shade), float(1), smoothstep(depth.hollow[0], depth.hollow[1], h));
  const cavity = mix(float(1), hollow, amount);
  const colour = mix(texture(s.colour, p), texture(s.colour, q), second).rgb.mul(dapple).mul(cavity);

  // The normal map's slopes run along the world's x and z (as the tile is
  // laid), so they tilt the ground's own normal directly; the second
  // reading's slopes are turned back to match.
  const a = texture(s.relief, p).xy.mul(2).sub(1);
  const b = texture(s.relief, q).xy.mul(2).sub(1);
  const back = vec2(b.x.mul(COS).add(b.y.mul(SIN)), b.y.mul(COS).sub(b.x.mul(SIN))).mul(SQUASH);
  const slope = mix(a, back, second).mul(amount);
  const world = normalWorldGeometry.add(vec3(slope.x, 0, slope.y)).normalize();
  const normal = cameraViewMatrix.mul(vec4(world, 0)).xyz.normalize();
  return { colour, normal };
}

/** Within this many metres the parallax is drawn in full; past the second, not at all. */
const PARALLAX_NEAR = 20;
const PARALLAX_FAR = 30;

/** Ballast: stones a few centimetres deep, the fines between them in shadow. */
const BALLAST_DEPTH: Depth = { metres: 0.022, hollow: [0.22, 0.6], shade: 0.5 };
/** Ash: grit and clinker, shallow. */
const ASH_DEPTH: Depth = { metres: 0.016, hollow: [0.38, 0.62], shade: 0.5 };
/** Earth: gentle unevenness and pebbles. */
const EARTH_DEPTH: Depth = { metres: 0.012, hollow: [0.3, 0.6], shade: 0.25 };

// ---- Materials -----------------------------------------------------------------

/** The open ground of the city. */
export function createGroundMaterial(): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial();
  const earth = surfaceShading(earthSurface(), EARTH_TILE, EARTH_DEPTH);
  m.colorNode = earth.colour.mul(blotch()).mul(wetDarkening(0.38));
  m.normalNode = earth.normal;
  m.roughnessNode = mix(float(1), float(0.4), groundWetness);
  return m;
}

/** Stone ballast; vertex colours stain it with oil and rust along the track. */
export function createBallastMaterial(): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
  const ballast = ballastSurface();
  // Oil dropped in the four-foot (where the vertex colour is darkest), in
  // patches: blacker there, and a dull sheen on it.
  const oil = smoothstep(0.7, 0.45, vertexColor().r);
  const drips = smoothstep(0.05, 0.5, smoothNoise(positionWorld.xz, 1 / 0.9, 2)).mul(oil);
  // Oil fills the gaps between the stones.
  const stones = surfaceShading(ballast, BALLAST_TILE, BALLAST_DEPTH, float(1).sub(drips.mul(0.6)));
  m.colorNode = stones.colour.mul(blotch()).mul(wetDarkening(0.35)).mul(float(1).sub(drips.mul(0.55)));
  m.normalNode = stones.normal;
  m.roughnessNode = mix(float(0.95), float(0.45), groundWetness).sub(drips.mul(0.35));
  m.name = 'ballast';
  return m;
}

/** Sleepers: creosoted timber, the grain along the sleeper; tinted per instance. */
export function createSleeperMaterial(): THREE.Material {
  const grain = tiling(64, 67, true, (ctx, size, rng) => {
    ctx.fillStyle = rgb(150, 138, 124);
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 40; i++) {
      const x = rng() * size;
      ctx.fillStyle = rgb(range(rng, 60, 110), range(rng, 55, 95), range(rng, 50, 80), range(rng, 0.2, 0.6));
      ctx.fillRect(x, 0, range(rng, 0.5, 2), size);
    }
    // Splits and chair plates' rust.
    speckle(ctx, size, rng, 200, [[40, 34, 30], [110, 70, 45]], [0.3, 0.7]);
  });
  // Relief: the grain's ridges and furrows down the length, splits opening
  // along it, and the adze marks where the chairs sit.
  const relief = normalMap(64, 512, 2.5, (ctx, w, h) => {
    const rng = mulberry32(0x5eed);
    for (let i = 0; i < 70; i++) {
      const x = rng() * w;
      const v = range(rng, 90, 170);
      ctx.fillStyle = rgb(v, v, v, range(rng, 0.3, 0.7));
      ctx.fillRect(x, 0, range(rng, 0.6, 2.2), h);
    }
    for (let i = 0; i < 9; i++) {
      // A shake or split: dark, a few pixels wide, running some way along.
      const x = rng() * w;
      const y = rng() * h;
      const len = range(rng, 40, 220);
      ctx.fillStyle = rgb(20, 20, 20, 0.9);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + range(rng, -1.5, 1.5), y + len / 2);
      ctx.lineTo(x, y + len);
      ctx.lineTo(x + 0.8, y + len / 2);
      ctx.closePath();
      ctx.fill();
    }
    // Worn hollows under the chairs, a fifth of the way in from each end.
    for (const at of [0.21, 0.79]) {
      const g = ctx.createLinearGradient(0, h * (at - 0.08), 0, h * (at + 0.08));
      g.addColorStop(0, 'rgba(100,100,100,0)');
      g.addColorStop(0.5, 'rgba(90,90,90,0.6)');
      g.addColorStop(1, 'rgba(100,100,100,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, h * (at - 0.08), w, h * 0.16);
    }
  });
  relief.wrapS = relief.wrapT = THREE.ClampToEdgeWrapping;
  const m = new THREE.MeshStandardNodeMaterial({ map: grain, normalMap: relief, normalScale: new THREE.Vector2(1, 1), roughness: 0.95 });
  m.name = 'sleepers';
  return m;
}

// ---- The yard's ground ---------------------------------------------------------

/** Ash surface height in the body of the yard, above formation: the sleepers stand a little proud. */
const YARD_SURFACE = 0.13;
const YARD_PPM = 6; // texture pixels per metre
const GRID = { x: 2, z: 0.5 }; // mesh spacing, m

interface Puddle {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

/**
 * A goods yard's ground: ash rolled flush with the sleepers, stained black
 * along the roads, oil where engines stand, a muddy rutted cart road along
 * the far side, and puddles. `paths` are the yard's tracks (sampled poses),
 * whose own ballast is left off: the ash is their ballast.
 */
export function createYardGround(frame: SmallYard['frame'], paths: Pose[][], seed: number): THREE.Mesh {
  const rng = mulberry32(seed);
  const size = frame.size ?? SMALL_YARD;
  // A marshalling yard has no cart road: its roads run out to its fence.
  const goods = size.roads <= 4;
  const { x0, x1, z0, z1 } = yardGround(size);
  // The texture no wider than the GPU will take: a marshalling yard's is coarser.
  const PPM = Math.min(YARD_PPM, 4096 / (x1 - x0));
  /** How many of a scatter: as many to the square metre as in a small yard. */
  const many = (n: number) => Math.round((n * (x1 - x0) * (z1 - z0)) / (442 * 33.4));
  const W = x1 - x0;
  const H = z1 - z0;
  const c = Math.cos(frame.heading);
  const s = Math.sin(frame.heading);
  const toFrame = (p: { x: number; z: number }) => {
    const dx = p.x - frame.x;
    const dz = p.z - frame.z;
    return { x: dx * c + dz * s, z: dx * s - dz * c };
  };
  const tracks = paths.map((path) => path.map(toFrame));

  // A ragged edge, shared by the height and the texture's coverage.
  const ph = Array.from({ length: 4 }, () => rng() * Math.PI * 2);
  const edge = (x: number, z: number) => {
    const d = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    const wobble = 0.7 * Math.sin(x * 0.29 + ph[0]!) + 0.4 * Math.sin(x * 1.07 + ph[1]!) + 0.5 * Math.sin(z * 0.83 + ph[2]!) + 0.3 * Math.sin((x + z) * 2.3 + ph[3]!);
    return d + wobble - 1.2;
  };
  const smooth = (e0: number, e1: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  // From the yard's end, where the lane comes in from the level crossing, to the buffers.
  const CART_ROAD = goods ? { z0: 16.5, z1: 21, x0, x1: 262 } : { z0: 0, z1: 0, x0: 0, x1: 0 };
  const puddles: Puddle[] = [];
  for (let i = 0; i < (goods ? 34 : 0); i++) {
    puddles.push({ x: range(rng, CART_ROAD.x0, CART_ROAD.x1), z: range(rng, CART_ROAD.z0 + 0.6, CART_ROAD.z1 - 0.6), rx: range(rng, 0.8, 3), rz: range(rng, 0.4, 1.1) });
  }
  for (let i = 0; i < many(26); i++) {
    puddles.push({ x: range(rng, x0 + 8, x1 - 8), z: range(rng, z0 + 3, z1 - 3), rx: range(rng, 0.5, 2), rz: range(rng, 0.3, 0.9) });
  }

  const heightAt = (x: number, z: number) => {
    let h = YARD_SURFACE * smooth(0, 2.2, edge(x, z));
    h += 0.008 * Math.sin(x * 0.7 + z * 1.9) * Math.sin(z * 0.5 - x * 0.31);
    for (const p of puddles) {
      const q = ((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2;
      if (q < 1.5) h -= 0.035 * Math.max(0, 1 - q / 1.5);
    }
    // Ruts in the cart road.
    if (x > CART_ROAD.x0 && x < CART_ROAD.x1) {
      for (const rz of [18.1, 19.6]) h -= 0.03 * Math.exp(-(((z - rz) / 0.18) ** 2));
    }
    return h;
  };

  // ---- Painting, in the yard's frame: canvas x along the yard, y across it.
  const cw = Math.round(W * PPM);
  const ch = Math.round(H * PPM);
  const look = document.createElement('canvas');
  look.width = cw;
  look.height = ch;
  const ctx = look.getContext('2d')!;
  const rough = document.createElement('canvas');
  rough.width = cw;
  rough.height = ch;
  const rtx = rough.getContext('2d')!;
  const X = (x: number) => (x - x0) * PPM;
  const Z = (z: number) => (z - z0) * PPM;
  const M = (m: number) => m * PPM;

  ctx.fillStyle = rgb(128, 128, 128);
  ctx.fillRect(0, 0, cw, ch);
  rtx.fillStyle = rgb(232, 232, 232);
  rtx.fillRect(0, 0, cw, ch);

  const blob = (target: CanvasRenderingContext2D, x: number, z: number, r: number, col: string, colEdge: string) => {
    const g = target.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), M(r));
    g.addColorStop(0, col);
    g.addColorStop(1, colEdge);
    target.fillStyle = g;
    target.fillRect(X(x) - M(r), Z(z) - M(r), M(r) * 2, M(r) * 2);
  };

  // Broad patches: mud, darker and lighter ash.
  for (let i = 0; i < many(110); i++) {
    const x = range(rng, x0, x1);
    const z = range(rng, z0, z1);
    const r = range(rng, 2, 10);
    const t = rng();
    const col = t < 0.35 ? [150, 116, 84] : t < 0.65 ? [92, 90, 88] : t < 0.85 ? [160, 156, 148] : [128, 122, 100];
    blob(ctx, x, z, r, rgb(col[0]!, col[1]!, col[2]!, 0.55), rgb(col[0]!, col[1]!, col[2]!, 0));
  }
  // Coal dust along the coal road (Road 4) and its cart road, short of the goods shed.
  for (let i = 0; i < (goods ? 50 : 0); i++) {
    blob(ctx, range(rng, 40, 185), range(rng, 12, 18), range(rng, 1.5, 5), rgb(40, 38, 36, 0.6), rgb(40, 38, 36, 0));
  }

  // The cart road: churned mud between the roads and the yard wall, rutted by wheels.
  if (goods) {
    const g = ctx.createLinearGradient(0, Z(CART_ROAD.z0 - 1), 0, Z(CART_ROAD.z1 + 1));
    g.addColorStop(0, rgb(150, 118, 86, 0));
    g.addColorStop(0.2, rgb(150, 118, 86, 0.7));
    g.addColorStop(0.8, rgb(150, 118, 86, 0.7));
    g.addColorStop(1, rgb(150, 118, 86, 0));
    ctx.fillStyle = g;
    ctx.fillRect(X(CART_ROAD.x0), Z(CART_ROAD.z0 - 1), M(CART_ROAD.x1 - CART_ROAD.x0), M(CART_ROAD.z1 - CART_ROAD.z0 + 2));
    for (const rz of [18.1, 19.6]) {
      ctx.strokeStyle = rgb(70, 54, 40, 0.75);
      ctx.lineWidth = M(0.32);
      ctx.beginPath();
      for (let x = CART_ROAD.x0; x <= CART_ROAD.x1; x += 2) {
        const z = rz + 0.06 * Math.sin(x * 0.4 + rz);
        (x === CART_ROAD.x0 ? ctx.moveTo : ctx.lineTo).call(ctx, X(x), Z(z));
      }
      ctx.stroke();
    }
    rtx.fillStyle = rgb(190, 190, 190);
    rtx.fillRect(X(CART_ROAD.x0), Z(CART_ROAD.z0), M(CART_ROAD.x1 - CART_ROAD.x0), M(CART_ROAD.z1 - CART_ROAD.z0));
  }

  // Along every road: the sleeper bed darker, the four-foot black with
  // droppings and oil, and blots of oil where engines and wagons stand.
  const stroke = (pts: Array<{ x: number; z: number }>, width: number, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = M(width);
    ctx.lineCap = 'round';
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(p.x), Z(p.z)));
    ctx.stroke();
  };
  for (const t of tracks) stroke(t, 3.2, rgb(82, 78, 74, 0.7));
  for (const t of tracks) stroke(t, 1.3, rgb(28, 25, 22, 0.85));
  for (const t of tracks) {
    for (let i = 0; i < t.length - 1; i++) {
      const a = t[i]!;
      const b = t[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      // Engines stand longest on the headshunt and the exit: more oil there.
      const busy = a.x < 0 || a.z < -5 ? 0.9 : 0.35;
      for (let d = 0; d < len; d += 2.5) {
        if (rng() > busy) continue;
        const f = d / len;
        const x = a.x + (b.x - a.x) * f + range(rng, -0.4, 0.4);
        const z = a.z + (b.z - a.z) * f + range(rng, -0.4, 0.4);
        const r = range(rng, 0.25, 0.8);
        blob(ctx, x, z, r, rgb(14, 13, 15, 0.75), rgb(14, 13, 15, 0));
        blob(rtx, x, z, r, rgb(70, 70, 70, 1), rgb(70, 70, 70, 0));
      }
    }
  }

  // Puddles, with a muddy rim; glassy in the roughness.
  for (const p of puddles) {
    for (const [k, col] of [[1.3, rgb(110, 88, 66, 0.55)], [1, rgb(84, 86, 90, 0.9)]] as const) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(X(p.x), Z(p.z), M(p.rx * k), M(p.rz * k), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    rtx.fillStyle = rgb(18, 18, 18);
    rtx.beginPath();
    rtx.ellipse(X(p.x), Z(p.z), M(p.rx), M(p.rz), 0, 0, Math.PI * 2);
    rtx.fill();
  }

  // Grit at the texture's own scale, and the ragged edge in the alpha.
  const img = ctx.getImageData(0, 0, cw, ch);
  const d = img.data;
  for (let py = 0; py < ch; py++) {
    const z = z0 + (py + 0.5) / PPM;
    for (let px = 0; px < cw; px++) {
      const x = x0 + (px + 0.5) / PPM;
      const i = (py * cw + px) * 4;
      const n = (rng() - 0.5) * 18;
      d[i] = Math.min(255, Math.max(0, d[i]! + n));
      d[i + 1] = Math.min(255, Math.max(0, d[i + 1]! + n));
      d[i + 2] = Math.min(255, Math.max(0, d[i + 2]! + n));
      d[i + 3] = Math.round(255 * smooth(-0.6, 1.4, edge(x, z)));
    }
  }
  ctx.putImageData(img, 0, 0);

  const lookTex = new THREE.CanvasTexture(look);
  const roughTex = new THREE.CanvasTexture(rough);
  for (const t of [lookTex, roughTex]) {
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
  }

  // ---- The surface, a grid in the yard's frame.
  const nx = Math.ceil(W / GRID.x);
  const nz = Math.ceil(H / GRID.z);
  const pos: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i <= nx; i++) {
    const x = x0 + (W * i) / nx;
    for (let j = 0; j <= nz; j++) {
      const z = z0 + (H * j) / nz;
      const w = yardToWorld(frame, x, z);
      pos.push(w.x, frame.y + heightAt(x, z), w.z);
      uvs.push((x - x0) / W, (z - z0) / H);
    }
  }
  const idx: number[] = [];
  const v = (i: number, j: number) => i * (nz + 1) + j;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) idx.push(v(i, j), v(i + 1, j), v(i, j + 1), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();

  // Opaque, its ragged edge stippled by the antialiasing's samples rather
  // than blended: blending made it the most expensive thing on the screen.
  const m = new THREE.MeshStandardNodeMaterial({ alphaToCoverage: true });
  const layout = texture(lookTex, uv());
  // Puddles lie flat: the relief fades out where the ground is wet and shiny.
  const ash = surfaceShading(ashSurface(), ASH_TILE, ASH_DEPTH, smoothstep(0.25, 0.7, texture(roughTex, uv()).r));
  m.colorNode = ash.colour.mul(layout.rgb.mul(2)).mul(wetDarkening(0.3));
  m.normalNode = ash.normal;
  m.opacityNode = layout.a;
  m.roughnessNode = mix(texture(roughTex, uv()).r, float(0.2), groundWetness.mul(0.7));
  m.name = 'yard';
  const mesh = new THREE.Mesh(geometry, m);
  mesh.name = 'yard ground';
  return mesh;
}

/** Whether a point lies on a yard's ground (inside its ragged edge), in the world. */
export function onYardGround(frame: SmallYard['frame'], p: { x: number; z: number }, inset = 1.5): boolean {
  const c = Math.cos(frame.heading);
  const s = Math.sin(frame.heading);
  const dx = p.x - frame.x;
  const dz = p.z - frame.z;
  const x = dx * c + dz * s;
  const z = dx * s - dz * c;
  const g = yardGround(frame.size ?? SMALL_YARD);
  return x > g.x0 + inset && x < g.x1 - inset && z > g.z0 + inset && z < g.z1 - inset;
}

// ---- The ground about a works --------------------------------------------------

/** What each tone does to the colour of the ash it's drawn with (red, green, blue). */
const TONES: Record<GroundTone, [number, number, number]> = {
  cinder: [0.95, 0.87, 0.78],
  coal: [0.3, 0.3, 0.32],
  ore: [1.75, 0.66, 0.42],
  ash: [1.35, 1.3, 1.24],
  clay: [1.95, 1.2, 0.74],
  stone: [2.1, 2.05, 1.88],
  brick: [1.85, 0.85, 0.6],
  spoil: [0.68, 0.66, 0.66],
};

/**
 * The ground about the works in the country (see world/worksGround.ts):
 * cinders and ash, stained with what's handled there, oil and coal dust in
 * patches; weeds coming through where nobody walks; and puddles that never
 * quite dry, rusty or black. Its edge is ragged, the bare ground giving out
 * in patches to the grass beyond.
 */
export function createWorksGround(grounds: WorksGround[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'works ground';
  // Opaque, its edge stippled (as the yards').
  const m = new THREE.MeshStandardNodeMaterial({ alphaToCoverage: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const p = positionWorld.xz;
  const look = attribute('look', 'vec3') as unknown as THREE.Node<'vec3'>;
  const broad = smoothNoise(p, 13, 0);
  const mid = smoothNoise(p, 3.1, 1);
  const fine = smoothNoise(p, 0.45, 2);
  // Standing water: in hollows a few metres across, more and wider in the rain.
  const depth = smoothNoise(p.add(vec2(71, 33)), 5.3, 2).add(mid.mul(0.18)).add(look.z.mul(0.5)).add(groundWetness.mul(0.16));
  const puddle = smoothstep(0.83, 0.87, depth);
  const damp = smoothstep(0.66, 0.85, depth);
  const ash = surfaceShading(ashSurface(), ASH_TILE, ASH_DEPTH, float(1).sub(puddle));
  const tone = vertexColor().rgb;
  // Oil, soot and coal dust trodden in.
  const foul = smoothstep(0.12, 0.42, smoothNoise(p.add(vec2(19, 57)), 7.7, 1).add(fine.mul(0.15)));
  const dirt = ash.colour.mul(tone).mul(broad.mul(0.55).add(1)).mul(float(1).sub(foul.mul(0.5)));
  // Weeds and moss, thin and sooty.
  const weeds = smoothstep(0.42, 0.72, look.y.add(mid.mul(0.45)).add(fine.mul(0.65)).add(broad.mul(0.25)));
  const green = mix(vec3(0.075, 0.085, 0.035), vec3(0.12, 0.115, 0.055), smoothstep(-0.3, 0.3, mid)).mul(fine.mul(0.5).add(1));
  const grown = mix(dirt, green, weeds.mul(0.8));
  // The water takes the colour of what's in it, over black.
  const water = tone.mul(vec3(0.02, 0.016, 0.012));
  m.colorNode = mix(grown.mul(float(1).sub(damp.mul(0.45))).mul(wetDarkening(0.35)), water, puddle);
  m.normalNode = ash.normal;
  m.roughnessNode = mix(mix(float(0.97), float(0.5), groundWetness), float(0.35), puddle);
  // Looked across rather than down into, it shows the sky.
  const glancing = float(1).sub(cameraPosition.sub(positionWorld).normalize().y.clamp(0, 1));
  m.emissiveNode = skyInWater.mul(puddle).mul(glancing.pow(5).mul(0.8).add(0.03));
  m.opacityNode = smoothstep(0.44, 0.54, look.x.add(mid.mul(0.28)).add(fine.mul(0.2)).add(broad.mul(0.2)));
  for (const g of grounds) {
    const pos: number[] = [];
    const normal: number[] = [];
    const colour: number[] = [];
    const looks: number[] = [];
    for (const q of g.points) {
      pos.push(q.x, 0.015, q.z);
      normal.push(0, 1, 0);
      const c = [0, 0, 0];
      for (const [t, w] of Object.entries(q.tones) as Array<[GroundTone, number]>) TONES[t].forEach((v, i) => (c[i]! += v * w));
      colour.push(...c);
      looks.push(q.cover, q.weeds, q.wet);
    }
    // In pieces, so that what's behind you isn't drawn, and only where there's any of it.
    const PIECE = 32;
    for (let i0 = 0; i0 < g.nx - 1; i0 += PIECE) {
      const index: number[] = [];
      for (let i = i0; i < Math.min(g.nx - 1, i0 + PIECE); i++) {
        for (let j = 0; j < g.nz - 1; j++) {
          const a = j * g.nx + i;
          const b = a + 1;
          const d = a + g.nx;
          const e = d + 1;
          if (Math.max(...[a, b, d, e].map((k) => g.points[k]!.cover)) > 0.05) index.push(a, d, b, b, d, e);
        }
      }
      if (index.length === 0) continue;
      // Only its own points, renumbered.
      const own = [...new Set(index)];
      const at = new Map(own.map((k, n) => [k, n]));
      const pick = (from: number[]) => new THREE.Float32BufferAttribute(own.flatMap((k) => [from[k * 3]!, from[k * 3 + 1]!, from[k * 3 + 2]!]), 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', pick(pos));
      geometry.setAttribute('normal', pick(normal));
      geometry.setAttribute('color', pick(colour));
      geometry.setAttribute('look', pick(looks));
      geometry.setIndex(index.map((k) => at.get(k)!));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, m);
      mesh.name = `works ground:${g.name}`;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}
