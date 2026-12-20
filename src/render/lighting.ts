import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  distance,
  exp,
  float,
  floor,
  fract,
  hash,
  instancedBufferAttribute,
  luminance,
  min,
  mix,
  abs,
  clamp,
  dot,
  Fn,
  If,
  Loop,
  max,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  normalize,
  positionGeometry,
  positionWorld,
  time,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
  vertexColor,
} from 'three/tsl';
import { groundWetness } from './ground';
import { smoothNoise } from './noise';

/**
 * Lamps and lit windows for the evening and the night.
 *
 * Nothing here is a real light, except the fire on the footplate: a town's
 * worth of gas lamps would be far too many. A lamp is a bright lantern, a
 * soft halo round it and a pool of light painted on the ground beneath.
 */

/** 0 by day, 1 once every lamp is lit. Drives every lamp, window and halo. */
export const lampsLit = uniform(0);
/** How bright the open air is, for things that ignore the lights (smoke, rain): 1 by day. */
export const airLight = uniform(1);

/** Gaslight, a warm yellow-white. */
export const GASLIGHT = new THREE.Color(1, 0.78, 0.45);
/** Paraffin, redder and dimmer. */
export const OIL = new THREE.Color(1, 0.62, 0.3);

// ---- Lamplight on things that move -----------------------------------------------

/**
 * The lamps nearest the camera, as real (if simple) lights for the rolling
 * stock: an engine running under a lamp or standing in a lit shed catches its
 * glow on the side facing it. Painted pools do for the ground and walls,
 * which don't move; this is for the things that pass through them.
 * Each: x, y, z in the world, and the reach of its light (its pool's radius).
 */
const NEAR_LAMPS = 16;
const nearLamps = uniformArray(Array.from({ length: NEAR_LAMPS }, () => new THREE.Vector4(0, -1e4, 0, 1)), 'vec4');
const placedLamps: Array<{ group: THREE.Object3D; lamps: Lamp[] }> = [];
let lampIndex: { cells: Map<string, THREE.Vector4[]>; count: number } | null = null;
const LAMP_CELL = 40;

/**
 * The light of the nearest lamps on a surface (world position and normal)
 * of colour `albedo`: the light it scatters, and a soft sheen where a lamp
 * is mirrored in it, which is most of what shows on black paint.
 */
export const lampLight = (at: THREE.Node<'vec3'>, normal: THREE.Node<'vec3'>, albedo: THREE.Node<'vec3'>) =>
  Fn(() => {
    const diffuse = float(0).toVar();
    const sheen = float(0).toVar();
    const view = normalize(cameraPosition.sub(at));
    // By day, with none of them lit, there's nothing to work out.
    If(lampsLit.greaterThan(0), () => {
      Loop(NEAR_LAMPS, ({ i }) => {
        const lamp = nearLamps.element(i) as unknown as THREE.Node<'vec4'>;
        const d = lamp.xyz.sub(at);
        const reach = lamp.w.mul(1.6);
        const fall = clamp(float(1).sub(d.length().div(reach)), 0, 1);
        const toLamp = normalize(d);
        const facing = max(dot(normal, toLamp), 0);
        diffuse.addAssign(fall.mul(fall).mul(facing.mul(0.75).add(0.25)));
        const half = normalize(toLamp.add(view));
        sheen.addAssign(fall.mul(max(dot(normal, half), 0).pow(24)).mul(facing.greaterThan(0).select(1, 0)));
      });
    });
    const light = vec3(GASLIGHT.r, GASLIGHT.g, GASLIGHT.b).mul(lampsLit);
    return light.mul(albedo.mul(diffuse).mul(1.6).add(sheen.mul(0.18)));
  })();

/** What shows only with the lamps lit, and of that, only in the wet. */
const litOnly: THREE.Material[] = [];
const wetOnly: THREE.Material[] = [];

