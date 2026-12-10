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
  modelWorldMatrix,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  vertexColor,
} from 'three/tsl';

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
}

/**
 * Many fixed lamps drawn at once: their halos as one instanced sprite, their
 * pools as one instanced mesh lying on the ground.
 */
export function createLamps(lamps: Lamp[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'lamps';
  if (lamps.length === 0) return group;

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
  return group;
}