/** Bring the nearest lamps to the camera up to date: once a frame. */
export function updateNearLamps(camera: THREE.Vector3): void {
  // By day there are a hundred thousand glows with nothing in them: leave them out.
  const lit = lampsLit.value > 0;
  for (const m of litOnly) m.visible = lit;
  for (const m of wetOnly) m.visible = lit && groundWetness.value > 0;
  if (!lampIndex || lampIndex.count !== placedLamps.length) {
    const cells = new Map<string, THREE.Vector4[]>();
    const v = new THREE.Vector3();
    for (const { group, lamps } of placedLamps) {
      group.updateWorldMatrix(true, false);
      for (const l of lamps) {
        v.set(l.x, l.y, l.z).applyMatrix4(group.matrixWorld);
        const k = `${Math.floor(v.x / LAMP_CELL)},${Math.floor(v.z / LAMP_CELL)}`;
        const at = new THREE.Vector4(v.x, v.y, v.z, Math.max(l.pool ?? 4, 3));
        const list = cells.get(k);
        if (list) list.push(at);
        else cells.set(k, [at]);
      }
    }
    lampIndex = { cells, count: placedLamps.length };
  }
  const cx = Math.floor(camera.x / LAMP_CELL);
  const cz = Math.floor(camera.z / LAMP_CELL);
  const found: Array<{ at: THREE.Vector4; d: number }> = [];
  for (let i = cx - 2; i <= cx + 2; i++) {
    for (let j = cz - 2; j <= cz + 2; j++) {
      for (const at of lampIndex.cells.get(`${i},${j}`) ?? []) found.push({ at, d: (at.x - camera.x) ** 2 + (at.y - camera.y) ** 2 + (at.z - camera.z) ** 2 });
    }
  }
  found.sort((a, b) => a.d - b.d);
  const slots = nearLamps.array as THREE.Vector4[];
  for (let i = 0; i < NEAR_LAMPS; i++) {
    const f = found[i];
    if (f) slots[i]!.copy(f.at);
    else slots[i]!.set(0, -1e4, 0, 1);
  }
}

// ---- Materials that glow at night ------------------------------------------------

const nightMaterials: Array<{ m: THREE.MeshStandardMaterial; intensity: number }> = [];

/**
 * Make `m` glow `colour` at night, `intensity` at full dark: a lantern's
 * glass, a signal box's windows. With `map`, only the light parts of the map
 * glow (a coach's windows, say).
 */
export function glowAtNight<M extends THREE.MeshStandardMaterial>(m: M, colour: THREE.ColorRepresentation, intensity = 1, map?: THREE.Texture): M {
  m.emissive = new THREE.Color(colour);
  if (map) m.emissiveMap = map;
  m.emissiveIntensity = intensity * lampsLit.value;
  nightMaterials.push({ m, intensity });
  return m;
}

/** Set how far the lamps are lit, 0–1. */
export function setLampsLit(lit: number, air: number): void {
  lampsLit.value = lit;
  airLight.value = air;
  for (const { m, intensity } of nightMaterials) m.emissiveIntensity = intensity * lit;
}

// ---- Windows in town ---------------------------------------------------------

/** Where the window sits in one bay-by-storey tile of a facade, 0–1, v up. */
export interface WindowRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Lit windows for a facade whose UVs count bays across and storeys up, the
 * pattern different on every building (whose tint, in the vertex colour,
 * seeds it). Only the glass glows, not the glazing bars.
 *
 * In houses each window is its own room: about two in five lit, each its own
 * shade of paraffin or gas. A works (`panes` given: across and up the whole
 * window) is lit a floor at a time, its floors open from end to end, all
 * under the same gas; only the first few bays of a wall are offices, lit room
 * by room. Its glass is filthy: the corners of every pane hold the light back.
 */
export function windowGlow(map: THREE.Texture, rect: WindowRect, panes?: { across: number; up: number }) {
  const p = uv();
  const cell = floor(p).add(1000);
  const f = fract(p);
  const inside = step(rect.x0, f.x).mul(step(f.x, rect.x1)).mul(step(rect.y0, f.y)).mul(step(f.y, rect.y1));
  // The glass, not the bars: far off, where the texture blurs the bars into the panes, still mostly glass.
  const glass = float(1).sub(smoothstep(0.08, 0.35, luminance(texture(map, p).rgb)));
  const building = vertexColor().r.mul(997_331);
  const seed = cell.x.add(cell.y.mul(131)).add(building);
  let lit = step(hash(seed), 0.4);
  let shade = hash(seed.add(7919));
  let through: THREE.Node<'float'> = float(1);
  if (panes) {
    const floorSeed = cell.y.mul(131).add(building);
    // The first three bays from the wall's corner: offices.
    const office = step(cell.x, 1002.5);
    lit = mix(step(hash(floorSeed), 0.55), lit, office);
    // One shade along a floor, a little less where machinery or stacked goods stand in the way.
    shade = mix(hash(floorSeed.add(7919)).mul(float(0.85).add(hash(seed.add(31)).mul(0.15))), shade, office);
    // Where in its pane each point is, and how close to a corner.
    const g = f.sub(vec2(rect.x0, rect.y0)).div(vec2(rect.x1 - rect.x0, rect.y1 - rect.y0)).mul(vec2(panes.across, panes.up));
    const edge = min(fract(g), float(1).sub(fract(g)));
    const corner = float(1).sub(smoothstep(0, 0.42, edge.x)).mul(float(1).sub(smoothstep(0, 0.42, edge.y)));
    through = float(1).sub(corner.mul(0.9)).mul(0.8);
  }
  // Paraffin and gas behind curtains: a dim orange to a soft yellow, never white.
  const colour = mix(vec3(1, 0.4, 0.12), vec3(1, 0.6, 0.28), shade).mul(shade.mul(0.12).add(0.05));
  return colour.mul(inside).mul(glass).mul(lit).mul(through).mul(lampsLit);
}

// ---- Halos and pools -----------------------------------------------------------

function radial(stops: Array<[number, number]>): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, a] of stops) grad.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

let haloTexture: THREE.Texture | null = null;
/** A bright core fading into a wide, faint haze: a lamp seen through smoke. */
function halo(): THREE.Texture {
  return (haloTexture ??= radial([
    [0, 1],
    [0.08, 0.85],
    [0.25, 0.28],
    [0.6, 0.07],
    [1, 0],
  ]));
}

let poolTexture: THREE.Texture | null = null;
function pool(): THREE.Texture {
  return (poolTexture ??= radial([
    [0, 1],
    [0.15, 0.8],
    [0.45, 0.32],
    [0.75, 0.08],
    [1, 0],
  ]));
}

/**
 * A halo that shows only at night, for a lamp on something that moves or
 * changes colour: an engine's lamps, a signal's. Set the material's colour to
 * change it.
 */
export function haloSprite(colour: THREE.ColorRepresentation, size: number, strength = 1): THREE.Sprite {
  const map = halo();
  const m = new THREE.SpriteNodeMaterial({
    color: new THREE.Color(colour),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  m.opacityNode = texture(map).a.mul(lampsLit).mul(strength);
  litOnly.push(m);
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  s.renderOrder = 11;
  return s;
}

export interface Lamp {
  /** The lantern, in the world. */
  x: number;
  y: number;
  z: number;
  /** The ground beneath, where the pool of light falls. */
  ground: number;
  colour?: THREE.Color;
  /** Halo size, m. */
  halo?: number;
  /** Pool radius, m; 0 for none. */
  pool?: number;
  /** Under a roof: the ground beneath stays dry, so the lamp casts no reflection in the wet. */
  sheltered?: boolean;
}

/**
 * Many fixed lamps drawn at once: their halos as one instanced sprite, their
 * pools as one instanced mesh lying on the ground.
 */
export function createLamps(lamps: Lamp[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'lamps';
  if (lamps.length === 0) return group;
  placedLamps.push({ group, lamps });

  // Halos, fading with distance so the far side of town is a scatter of points.
  const n = lamps.length;
  const at = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const rgb = new Float32Array(n * 3);
  lamps.forEach((l, i) => {
    at.set([l.x, l.y, l.z], i * 3);
    size[i] = l.halo ?? 1.8;
    const c = l.colour ?? GASLIGHT;
    rgb.set([c.r, c.g, c.b], i * 3);
  });
  const position = instancedBufferAttribute(new THREE.InstancedBufferAttribute(at, 3), 'vec3') as unknown as ReturnType<typeof vec3>;
  const halos = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  halos.positionNode = position;
  halos.scaleNode = instancedBufferAttribute(new THREE.InstancedBufferAttribute(size, 1), 'float');
  halos.colorNode = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rgb, 3), 'vec3');
  const fade = exp(distance(modelWorldMatrix.mul(vec4(position, 1)).xyz, cameraPosition).div(-450));
  halos.opacityNode = texture(halo()).a.mul(lampsLit).mul(fade);
  litOnly.push(halos);
  const haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), halos);
  haloMesh.count = n;
  haloMesh.frustumCulled = false;
  haloMesh.renderOrder = 11;
  group.add(haloMesh);

  // Pools on the ground.
  const pooled = lamps.filter((l) => (l.pool ?? 4) > 0);
  if (pooled.length > 0) {
    const map = pool();
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    m.colorNode = vec3(0.24, 0.21, 0.18);
    m.opacityNode = texture(map).a.mul(lampsLit);
    litOnly.push(m);
    m.polygonOffset = true;
    m.polygonOffsetFactor = -4;
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(plane, m, pooled.length);
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    pooled.forEach((l, i) => {
      const r = l.pool ?? 4;
      matrix.makeScale(r, 1, r).setPosition(l.x, l.ground + 0.04, l.z);
      pools.setMatrixAt(i, matrix);
      pools.setColorAt(i, colour.copy(l.colour ?? GASLIGHT));
    });
    pools.renderOrder = -5;
    pools.frustumCulled = false;
    group.add(pools);
  }

  const outside = lamps.filter((l) => !l.sheltered);
  if (outside.length > 0) group.add(wetReflections(outside));
  return group;
}

/**
 * In the wet, each lamp out in the open throws a long glimmering streak of
 * reflection across the ground towards you: the lamp mirrored in the wet
 * setts, smeared out along the line of sight by the roughness of the
 * stone and shimmering as the rain strikes it.
 *
 * A strip lying on the ground, one per lamp, set each frame (in the vertex
 * shader) where the mirrored lamp would be seen: on the line from you to the
 * lamp, as far out as your eye height is of yours and the lamp's together.
 * It's drawn only when it's raining, at night, and fades with distance.
 */
function wetReflections(lamps: Lamp[]): THREE.Mesh {
  const n = lamps.length;
  const at = new Float32Array(n * 4);
  const rgb = new Float32Array(n * 3);
  lamps.forEach((l, i) => {
    at.set([l.x, l.y, l.z, l.ground], i * 4);
    const c = l.colour ?? GASLIGHT;
    rgb.set([c.r, c.g, c.b], i * 3);
  });
  const lamp = instancedBufferAttribute(new THREE.InstancedBufferAttribute(at, 4), 'vec4') as unknown as ReturnType<typeof vec4>;
  const colour = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rgb, 3), 'vec3') as unknown as ReturnType<typeof vec3>;

  // All in the lamps' own frame (a building's, say), the camera brought into it.
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const ground = lamp.w;
  const lampHigh = max(lamp.y.sub(ground), 0.5);
  const eyeHigh = max(eye.y.sub(ground), 0.4);
  const toLamp = lamp.xz.sub(eye.xz);
  const along = normalize(toLamp);
  const across = vec2(along.y.negate(), along.x);
  const seen = eye.xz.add(toLamp.mul(eyeHigh.div(eyeHigh.add(lampHigh))));
  const far = toLamp.length();
  // Longer the further and lower you look; it's the stone's roughness drawn out.
  const length = clamp(far.mul(0.3), 1.5, 16).mul(groundWetness);
  const width = clamp(far.mul(0.012), 0.35, 1.2);
  const p = positionGeometry;
  const flat = seen.add(along.mul(p.y.mul(length))).add(across.mul(p.x.mul(width)));

  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.positionNode = vec3(flat.x, ground.add(0.06), flat.y);
  m.polygonOffset = true;
  m.polygonOffsetFactor = -6;
  // Bright down the middle and towards the lamp's end, broken by the rain.
  const u = uv();
  const middle = float(1).sub(smoothstep(0, 0.5, abs(u.x.sub(0.5))));
  const lengthwise = smoothstep(0, 0.45, u.y).mul(float(1).sub(smoothstep(0.55, 1, u.y)));
  const shimmer = smoothNoise(positionWorld.xz.mul(vec2(3, 0.6)).add(vec2(0, time.mul(1.7))), 0.35, 1).mul(1.1).add(0.75);
  const fade = exp(far.div(-140));
  m.colorNode = colour.mul(0.9);
  m.opacityNode = middle.mul(middle).mul(lengthwise).mul(clamp(shimmer, 0, 1.3)).mul(groundWetness).mul(lampsLit).mul(fade).mul(0.55);
  wetOnly.push(m);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  mesh.name = 'wet reflections';
  mesh.count = n;
  mesh.frustumCulled = false;
  mesh.renderOrder = -4;
  return mesh;
}
